"""Admin overview: admins only, aggregate numbers only, and the Supabase path uses the RPC."""

import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.job_store import SupabaseJobStore
from app.main import app


def test_non_admin_is_refused(monkeypatch):
    monkeypatch.setenv("ADMIN_USER_IDS", "someone-else")
    res = TestClient(app).get("/v1/admin/overview")
    assert res.status_code == 403
    assert "admin" in res.json()["detail"]


def test_no_admins_configured_means_no_access(monkeypatch):
    monkeypatch.delenv("ADMIN_USER_IDS", raising=False)
    assert TestClient(app).get("/v1/admin/overview").status_code == 403


def test_admin_sees_aggregates_in_demo_mode(monkeypatch):
    monkeypatch.setenv("ADMIN_USER_IDS", " other , demo-user ")
    client = TestClient(app)
    client.post("/v1/garments/analyze", json={"image_ids": ["a.jpg"], "idempotency_key": "admin-test-1"})
    res = client.get("/v1/admin/overview?days=7")
    assert res.status_code == 200
    body = res.json()
    assert set(body) >= {"totals", "daily", "jobs", "ai", "caps"}
    assert body["caps"]["daily_usd"] > 0 and body["caps"]["monthly_usd"] > 0
    assert len(body["daily"]) == 7
    assert body["totals"]["garments"] >= 1
    assert body["daily"][-1]["garments"] >= 1
    # nothing personal: no emails, image ids or prompts anywhere in the payload
    text = json.dumps(body)
    assert "@" not in text and "a.jpg" not in text


def test_days_are_bounded(monkeypatch):
    monkeypatch.setenv("ADMIN_USER_IDS", "demo-user")
    assert TestClient(app).get("/v1/admin/overview?days=500").status_code == 422


@pytest.mark.asyncio
async def test_supabase_store_calls_admin_rpc():
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["body"] = json.loads(request.content)
        seen["apikey"] = request.headers.get("apikey")
        return httpx.Response(200, json={"totals": {"users": 3}})

    store = SupabaseJobStore("https://x.supabase.co", "sb_secret_test", transport=httpx.MockTransport(handler))
    out = await store.admin_overview(30)
    assert seen["url"].endswith("/rest/v1/rpc/admin_overview")
    assert seen["body"] == {"p_days": 30} and seen["apikey"] == "sb_secret_test"
    assert out["totals"]["users"] == 3
