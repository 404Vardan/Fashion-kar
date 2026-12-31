"""Pro billing with Razorpay: signatures fail closed, webhooks keep the plan current, Pro raises limits."""

import hashlib
import hmac
import json
import time
from datetime import UTC

import httpx
import pytest
from fastapi.testclient import TestClient

from app.billing import checkout_signature_ok, is_pro_row, webhook_signature_ok
from app.main import create_app
from app.store import InMemoryStore

KEY_SECRET = "rzp_test_secret"
WEBHOOK_SECRET = "whsec_test"
PLAN = "plan_pro_199"


def sign(msg: bytes, secret: str) -> str:
    return hmac.new(secret.encode(), msg, hashlib.sha256).hexdigest()


@pytest.fixture
def env(monkeypatch):
    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_key")
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", KEY_SECRET)
    monkeypatch.setenv("RAZORPAY_PLAN_ID", PLAN)
    monkeypatch.setenv("RAZORPAY_WEBHOOK_SECRET", WEBHOOK_SECRET)


class FakeRazorpay:
    def __init__(self):
        self.calls = []
        self.status = "created"

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.calls.append((request.method, request.url.path, request.content))
        assert request.headers["authorization"].startswith("Basic ")  # key id + secret, server side only
        now = int(time.time())
        entity = {"id": "sub_1", "plan_id": PLAN, "status": self.status, "current_start": now, "current_end": now + 30 * 86400}
        if request.url.path.endswith("/subscriptions") and request.method == "POST":
            body = json.loads(request.content)
            assert body["plan_id"] == PLAN and body["notes"]["user_id"] == "demo-user"
            return httpx.Response(200, json={**entity, "status": "created"})
        if request.url.path.endswith("/cancel"):
            return httpx.Response(200, json={**entity, "status": "active"})
        return httpx.Response(200, json=entity)


def make(fake: FakeRazorpay):
    store = InMemoryStore()
    app = create_app(store=store, razorpay_transport=httpx.MockTransport(fake.handler))
    return TestClient(app), store


def test_signatures_fail_closed():
    assert checkout_signature_ok("pay_1", "sub_1", sign(b"pay_1|sub_1", KEY_SECRET), KEY_SECRET)
    assert not checkout_signature_ok("pay_1", "sub_1", sign(b"sub_1|pay_1", KEY_SECRET), KEY_SECRET)
    assert not checkout_signature_ok("pay_1", "sub_1", sign(b"pay_1|sub_1", ""), "")  # empty secret never verifies
    assert webhook_signature_ok(b"{}", sign(b"{}", WEBHOOK_SECRET), WEBHOOK_SECRET)
    assert not webhook_signature_ok(b"{}", "", WEBHOOK_SECRET)


def test_not_configured_is_free_and_says_so(monkeypatch):
    for k in ("RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_PLAN_ID"):
        monkeypatch.delenv(k, raising=False)
    client, _ = make(FakeRazorpay())
    me = client.get("/v1/billing/me").json()
    assert me["plan"] == "free" and me["available"] is False and me["price_inr"] == 199
    assert client.post("/v1/billing/subscribe").status_code == 503


def test_full_upgrade_flow_raises_limits_then_cancel(env):
    fake = FakeRazorpay()
    client, _store = make(fake)
    free_limit = client.get("/v1/billing/me").json()["limits"]["tryon"]

    sub = client.post("/v1/billing/subscribe").json()
    assert sub == {"subscription_id": "sub_1", "key_id": "rzp_test_key", "price_inr": 199}
    assert "secret" not in json.dumps(sub)

    # a forged signature is refused and changes nothing
    bad = client.post("/v1/billing/verify", json={"razorpay_payment_id": "pay_1", "razorpay_subscription_id": "sub_1", "razorpay_signature": "0" * 64})
    assert bad.status_code == 400
    assert client.get("/v1/billing/me").json()["plan"] == "free"

    fake.status = "active"
    ok = client.post("/v1/billing/verify", json={"razorpay_payment_id": "pay_1", "razorpay_subscription_id": "sub_1", "razorpay_signature": sign(b"pay_1|sub_1", KEY_SECRET)})
    assert ok.status_code == 200 and ok.json()["plan"] == "pro"
    me = client.get("/v1/billing/me").json()
    assert me["plan"] == "pro" and me["limits"]["tryon"] > free_limit and me["current_end"]
    assert client.post("/v1/billing/subscribe").status_code == 409  # can't buy twice

    gone = client.post("/v1/billing/cancel").json()
    assert gone["cancel_at_cycle_end"] is True
    me = client.get("/v1/billing/me").json()
    assert me["plan"] == "pro" and me["cancel_at_cycle_end"] is True  # keeps Pro until the month ends


