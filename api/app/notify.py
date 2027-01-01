"""Emails through Resend: account and billing messages, plus two optional ones people control.

Always sent (transactional): welcome, pro_welcome, pro_renewal_failed, pro_cancelled, pro_ended.
Optional (each has a preference and a one-click unsubscribe): closet_ready (on by default) and
weekly_outfit (off until the person turns it on).

Env: RESEND_API_KEY (secret), EMAIL_FROM ("Fashion Twin <hello@your-domain>"), APP_URL (the site,
e.g. https://fashiontwin.in), optional PUBLIC_API_URL (defaults to APP_URL + "/api") and
EMAIL_UNSUBSCRIBE_SECRET (falls back to SUPABASE_JWT_SECRET). Without the first two, nothing is
sent. Sending never blocks or fails the action that triggered it: errors are logged and dropped.
Each email is sent at most once per (person, kind, ref), recorded in public.email_log.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import html
import logging
import os
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Protocol

import httpx

from app.store import InMemoryStore

log = logging.getLogger("fashion_twin.email")

RESEND_URL = "https://api.resend.com/emails"
# optional kind -> the preference that controls it
OPTIONAL = {"closet_ready": "closet_ready", "weekly_outfit": "weekly_outfit"}
DEFAULT_PREFS: dict[str, bool] = {"closet_ready": True, "weekly_outfit": False}
KINDS = {"welcome", "pro_welcome", "pro_renewal_failed", "pro_cancelled", "pro_ended", *OPTIONAL}


@dataclass(frozen=True)
class EmailConfig:
    api_key: str
    sender: str
    app_url: str
    api_url: str
    unsubscribe_secret: str

    @classmethod
    def from_env(cls) -> EmailConfig | None:
        key = (os.getenv("RESEND_API_KEY") or "").strip()
        sender = (os.getenv("EMAIL_FROM") or "").strip()
        if not key or not sender:
            return None
        app_url = (os.getenv("APP_URL") or os.getenv("NEXT_PUBLIC_SITE_URL") or "http://localhost:3000").strip().rstrip("/")
        return cls(
            api_key=key,
            sender=sender,
            app_url=app_url,
            api_url=(os.getenv("PUBLIC_API_URL") or f"{app_url}/api").strip().rstrip("/"),
            unsubscribe_secret=unsubscribe_secret(),
        )


def unsubscribe_secret() -> str:
    return (os.getenv("EMAIL_UNSUBSCRIBE_SECRET") or os.getenv("SUPABASE_JWT_SECRET") or "").strip()


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def unsubscribe_token(user_id: str, pref: str, secret: str) -> str:
    body = _b64(f"{user_id}:{pref}".encode())
    sig = _b64(hmac.new(secret.encode(), body.encode(), hashlib.sha256).digest()[:18])
    return f"{body}.{sig}"


def read_unsubscribe_token(token: str, secret: str) -> tuple[str, str] | None:
    """(user_id, preference) from a valid link, else None. Fails closed without a secret."""
    if not secret or token.count(".") != 1:
        return None
    body, sig = token.split(".")
    want = _b64(hmac.new(secret.encode(), body.encode(), hashlib.sha256).digest()[:18])
    if not hmac.compare_digest(want, sig):
        return None
    try:
        user_id, pref = base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)).decode().split(":", 1)
    except (ValueError, UnicodeDecodeError):
        return None
    return (user_id, pref) if pref in DEFAULT_PREFS else None


def long_date(iso: str | None) -> str | None:
    if not iso:
        return None
    try:
        d = datetime.fromisoformat(str(iso))
    except ValueError:
        return None
    return f"{d.day} {d.strftime('%B %Y')}"


# --- templates -------------------------------------------------------------------------------

def _layout(title: str, paragraphs: list[str], cta: tuple[str, str] | None, footer: str) -> str:
    body = "".join(f'<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#27272a">{p}</p>' for p in paragraphs)
    button = (
        f'<p style="margin:22px 0"><a href="{html.escape(cta[1], quote=True)}" '
        'style="display:inline-block;background:#0f3d3e;color:#ffffff;text-decoration:none;'
        f'padding:12px 22px;border-radius:999px;font-weight:600;font-size:14px">{html.escape(cta[0])}</a></p>'
        if cta
        else ""
    )
    return (
        '<!doctype html><html><body style="margin:0;background:#f7f4ef;font-family:-apple-system,Segoe UI,Roboto,sans-serif">'
        '<div style="max-width:520px;margin:0 auto;padding:32px 24px">'
        '<p style="margin:0 0 20px;font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:#0f3d3e;font-weight:700">Fashion Twin</p>'
        f'<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#09090b">{html.escape(title)}</h1>'
        f"{body}{button}"
        f'<p style="margin:28px 0 0;font-size:12px;line-height:1.5;color:#71717a">{footer}</p>'
        "</div></body></html>"
    )


def render(kind: str, ctx: dict[str, Any], cfg: EmailConfig, unsubscribe_url: str | None) -> tuple[str, str, str]:
    """(subject, html, text). Values from ctx are escaped; nothing the person typed is ever included."""
    e = html.escape
    app = cfg.app_url
    end = long_date(ctx.get("current_end"))
    limits = ctx.get("limits") or {}
    footer = "You&rsquo;re getting this because you have a Fashion Twin account."
    if unsubscribe_url:
        footer += f' <a href="{e(unsubscribe_url, quote=True)}" style="color:#71717a">Unsubscribe from these emails</a>.'

    if kind == "welcome":
        subject, title = "Welcome to Fashion Twin", "Your closet, styled by you"
        paras = [
            "Thanks for joining. Three steps get you to your first look:",
            (
                "1. Add five pieces from your closet: photos taken on a bed or a hanger work well.<br>"
                "2. Ask the stylist for an outfit, in English, Hindi or Hinglish.<br>"
                "3. Open the look in 3D or try it on."
            ),
            "Your photos stay private, and you can delete anything from your profile at any time.",
        ]
        cta = ("Open your closet", f"{app}/home")
    elif kind == "pro_welcome":
        subject, title = "You're on Fashion Twin Pro", "Welcome to Pro"
        paras = [
            "Thanks for upgrading. Your higher daily limits are on now:",
            (
                f"{e(str(limits.get('garment_analyze', '')))} closet photos, {e(str(limits.get('tryon', '')))} try-ons, "
                f"{e(str(limits.get('stylist_suggest', '')))} stylist questions and "
                f"{e(str(limits.get('inspiration_recreate', '')))} screenshot recreates a day."
            ),
            f"Pro renews on {e(end)} for ₹{e(str(ctx.get('price_inr', 199)))}." if end else "Pro renews every month.",
            "You can cancel any time from your profile.",
        ]
        cta = ("Manage your plan", f"{app}/profile")
    elif kind == "pro_renewal_failed":
        subject, title = "Your Pro renewal didn't go through", "We couldn't renew Pro"
        paras = [
            "This month's payment for Fashion Twin Pro didn't go through. Razorpay will try again over the next few days.",
            "Please check that your UPI Autopay mandate is still active or that your card works for online payments.",
            "You keep Pro while the retries run. If they all fail, your account moves back to the free plan; your closet and looks stay as they are.",
        ]
        cta = ("Check your plan", f"{app}/profile")
    elif kind == "pro_cancelled":
        subject, title = "Your Pro plan is cancelled", "Pro cancelled"
        paras = [
            f"You won't be charged again. Pro stays on until {e(end)}, then your account moves to the free plan."
            if end
            else "You won't be charged again. Pro stays on until the end of the month you paid for.",
            "Your closet, outfits and looks stay exactly as they are. You can come back to Pro any time.",
        ]
        cta = ("See plans", f"{app}/pricing")
    elif kind == "pro_ended":
        subject, title = "You're back on the free plan", "Your Pro plan has ended"
        paras = [
            "Your account is on the free plan now, with its daily limits. Everything in your closet is still there.",
            "If this wasn't what you meant to happen, you can rejoin Pro in a minute.",
        ]
        cta = ("Rejoin Pro", f"{app}/pricing")
    elif kind == "closet_ready":
        n = int(ctx.get("count") or 0)
        subject, title = "Your closet is ready", f"{n} new pieces are in your closet" if n > 1 else "Your new piece is in your closet"
        paras = [
            "We've finished tagging your photos: type, colour, pattern and fit. Check them over and fix anything we got wrong.",
            "Then build an outfit or ask the stylist what to wear.",
        ]
        cta = ("Build an outfit", f"{app}/create/outfit")
    elif kind == "weekly_outfit":
        items = [e(str(x)) for x in (ctx.get("items") or [])][:5]
        subject, title = "This week's outfit idea", "An outfit from your own closet"
        paras = [
            "Here's a combination from your closet you might not have tried:",
            "<strong>" + " + ".join(items) + "</strong>" if items else "",
            e(str(ctx.get("why") or "")),
        ]
        paras = [p for p in paras if p]
        ids = ",".join(str(i) for i in (ctx.get("item_ids") or []))
        cta = ("Open this look", f"{app}/create/outfit?items={ids}" if ids else f"{app}/create/outfit")
    else:
        raise ValueError(f"unknown email kind {kind}")

    text_lines = [title, ""] + [
        p.replace("<br>", "\n").replace("<strong>", "").replace("</strong>", "").replace("&rsquo;", "'") for p in paras
    ]
    if cta:
        text_lines += ["", f"{cta[0]}: {cta[1]}"]
    if unsubscribe_url:
        text_lines += ["", f"Unsubscribe: {unsubscribe_url}"]
    return subject, _layout(title, paras, cta, footer), "\n".join(text_lines)


# --- where people's addresses, preferences and the send log live ---------------------------

class EmailStore(Protocol):
    async def user_email(self, user_id: str) -> str | None: ...
    async def email_prefs(self, user_id: str) -> dict[str, bool]: ...
    async def set_email_prefs(self, user_id: str, prefs: dict[str, bool]) -> dict[str, bool]: ...
    async def email_already_sent(self, user_id: str, kind: str, ref: str) -> bool: ...
    async def record_email(self, user_id: str, kind: str, ref: str) -> None: ...


class MemoryEmailStore:
    """Demo/local: demo users have no address, so tests set one in store.user_emails."""

    def __init__(self, store: InMemoryStore) -> None:
        self.store = store

    async def user_email(self, user_id: str) -> str | None:
        return self.store.user_emails.get(user_id)

    async def email_prefs(self, user_id: str) -> dict[str, bool]:
        return {**DEFAULT_PREFS, **self.store.email_prefs.get(user_id, {})}

    async def set_email_prefs(self, user_id: str, prefs: dict[str, bool]) -> dict[str, bool]:
        clean = {k: bool(v) for k, v in prefs.items() if k in DEFAULT_PREFS}
        self.store.email_prefs[user_id] = {**self.store.email_prefs.get(user_id, {}), **clean}
        return await self.email_prefs(user_id)

    async def email_already_sent(self, user_id: str, kind: str, ref: str) -> bool:
        return (user_id, kind, ref) in self.store.email_log

    async def record_email(self, user_id: str, kind: str, ref: str) -> None:
        self.store.email_log.add((user_id, kind, ref))


class Mailer:
    def __init__(self, cfg: EmailConfig | None, store: EmailStore, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self.cfg = cfg
        self.store = store
        self.transport = transport

    async def send(self, user_id: str, kind: str, ref: str, ctx: dict[str, Any] | None = None) -> bool:
        """Sends one email if it's set up, wanted and not sent before. Never raises."""
        if self.cfg is None or kind not in KINDS:
            return False
        try:
            pref = OPTIONAL.get(kind)
            if pref and not (await self.store.email_prefs(user_id)).get(pref, False):
                return False
            if await self.store.email_already_sent(user_id, kind, ref):
                return False
            to = await self.store.user_email(user_id)
            if not to:
                return False
            unsub = None
            headers: dict[str, str] = {}
            if pref and self.cfg.unsubscribe_secret:
                token = unsubscribe_token(user_id, pref, self.cfg.unsubscribe_secret)
                unsub = f"{self.cfg.app_url}/unsubscribe?token={token}"
                # RFC 8058 one-click: mail apps POST straight to the API
                headers = {
                    "List-Unsubscribe": f"<{self.cfg.api_url}/v1/email/unsubscribe?token={token}>",
                    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
                }
            elif pref:
                return False  # an optional email without a working unsubscribe link is not sent
            subject, body_html, body_text = render(kind, ctx or {}, self.cfg, unsub)
            payload: dict[str, Any] = {
                "from": self.cfg.sender,
                "to": [to],
                "subject": subject,
                "html": body_html,
                "text": body_text,
                "tags": [{"name": "kind", "value": kind}],
            }
            if headers:
                payload["headers"] = headers
            async with httpx.AsyncClient(timeout=15.0, transport=self.transport) as client:
                resp = await client.post(
                    RESEND_URL,
                    json=payload,
                    headers={"Authorization": f"Bearer {self.cfg.api_key}", "Idempotency-Key": f"{kind}/{user_id}/{ref}"[:256]},
                )
            if resp.status_code >= 300:
                log.warning("email %s for a user failed with HTTP %s", kind, resp.status_code)
                return False
            await self.store.record_email(user_id, kind, ref)
            return True
        except Exception:
            # an email problem must never break payments, uploads or sign-up
            log.exception("email %s could not be sent", kind)
            return False
