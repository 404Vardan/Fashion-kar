"""Tests for D-020 & D-022 Storage API deletion pipeline (3 buckets, embeddings, retries, zero-PII job row, account cascade)."""

from __future__ import annotations

import json

import httpx
from fastapi.testclient import TestClient

from app.main import create_app
from app.pipelines.deletion import InMemoryStorageClient, SupabaseStorageClient, run_delete_data_job
from app.store import InMemoryStore


def test_delete_data_removes_all_3_buckets_and_embeddings_unreachable() -> None:
    store = InMemoryStore()
    storage = InMemoryStorageClient()
    storage.seed("originals", "demo-user/shirt.jpg", b"orig")
    storage.seed("cutouts", "demo-user/shirt.png", b"cutout")
    storage.seed("inspirations", "demo-user/insp.jpg", b"insp")

    assert len(store.embeddings) > 0
    app = create_app(store=store, storage_client=storage)
    client = TestClient(app)

    res = client.post("/v1/me/delete-data", json={"scope": "account"})
    assert res.status_code == 200
    assert res.json()["status"] == "succeeded"

    job = client.get(f"/v1/jobs/{res.json()['job_id']}").json()
    assert job["status"] == "succeeded"
    assert job["result"]["embeddings_purged"] is True
    assert job["result"]["deleted_storage_count"] == 3
    assert job["result"]["failed_storage_count"] == 0
    # D-022: Zero personal data, user_id, or filenames in preserved job result
    serialized = json.dumps(job["result"])
    assert "shirt.jpg" not in serialized
    assert "demo-user" not in serialized
    assert len(store.embeddings) == 0
    assert len(storage.objects) == 0


def test_delete_data_retries_transient_storage_failure_and_succeeds() -> None:
    store = InMemoryStore()
    # Fail 1st attempt on 'originals', succeed on 2nd
    storage = InMemoryStorageClient(fail_buckets={"originals": 1})
    storage.seed("originals", "demo-user/top.jpg", b"orig")
    storage.seed("cutouts", "demo-user/top.png", b"cutout")

    app = create_app(store=store, storage_client=storage)
    client = TestClient(app)

    res = client.post("/v1/me/delete-data", json={"scope": "account"})
    assert res.status_code == 200
    assert res.json()["status"] == "succeeded"

    job = client.get(f"/v1/jobs/{res.json()['job_id']}").json()
    assert job["retry_count"] >= 1
    assert len(storage.objects) == 0


def test_delete_data_marks_job_failed_when_any_file_fails_to_delete() -> None:
    store = InMemoryStore()
    # Fail all 3 attempts on 'cutouts'
    storage = InMemoryStorageClient(fail_buckets={"cutouts": 10})
    storage.seed("originals", "demo-user/top.jpg", b"orig")
    storage.seed("cutouts", "demo-user/top.png", b"cutout")

    app = create_app(store=store, storage_client=storage)
    client = TestClient(app)

    res = client.post("/v1/me/delete-data", json={"scope": "account"})
    assert res.status_code == 200
    assert res.json()["status"] == "failed"

    job = client.get(f"/v1/jobs/{res.json()['job_id']}").json()
    assert job["status"] == "failed"
    assert job["error_code"] == "STORAGE_DELETE_FAILED"
    assert job["result"]["failed_storage_count"] == 1
    assert job["result"]["failed_buckets"] == ["cutouts"]
    assert "top.png" not in json.dumps(job["result"])
    # Embeddings & DB rows must NOT be purged if storage deletion failed
    assert len(store.embeddings) > 0


async def test_delete_data_job_row_contains_zero_personal_data_and_account_delete_calls_auth_admin() -> None:
    store = InMemoryStore()
    storage = InMemoryStorageClient()
    storage.seed("originals", "u-del-1/shirt.jpg", b"orig")
    job, _ = store.create_or_get_job(
        user_id="u-del-1",
        job_type="delete_data",
        idempotency_key="delete:account:abc",
        payload={"scope": "account", "item_ids": ["secret-item-1"]},
    )

    called_endpoints: list[tuple[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        called_endpoints.append((request.method, request.url.path))
        if request.url.path == "/rest/v1/rpc/purge_user_fashion_data":
            return httpx.Response(200, json={"purged_user_id": "u-del-1"})
        if request.url.path == "/auth/v1/admin/users/u-del-1" and request.method == "DELETE":
            return httpx.Response(200, json={})
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
        await run_delete_data_job(
            job,
            store,
            storage,
            supabase_url="https://ixpgejgeccymdlmzoktp.supabase.co",
            supabase_secret_key="test-secret-for-mock-only",
            http_client=http,
        )

    assert job.status == "succeeded"
    assert job.result["account_deleted"] is True
    assert "item_ids" not in job.payload
    assert "u-del-1" not in json.dumps(job.payload)
    assert "u-del-1" not in json.dumps(job.result)
    assert "shirt.jpg" not in json.dumps(job.result)
    assert ("POST", "/rest/v1/rpc/purge_user_fashion_data") in called_endpoints
    assert ("DELETE", "/auth/v1/admin/users/u-del-1") in called_endpoints


async def test_supabase_storage_client_uses_storage_http_api() -> None:
    deleted_calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST" and "/object/list/originals" in request.url.path:
            return httpx.Response(200, json=[{"name": "shirt.jpg"}])
        if request.method == "DELETE" and "/object/originals" in request.url.path:
            body = json.loads(request.content.decode("utf-8"))
            deleted_calls.extend(body["prefixes"])
            return httpx.Response(200, json=[{"name": "u1/shirt.jpg"}])
        if request.method == "POST" and "/object/sign/originals/" in request.url.path:
            return httpx.Response(404, json={"error": "not_found"})
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
        client = SupabaseStorageClient("https://ixpgejgeccymdlmzoktp.supabase.co", "pub", "user-jwt", client=http)
        paths = await client.list_user_paths("originals", "u1")
        assert paths == ["u1/shirt.jpg"]
        deleted = await client.delete_paths("originals", paths)
        assert deleted == {"u1/shirt.jpg"}
        assert deleted_calls == ["u1/shirt.jpg"]
        assert await client.is_reachable("originals", "u1/shirt.jpg") is False
