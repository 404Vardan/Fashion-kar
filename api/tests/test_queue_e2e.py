"""Job queue end-to-end: API queues -> PostgREST/Postgres -> workers -> API reads results.

Needs a real database, so it is skipped unless tests/queue_e2e/run.sh started one:
    bash api/tests/queue_e2e/run.sh        (from the repo root, needs Docker)
User data (wardrobe, images) is served by a stand-in that checks each token's signature and
serves only that user's rows, like row-level security, so the test also proves the worker acts
as exactly one user.
"""

from __future__ import annotations

import asyncio
import os
import time

import httpx
import jwt
import pytest
from fastapi.testclient import TestClient

from app.job_store import SupabaseJobStore
from app.main import create_app
from app.supabase_repo import SupabaseUserBridge
from app.worker import Worker, mint_user_token

REST = os.getenv("QUEUE_E2E_REST_URL", "")
SECRET = os.getenv("QUEUE_E2E_JWT_SECRET", "")
USER_A = "11111111-1111-1111-1111-111111111111"
USER_B = "22222222-2222-2222-2222-222222222222"
SUPABASE = "http://supabase.test"

pytestmark = pytest.mark.skipif(not REST, reason="needs tests/queue_e2e/run.sh (Docker)")

WARDROBE = {
    USER_A: [
        {
            "id": "aaaaaaaa-0000-0000-0000-000000000001", "user_id": USER_A, "set_id": None,
            "slot": "top", "family": "western", "category": "shirt", "subcategory": None,
            "primary_color": {"name": "white", "hex": "#FFFFFF"}, "secondary_colors": [],
            "pattern": "solid", "fit": "regular", "formality": 2, "style_tags": [],
            "occasion_tags": ["casual"], "season_tags": ["all"], "source": "ai",
            "field_sources": {}, "confidence": {}, "status": "ready",
        }
    ],
    USER_B: [],
}


class StripRestPrefix(httpx.AsyncBaseTransport):
    """Supabase serves PostgREST under /rest/v1; a bare PostgREST serves it at the root."""

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        request.url = request.url.copy_with(
            raw_path=request.url.raw_path.replace(b"/rest/v1", b"", 1)
        )
        # A fresh pool per request: the test client and asyncio.run use different event loops
        inner = httpx.AsyncHTTPTransport()
        try:
            resp = await inner.handle_async_request(request)
            body = await resp.aread()
            return httpx.Response(resp.status_code, headers=resp.headers, content=body)
        finally:
            await inner.aclose()


def _user_data_transport(seen: list[str]) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        token = request.headers.get("authorization", "").removeprefix("Bearer ")
        claims = jwt.decode(token, SECRET, algorithms=["HS256"], audience="authenticated")
        assert claims["role"] == "authenticated"
        assert claims["exp"] - time.time() <= 300
        seen.append(claims["sub"])
        path = request.url.path
        if path == "/auth/v1/user":
            return httpx.Response(200, json={"id": claims["sub"]})
        if path == "/rest/v1/wardrobe_items":
            return httpx.Response(200, json=WARDROBE.get(claims["sub"], []))
        if path in ("/rest/v1/garment_images", "/rest/v1/garment_embeddings", "/rest/v1/inspiration_uploads"):
            return httpx.Response(200, json=[])
        return httpx.Response(404, json={})

    return httpx.MockTransport(handler)


@pytest.fixture
def env(monkeypatch):
    monkeypatch.setenv("SUPABASE_JWT_SECRET", SECRET)
    monkeypatch.setenv("FASHION_TWIN_MONTHLY_SPEND_CAP_USD", "10")
    monkeypatch.delenv("SUPABASE_SECRET_KEY", raising=False)
    service_key = jwt.encode({"role": "service_role"}, SECRET, algorithm="HS256")
    rest_headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
    }
    with httpx.Client(base_url=REST, headers=rest_headers) as admin:
        admin.delete("/ai_usage?id=not.is.null")
        admin.delete("/jobs?id=not.is.null")
        seen: list[str] = []
        store = SupabaseJobStore(REST, service_key, transport=StripRestPrefix())
        bridge = SupabaseUserBridge(SUPABASE, "sb_publishable_test", transport=_user_data_transport(seen))
        yield store, bridge, admin, seen, monkeypatch


