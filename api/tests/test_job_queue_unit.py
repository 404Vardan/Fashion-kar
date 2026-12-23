"""Unit tests for the Supabase job store, the worker's user token and the usage ledger sink."""

from __future__ import annotations

import json
import time

import httpx
import jwt
import pytest

from app.job_store import SupabaseJobStore
from app.ledger import UsageLedger
from app.providers.interfaces import ProviderUsage
from app.store import InMemoryStore, JobRecord
from app.worker import USER_TOKEN_TTL_SECONDS, mint_user_token

UID = "11111111-1111-1111-1111-111111111111"


def _job(**kw) -> JobRecord:
    base = {
        "id": "22222222-0000-0000-0000-000000000001",
        "user_id": UID,
        "job_type": "inspiration_recreate",
        "status": "running",
        "idempotency_key": "k",
        "progress": 40,
        "payload": {},
    }
    base.update(kw)
    return JobRecord(**base)


def _recording_store(key: str, respond) -> tuple[SupabaseJobStore, list[httpx.Request]]:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return respond(request)

    return SupabaseJobStore("https://x.supabase.co", key, transport=httpx.MockTransport(handler)), seen


def test_user_token_is_short_lived_and_scoped_to_one_user() -> None:
    tok = mint_user_token(UID, "s" * 40, "https://x.supabase.co/")
    claims = jwt.decode(tok, "s" * 40, algorithms=["HS256"], audience="authenticated")
    assert claims["sub"] == UID and claims["role"] == "authenticated"
    assert claims["iss"] == "https://x.supabase.co/auth/v1"
    assert 0 < claims["exp"] - time.time() <= USER_TOKEN_TTL_SECONDS


@pytest.mark.parametrize(
    ("key", "expect_auth"),
    [("sb_secret_abc", False), ("eyJhbGciOiJIUzI1NiJ9.e30.sig", True)],
)
async def test_secret_key_header_style(key: str, expect_auth: bool) -> None:
    store, seen = _recording_store(key, lambda r: httpx.Response(200, json=[]))
    assert await store.get_job(UID, "22222222-0000-0000-0000-000000000001") is None
    hdrs = seen[0].headers
    assert hdrs["apikey"] == key
    assert ("authorization" in hdrs) is expect_auth
    assert f"user_id=eq.{UID}" in str(seen[0].url)


async def test_save_job_clamps_retries_and_closes_finished_jobs() -> None:
    store, seen = _recording_store("sb_secret_x", lambda r: httpx.Response(204))
    await store.save_job(_job(status="failed", retry_count=4, error_code="X"))
    body = json.loads(seen[0].content)
    assert body["retry_count"] == 3
    assert body["locked_by"] is None and "completed_at" in body
    assert "next_run_at" not in body

    await store.save_job(_job(status="running"))
    body = json.loads(seen[1].content)
    assert "next_run_at" in body and "completed_at" not in body  # running saves renew the lease


async def test_duplicate_idempotency_key_returns_existing_job() -> None:
    row = {
        "id": "22222222-0000-0000-0000-000000000009", "user_id": UID, "job_type": "garment_analyze",
        "status": "succeeded", "idempotency_key": "dup", "progress": 100, "payload": {},
        "result": {"ok": True}, "retry_count": 0,
        "created_at": "2026-12-23T09:00:00.123456+00:00", "updated_at": "2026-12-23T09:00:01Z",
    }

    def respond(request: httpx.Request) -> httpx.Response:
        if request.method == "POST":
            return httpx.Response(201, json=[])  # ignored duplicate
        return httpx.Response(200, json=[row])

    store, seen = _recording_store("sb_secret_x", respond)
    job, created = await store.create_or_get_job(UID, "garment_analyze", "dup", {})
    assert created is False and job.id == row["id"] and job.result == {"ok": True}
    assert "resolution=ignore-duplicates" in seen[0].headers["prefer"]


async def test_ledger_keeps_unwritten_usage_when_flush_fails() -> None:
    store, _ = _recording_store("sb_secret_x", lambda r: httpx.Response(500))
    ledger = UsageLedger(InMemoryStore(), sink=store)
    ledger.record(UID, "stylist_suggest", ProviderUsage("fake", "m", "call", 1.0, 0.01))
    with pytest.raises(RuntimeError):
        await ledger.flush()
    assert len(ledger.pending) == 1


async def test_memory_ledger_without_sink_does_not_queue() -> None:
    ledger = UsageLedger(InMemoryStore())
    ledger.record(UID, "stylist_suggest", ProviderUsage("fake", "m", "call", 1.0, 0.0))
    await ledger.flush()
    assert ledger.pending == []