def test_verify_rejects_someone_elses_subscription(env):
    fake = FakeRazorpay()
    client, store = make(fake)
    store.subscriptions["sub_x"] = {"razorpay_subscription_id": "sub_x", "user_id": "another-user", "status": "created"}
    res = client.post("/v1/billing/verify", json={"razorpay_payment_id": "pay_9", "razorpay_subscription_id": "sub_x", "razorpay_signature": sign(b"pay_9|sub_x", KEY_SECRET)})
    assert res.status_code == 404


def webhook(client, event: dict, event_id: str = "evt_1", secret: str = WEBHOOK_SECRET):
    raw = json.dumps(event).encode()
    return client.post(
        "/v1/billing/webhook",
        content=raw,
        headers={"x-razorpay-signature": sign(raw, secret), "x-razorpay-event-id": event_id, "content-type": "application/json"},
    )


def sub_event(name: str, status: str, plan: str = PLAN, end_offset: int = 30 * 86400) -> dict:
    now = int(time.time())
    return {
        "event": name,
        "payload": {"subscription": {"entity": {"id": "sub_1", "plan_id": plan, "status": status, "current_end": now + end_offset, "notes": {"user_id": "demo-user"}}}},
    }


def test_webhooks_drive_the_plan(env):
    client, _store = make(FakeRazorpay())
    assert webhook(client, sub_event("subscription.activated", "active"), secret="wrong").status_code == 400
    assert client.get("/v1/billing/me").json()["plan"] == "free"

    assert webhook(client, sub_event("subscription.activated", "active"), "evt_1").status_code == 200
    assert client.get("/v1/billing/me").json()["plan"] == "pro"

    # renewal retries keep access; used-up retries drop to Free
    webhook(client, sub_event("subscription.pending", "pending"), "evt_2")
    assert client.get("/v1/billing/me").json()["plan"] == "pro"
    webhook(client, sub_event("subscription.halted", "halted"), "evt_3")
    assert client.get("/v1/billing/me").json()["plan"] == "free"

    # a re-delivered old event is ignored, so it can't turn Pro back on
    webhook(client, sub_event("subscription.activated", "active"), "evt_1")
    assert client.get("/v1/billing/me").json()["plan"] == "free"

    # events for other products on the same Razorpay account are ignored
    webhook(client, sub_event("subscription.activated", "active", plan="plan_other"), "evt_4")
    assert client.get("/v1/billing/me").json()["plan"] == "free"


def test_cancelled_keeps_pro_until_period_end():
    future = {"status": "cancelled", "current_end": "2999-01-01T00:00:00+00:00"}
    past = {"status": "cancelled", "current_end": "2001-01-01T00:00:00+00:00"}
    assert is_pro_row(future) and not is_pro_row(past)


def test_pro_limit_applies_to_quota_check(env):
    import asyncio
    from datetime import datetime

    from app.ledger import QuotaExceededError, QuotaGuard
    from app.store import UsageRecord

    store = InMemoryStore()
    guard = QuotaGuard(store)
    free = guard.get_limit("tryon")
    for i in range(free):
        store.usage.append(UsageRecord(id=str(i), user_id="u1", job_id=None, feature="tryon", provider="fake", model="m", unit_type="images", units=1, estimated_cost_usd=0.0, succeeded=True, created_at=datetime.now(UTC)))
    with pytest.raises(QuotaExceededError):
        asyncio.run(guard.check("u1", "tryon"))
    store.subscriptions["sub_1"] = {"razorpay_subscription_id": "sub_1", "user_id": "u1", "status": "active", "updated_at": "x"}
    asyncio.run(guard.check("u1", "tryon"))  # Pro: same usage is now within the limit


@pytest.mark.asyncio
async def test_supabase_store_dedupes_events_and_upserts():
    from app.job_store import SupabaseJobStore

    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.url.path, request.url.query.decode(), request.headers.get("prefer")))
        if request.url.path.endswith("/billing_events"):
            return httpx.Response(201, json=[] if len(seen) > 1 else [{"event_id": "evt_1"}])
        return httpx.Response(201)

    store = SupabaseJobStore("https://x.supabase.co", "sb_secret_t", transport=httpx.MockTransport(handler))
    assert await store.first_time_event("evt_1") is True
    assert await store.first_time_event("evt_1") is False
    await store.upsert_subscription({"razorpay_subscription_id": "sub_1", "user_id": "u", "status": "active"})
    assert seen[0][2] == "resolution=ignore-duplicates,return=representation"
    assert seen[-1][0].endswith("/subscriptions") and "on_conflict=razorpay_subscription_id" in seen[-1][1]
    assert "merge-duplicates" in seen[-1][2]
