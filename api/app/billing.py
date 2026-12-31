"""Pro subscriptions through Razorpay (UPI Autopay and cards with RBI e-mandates).

Flow: the app asks /v1/billing/subscribe for a Razorpay subscription, opens Razorpay Checkout
with it, and sends the signed result to /v1/billing/verify. Razorpay's webhooks
(/v1/billing/webhook) then keep the plan status current: renewals, failed charges,
cancellations. Card and UPI details never touch our servers.

Env: RAZORPAY_KEY_ID, RAZORPAY_PLAN_ID (both public-safe) and, as secrets, RAZORPAY_KEY_SECRET
and RAZORPAY_WEBHOOK_SECRET. Without them billing reports "not set up" and everyone is Free.
"""

from __future__ import annotations

import hashlib
import hmac
import os
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import httpx

from app.store import InMemoryStore

RAZORPAY_API = "https://api.razorpay.com/v1"
PRO_PRICE_INR = 199
# Statuses that keep Pro on. "pending" is Razorpay retrying a failed renewal: keep access
# during the retries; "halted" (retries used up) drops back to Free.
PRO_STATUSES = {"authenticated", "active", "pending"}
KNOWN_STATUSES = PRO_STATUSES | {"created", "halted", "cancelled", "completed", "expired", "paused"}


class BillingError(RuntimeError):
    pass


@dataclass(frozen=True)
class BillingConfig:
    key_id: str
    key_secret: str
    plan_id: str
    webhook_secret: str

    @classmethod
    def from_env(cls) -> BillingConfig | None:
        vals = {k: (os.getenv(k) or "").strip() for k in ("RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_PLAN_ID")}
        if not all(vals.values()):
            return None
        return cls(
            key_id=vals["RAZORPAY_KEY_ID"],
            key_secret=vals["RAZORPAY_KEY_SECRET"],
            plan_id=vals["RAZORPAY_PLAN_ID"],
            webhook_secret=(os.getenv("RAZORPAY_WEBHOOK_SECRET") or "").strip(),
        )


def _hmac_ok(message: bytes, signature: str, secret: str) -> bool:
    # fail closed: an empty key is public knowledge and would let anyone forge a signature
    if not secret or not signature:
        return False
    expected = hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)


def checkout_signature_ok(payment_id: str, subscription_id: str, signature: str, key_secret: str) -> bool:
    """Razorpay Checkout signs "<payment_id>|<subscription_id>" with the API key secret."""
    return _hmac_ok(f"{payment_id}|{subscription_id}".encode(), signature, key_secret)


def webhook_signature_ok(raw_body: bytes, signature: str, webhook_secret: str) -> bool:
    """Webhooks sign the exact raw request body with the webhook secret."""
    return _hmac_ok(raw_body, signature, webhook_secret)


def _ts(value: Any) -> str | None:
    if isinstance(value, (int, float)) and value > 0:
        return datetime.fromtimestamp(value, tz=UTC).isoformat()
    return None


def row_from_entity(entity: dict[str, Any], user_id: str) -> dict[str, Any]:
    """Our subscriptions row from a Razorpay subscription entity. cancel_at_cycle_end is not
    in the entity, so it is left out here and set only by our own cancel endpoint."""
    status = str(entity.get("status") or "created")
    return {
        "razorpay_subscription_id": str(entity["id"]),
        "user_id": user_id,
        "plan_id": str(entity.get("plan_id") or ""),
        "status": status if status in KNOWN_STATUSES else "created",
        "current_start": _ts(entity.get("current_start")),
        "current_end": _ts(entity.get("current_end")),
        "updated_at": datetime.now(UTC).isoformat(),
    }


def is_pro_row(row: dict[str, Any]) -> bool:
    if row.get("status") in PRO_STATUSES:
        return True
    # cancelled at the end of a paid month: Pro until that month runs out
    end = row.get("current_end")
    if row.get("status") == "cancelled" and end:
        try:
            return datetime.fromisoformat(str(end)) > datetime.now(UTC)
        except ValueError:
            return False
    return False


def best_row(rows: list[dict[str, Any]]) -> dict[str, Any] | None:
    """The row that decides the plan: any Pro row first, else the most recent."""
    if not rows:
        return None
    pro = [r for r in rows if is_pro_row(r)]
    pool = pro or rows
    return max(pool, key=lambda r: str(r.get("updated_at") or ""))


class RazorpayClient:
    def __init__(self, cfg: BillingConfig, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self.cfg = cfg
        self.transport = transport

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            base_url=RAZORPAY_API, auth=(self.cfg.key_id, self.cfg.key_secret), timeout=20.0, transport=self.transport
        )

    async def _call(self, method: str, path: str, json: dict[str, Any] | None = None) -> dict[str, Any]:
        async with self._client() as c:
            resp = await c.request(method, path, json=json)
        if resp.status_code >= 300:
            # Razorpay's error description is safe to log but not to show; callers map it
            raise BillingError(f"razorpay {method} {path} -> {resp.status_code}")
        data = resp.json()
        return data if isinstance(data, dict) else {}

    async def create_subscription(self, user_id: str) -> dict[str, Any]:
        return await self._call(
            "POST",
            "/subscriptions",
            {
                "plan_id": self.cfg.plan_id,
                # monthly for up to 10 years; the user can cancel any time
                "total_count": 120,
                "customer_notify": True,
                "notes": {"user_id": user_id},
            },
        )

    async def fetch_subscription(self, subscription_id: str) -> dict[str, Any]:
        return await self._call("GET", f"/subscriptions/{subscription_id}")

    async def cancel_at_cycle_end(self, subscription_id: str) -> dict[str, Any]:
        return await self._call("POST", f"/subscriptions/{subscription_id}/cancel", {"cancel_at_cycle_end": True})


class MemoryBilling:
    """Plan status for demo users and local dev (no Supabase)."""

    def __init__(self, store: InMemoryStore) -> None:
        self.store = store

    async def subscriptions_for(self, user_id: str) -> list[dict[str, Any]]:
        return [r for r in self.store.subscriptions.values() if r["user_id"] == user_id]

    async def subscription(self, subscription_id: str) -> dict[str, Any] | None:
        return self.store.subscriptions.get(subscription_id)

    async def upsert_subscription(self, row: dict[str, Any]) -> None:
        self.store.subscriptions[row["razorpay_subscription_id"]] = {
            **self.store.subscriptions.get(row["razorpay_subscription_id"], {}),
            **row,
        }

    async def first_time_event(self, event_id: str) -> bool:
        if event_id in self.store.billing_events:
            return False
        self.store.billing_events.add(event_id)
        return True

    async def is_pro(self, user_id: str) -> bool:
        row = best_row(await self.subscriptions_for(user_id))
        return bool(row and is_pro_row(row))