def _headers(user: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {mint_user_token(user, SECRET, SUPABASE)}"}


def test_queue_workers_results_and_isolation(env) -> None:
    store, bridge, _admin, seen, _ = env
    client = TestClient(create_app(job_queue=store, supabase_bridge=bridge))
    ha, hb = _headers(USER_A), _headers(USER_B)
    body = {"image_id": "img-1", "source_hint": "instagram", "idempotency_key": "e2e-1"}

    r = client.post("/v1/inspirations", json=body, headers=ha)
    assert r.status_code == 200 and r.json()["status"] == "queued"
    job_id = r.json()["job_id"]
    assert client.post("/v1/inspirations", json=body, headers=ha).json()["job_id"] == job_id
    assert client.get(f"/v1/jobs/{job_id}", headers=ha).json()["status"] == "queued"
    assert client.get(f"/v1/jobs/{job_id}", headers=hb).status_code == 404

    r = client.post(
        "/v1/garments/analyze",
        json={"image_ids": ["aaaaaaaa-0000-0000-0000-000000000001"], "idempotency_key": "e2e-g"},
        headers=ha,
    )
    garment_job = r.json()["job_id"]

    w1 = Worker(store, bridge, SECRET, worker_id="w1", backoff_seconds=0.01)
    w2 = Worker(store, bridge, SECRET, worker_id="w2", backoff_seconds=0.01)

    async def drain() -> tuple[list[int], int]:
        both = await asyncio.gather(w1.run_once(), w2.run_once())
        return list(both), await w1.run_once()

    ran, left = asyncio.run(drain())
    assert sorted(ran) == [1, 1] and left == 0
    assert set(seen) == {USER_A}

    job = client.get(f"/v1/jobs/{job_id}", headers=ha).json()
    assert job["status"] == "succeeded" and job["progress"] == 100
    insp = job["result"]["inspiration_id"]
    res = client.get(f"/v1/inspirations/{insp}/result", headers=ha).json()
    assert res["status"] == "ready" and res["detected_garments"] and len(res["options"]) == 3
    assert client.get(f"/v1/inspirations/{insp}/result", headers=hb).status_code == 404

    g = client.get(f"/v1/jobs/{garment_job}", headers=ha).json()
    assert g["status"] == "failed" and g["error_code"] == "IMAGE_NOT_FOUND"

    summary = asyncio.run(store.usage_summary(USER_A, "inspiration_recreate"))
    assert summary.user_used_today == 1


def test_usage_and_spend_breaker_are_shared_across_instances(env) -> None:
    store, bridge, admin, _seen, monkeypatch = env
    ha = _headers(USER_A)
    second_instance = TestClient(create_app(job_queue=store, supabase_bridge=bridge))
    assert second_instance.post("/v1/stylist/suggest", json={"prompt": "college"}, headers=ha).status_code == 200
    assert asyncio.run(store.usage_summary(USER_A, "stylist_suggest")).user_used_today == 1

    # Spend by another user counts toward the shared monthly cap
    admin.post(
        "/ai_usage",
        json={"user_id": USER_B, "feature": "stylist_suggest", "provider": "x", "model": "x",
              "unit_type": "call", "units": 1, "estimated_cost_usd": 5},
    )
    monkeypatch.setenv("FASHION_TWIN_MONTHLY_SPEND_CAP_USD", "4")
    first_instance = TestClient(create_app(job_queue=store, supabase_bridge=bridge))
    r = first_instance.post(
        "/v1/inspirations",
        json={"image_id": "img-2", "source_hint": "other", "idempotency_key": "e2e-2"},
        headers=ha,
    )
    assert r.status_code == 503


def test_crashed_worker_job_is_retried_after_lease(env) -> None:
    store, bridge, admin, _seen, _ = env
    client = TestClient(create_app(job_queue=store, supabase_bridge=bridge))
    ha = _headers(USER_A)
    r = client.post(
        "/v1/inspirations",
        json={"image_id": "img-3", "source_hint": "other", "idempotency_key": "e2e-3"},
        headers=ha,
    )
    job_id = r.json()["job_id"]
    store.lease_seconds = 10
    worker = Worker(store, bridge, SECRET, worker_id="healthy", backoff_seconds=0.01)

    claimed = asyncio.run(store.claim_jobs("doomed", 1))
    assert [j.id for j in claimed] == [job_id]
    assert asyncio.run(worker.run_once()) == 0  # lease still held

    admin.patch(f"/jobs?id=eq.{job_id}", json={"next_run_at": "2000-01-01T00:00:00Z"})
    assert asyncio.run(worker.run_once()) == 1
    job = client.get(f"/v1/jobs/{job_id}", headers=ha).json()
    assert job["status"] == "succeeded" and job["retry_count"] == 1


def test_demo_users_still_run_in_memory(env) -> None:
    store, bridge, _admin, _seen, monkeypatch = env
    client = TestClient(create_app(job_queue=store, supabase_bridge=bridge))
    r = client.post("/v1/inspirations", json={"image_id": "img-demo", "source_hint": "other"})
    assert r.status_code == 401  # a JWT secret is set, so a token is required

    monkeypatch.delenv("SUPABASE_JWT_SECRET")
    demo = TestClient(create_app(job_queue=store, supabase_bridge=bridge))
    r = demo.post("/v1/inspirations", json={"image_id": "img-demo", "source_hint": "other"})
    assert r.json()["status"] == "succeeded"
