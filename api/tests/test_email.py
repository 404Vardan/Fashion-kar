"""Emails: sent once, only when wanted, never blocking, with working one-click unsubscribe."""

import hashlib
import hmac
import json
import time

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.notify import (
    EmailConfig,
    Mailer,
    MemoryEmailStore,
    read_unsubscribe_token,
    render,
    unsubscribe_token,
)
from app.store import InMemoryStore

CFG = EmailConfig(api_key="re_test", sender="Fashion Twin <hi@example.com>", app_url="https://ft.example", api_url="https://ft.example/api", unsubscribe_secret="unsub-secret")


class Outbox:
    def __init__(self, status: int = 200):
        self.sent: list[dict] = []
        self.status = status

    def handler(self, request: httpx.Request) -> httpx.Response:
        assert request.url == httpx.URL("https://api.resend.com/emails")
        assert request.headers["authorization"] == "Bearer re_test"
        body = json.loads(request.content)
        body["_idem"] = request.headers.get("idempotency-key")
        self.sent.append(body)
        return httpx.Response(self.status, json={"id": f"em_{len(self.sent)}"})


def mailer_with(outbox: Outbox, store: InMemoryStore | None = None):
    store = store or InMemoryStore()
    store.user_emails["u1"] = "person@example.com"
    return Mailer(CFG, MemoryEmailStore(store), httpx.MockTransport(outbox.handler)), store


def test_unsubscribe_tokens_are_signed():
    t = unsubscribe_token("u1", "weekly_outfit", "s")
    assert read_unsubscribe_token(t, "s") == ("u1", "weekly_outfit")
    assert read_unsubscribe_token(t, "other") is None
    assert read_unsubscribe_token(t, "") is None  # fails closed without a secret
    _body, sig = t.split(".")
    assert read_unsubscribe_token(unsubscribe_token("u2", "weekly_outfit", "s").split(".")[0] + "." + sig, "s") is None
    assert read_unsubscribe_token(unsubscribe_token("u1", "pro_welcome", "s"), "s") is None  # not an optional email


def test_templates_escape_and_link():
    _subject, html_body, text = render("weekly_outfit", {"items": ["<script>x</script> shirt"], "item_ids": ["a", "b"], "why": "Good"}, CFG, "https://ft.example/unsubscribe?token=t")
    assert "<script>" not in html_body and "&lt;script&gt;" in html_body
    assert "https://ft.example/create/outfit?items=a,b" in html_body and "Unsubscribe" in html_body
    assert "Unsubscribe: https://ft.example/unsubscribe?token=t" in text
    for kind in ("welcome", "pro_welcome", "pro_renewal_failed", "pro_cancelled", "pro_ended", "closet_ready"):
        subj, h, t = render(kind, {"current_end": "2027-01-28T00:00:00+00:00", "count": 4, "limits": {"tryon": 40}}, CFG, None)
        assert subj and "Fashion Twin" in h and "Unsubscribe" not in h and t
    assert "28 January 2027" in render("pro_cancelled", {"current_end": "2027-01-28T00:00:00+00:00"}, CFG, None)[1]


@pytest.mark.asyncio
async def test_sends_once_with_idempotency_key():
    out = Outbox()
    m, _ = mailer_with(out)
    assert await m.send("u1", "welcome", "once") is True
    assert await m.send("u1", "welcome", "once") is False  # already sent
    assert len(out.sent) == 1
    msg = out.sent[0]
    assert msg["to"] == ["person@example.com"] and msg["_idem"] == "welcome/u1/once"
    assert "headers" not in msg  # transactional: no unsubscribe header


@pytest.mark.asyncio
async def test_optional_emails_respect_preferences_and_carry_one_click_unsubscribe():
    out = Outbox()
    m, store = mailer_with(out)
    assert await m.send("u1", "weekly_outfit", "2027-W01", {"items": ["a"]}) is False  # off by default
    assert await m.send("u1", "closet_ready", "job1", {"count": 4}) is True  # on by default
    hdr = out.sent[0]["headers"]
    assert hdr["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    assert hdr["List-Unsubscribe"].startswith("<https://ft.example/api/v1/email/unsubscribe?token=")
    store.email_prefs["u1"] = {"closet_ready": False}
    assert await m.send("u1", "closet_ready", "job2", {"count": 4}) is False


@pytest.mark.asyncio
async def test_failures_never_raise_and_are_retried_later():
    out = Outbox(status=500)
    m, store = mailer_with(out)
    assert await m.send("u1", "welcome", "once") is False
    assert not store.email_log  # not marked sent, so a later attempt can still go out
    assert await Mailer(None, MemoryEmailStore(store)).send("u1", "welcome", "once") is False  # not set up
    assert await m.send("nobody", "welcome", "once") is False  # no address


def env(monkeypatch):
    monkeypatch.setenv("RESEND_API_KEY", "re_test")
    monkeypatch.setenv("EMAIL_FROM", "Fashion Twin <hi@example.com>")
    monkeypatch.setenv("APP_URL", "https://ft.example")
    monkeypatch.setenv("EMAIL_UNSUBSCRIBE_SECRET", "unsub-secret")
    for k, v in {"RAZORPAY_KEY_ID": "k", "RAZORPAY_KEY_SECRET": "rs", "RAZORPAY_PLAN_ID": "plan_p", "RAZORPAY_WEBHOOK_SECRET": "wh"}.items():
        monkeypatch.setenv(k, v)


def make_app(outbox: Outbox):
    store = InMemoryStore()
    store.user_emails["demo-user"] = "demo@example.com"

    def rzp(request: httpx.Request) -> httpx.Response:
        now = int(time.time())
        e = {"id": "sub_1", "plan_id": "plan_p", "status": "active", "current_start": now, "current_end": now + 30 * 86400}
        return httpx.Response(200, json={**e, "status": "created"} if request.url.path.endswith("/subscriptions") else e)

    app = create_app(store=store, razorpay_transport=httpx.MockTransport(rzp), email_transport=httpx.MockTransport(outbox.handler))
    return TestClient(app), store


def test_preferences_and_unsubscribe_endpoints(monkeypatch):
    env(monkeypatch)
    client, _ = make_app(Outbox())
    assert client.get("/v1/me/email-preferences").json() == {"closet_ready": True, "weekly_outfit": False, "available": True}
    assert client.put("/v1/me/email-preferences", json={"weekly_outfit": True}).json()["weekly_outfit"] is True
    token = unsubscribe_token("demo-user", "weekly_outfit", "unsub-secret")
    # mail-app one-click: token in the URL
    assert client.post(f"/v1/email/unsubscribe?token={token}", content=b"List-Unsubscribe=One-Click").json() == {"unsubscribed": "weekly_outfit"}
    assert client.get("/v1/me/email-preferences").json()["weekly_outfit"] is False
    # the page's button: token in the JSON body
    t2 = unsubscribe_token("demo-user", "closet_ready", "unsub-secret")
    assert client.post("/v1/email/unsubscribe", json={"token": t2}).status_code == 200
    assert client.post("/v1/email/unsubscribe", json={"token": "nope.nope"}).status_code == 400


def test_welcome_email_endpoint_sends_once(monkeypatch):
    env(monkeypatch)
    out = Outbox()
    client, _ = make_app(out)
    assert client.post("/v1/me/welcome-email").status_code == 202
    client.post("/v1/me/welcome-email")
    assert [m["subject"] for m in out.sent] == ["Welcome to Fashion Twin"]


def sign(b: bytes, s: str) -> str:
    return hmac.new(s.encode(), b, hashlib.sha256).hexdigest()


def hook(client, status: str, event_id: str, end_offset: int = 30 * 86400):
    raw = json.dumps({"event": f"subscription.{status}", "payload": {"subscription": {"entity": {
        "id": "sub_1", "plan_id": "plan_p", "status": status, "current_end": int(time.time()) + end_offset, "notes": {"user_id": "demo-user"}}}}}).encode()
    return client.post("/v1/billing/webhook", content=raw, headers={"x-razorpay-signature": sign(raw, "wh"), "x-razorpay-event-id": event_id})


def test_billing_emails(monkeypatch):
    env(monkeypatch)
    out = Outbox()
    client, _ = make_app(out)
    client.post("/v1/billing/subscribe")
    assert out.sent == []  # nothing until a payment is confirmed
    client.post("/v1/billing/verify", json={"razorpay_payment_id": "pay_1", "razorpay_subscription_id": "sub_1", "razorpay_signature": sign(b"pay_1|sub_1", "rs")})
    hook(client, "activated", "e1")  # Razorpay's activation after our verify: no second welcome
    hook(client, "charged", "e2")
    assert [m["subject"] for m in out.sent] == ["You're on Fashion Twin Pro"]
    assert "40 try-ons" in out.sent[0]["html"]

    hook(client, "pending", "e3")
    hook(client, "pending", "e4")  # another retry in the same month: no second email
    hook(client, "halted", "e5", end_offset=-60)
    subjects = [m["subject"] for m in out.sent]
    assert subjects[1:] == ["Your Pro renewal didn't go through", "You're back on the free plan"]


def test_cancel_email(monkeypatch):
    env(monkeypatch)
    out = Outbox()
    client, _ = make_app(out)
    client.post("/v1/billing/subscribe")
    client.post("/v1/billing/verify", json={"razorpay_payment_id": "pay_1", "razorpay_subscription_id": "sub_1", "razorpay_signature": sign(b"pay_1|sub_1", "rs")})
    client.post("/v1/billing/cancel")
    assert out.sent[-1]["subject"] == "Your Pro plan is cancelled"
    assert "Pro stays on until" in out.sent[-1]["html"]


@pytest.mark.asyncio
async def test_weekly_outfit_comes_from_the_closet_without_ai_cost():
    from app.weekly_email import pick_outfit, week_ref

    store = InMemoryStore()
    store.seed_demo_user("u1")
    picks = {tuple((await pick_outfit(list(store.wardrobe.values()), f"2027-W{w:02d}"))["item_ids"]) for w in range(1, 5)}
    assert picks  # always finds a look in the demo closet
    assert week_ref().count("-W") == 1


def test_worker_emails_after_a_big_batch_only(monkeypatch):
    import asyncio

    from app.store import JobRecord
    from app.worker import Worker

    env(monkeypatch)
    out = Outbox()
    store = InMemoryStore()
    store.user_emails["u1"] = "person@example.com"
    worker = Worker(MemoryEmailStore(store), bridge=None, jwt_secret="x")  # type: ignore[arg-type]
    worker.email_transport = httpx.MockTransport(out.handler)

    def job(n: int, status: str = "succeeded", jid: str = "j1") -> JobRecord:
        return JobRecord(id=jid, user_id="u1", job_type="garment_analyze", status=status, idempotency_key=jid, progress=100, payload={"image_ids": [f"i{k}" for k in range(n)]})

    assert asyncio.run(worker.notify_closet_ready(job(2))) is False  # small batch: no email
    assert asyncio.run(worker.notify_closet_ready(job(5, status="failed"))) is False
    assert asyncio.run(worker.notify_closet_ready(job(5))) is True
    assert asyncio.run(worker.notify_closet_ready(job(5))) is False  # same job: once
    assert out.sent[0]["subject"] == "Your closet is ready" and "5 new pieces" in out.sent[0]["html"]


@pytest.mark.asyncio
async def test_supabase_email_lookups():
    from app.job_store import SupabaseJobStore

    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(str(request.url))
        assert request.headers["apikey"] == "sb_secret_t"
        if "/auth/v1/admin/users/" in request.url.path:
            return httpx.Response(200, json={"id": "u1", "email": "p@example.com"})
        if request.url.path.endswith("/email_preferences") and request.method == "GET":
            return httpx.Response(200, json=[{"closet_ready": False, "weekly_outfit": True}] if "weekly_outfit=is.true" not in str(request.url) else [{"user_id": "u1"}])
        return httpx.Response(200, json=[])

    s = SupabaseJobStore("https://x.supabase.co", "sb_secret_t", transport=httpx.MockTransport(handler))
    assert await s.user_email("u1") == "p@example.com"
    assert seen[-1] == "https://x.supabase.co/auth/v1/admin/users/u1"
    assert await s.email_prefs("u1") == {"closet_ready": False, "weekly_outfit": True}
    assert await s.weekly_outfit_subscribers() == ["u1"]
    assert await s.email_already_sent("u1", "welcome", "once") is False


@pytest.mark.asyncio
async def test_weekly_run_sends_to_subscribers_with_enough_pieces(monkeypatch):
    from app.weekly_email import run

    store = InMemoryStore()
    store.seed_demo_user("u1")
    closet = list(store.wardrobe.values())

    class Jobs(MemoryEmailStore):
        async def weekly_outfit_subscribers(self):
            return ["u1", "u2"]

    class Bridge:
        supabase_url = "http://sb.test"

        async def list_wardrobe(self, user_id, token):
            return closet if user_id == "u1" else closet[:1]

    out = Outbox()
    jobs = Jobs(store)
    store.user_emails.update({"u1": "a@example.com", "u2": "b@example.com"})
    store.email_prefs.update({"u1": {"weekly_outfit": True}, "u2": {"weekly_outfit": True}})
    mailer = Mailer(CFG, jobs, httpx.MockTransport(out.handler))
    assert await run(jobs, Bridge(), "secret", mailer, "2027-W02") == 1  # u2 has too few pieces
    assert await run(jobs, Bridge(), "secret", mailer, "2027-W02") == 0  # re-run the same week: nothing
    assert out.sent[0]["to"] == ["a@example.com"] and "/create/outfit?items=" in out.sent[0]["html"]
