"""Where jobs and AI usage live.

MemoryJobStore keeps today's behaviour for local dev, CI and demo users. SupabaseJobStore puts
them in public.jobs and public.ai_usage, so any number of API instances and workers share one
queue. Those two tables are writable by service_role only, so this store uses the secret key and
always filters by user_id itself. User data (wardrobe, images, matches) never goes through here:
the worker reads and writes it under the job owner's own row-level security.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Protocol
from urllib.parse import quote

import httpx

from app.store import InMemoryStore, JobRecord, UsageRecord

# Columns the API is allowed to change on a job row
_MUTABLE = ("status", "progress", "payload", "result", "error_code", "error_message", "retry_count")


@dataclass
class UsageSummary:
    month_spend_usd: float
    product_today_spend_usd: float
    user_used_today: int


class JobStore(Protocol):
    async def create_or_get_job(
        self, user_id: str, job_type: str, idempotency_key: str, payload: dict[str, Any]
    ) -> tuple[JobRecord, bool]: ...

    async def get_job(self, user_id: str, job_id: str) -> JobRecord | None: ...

    async def save_job(self, job: JobRecord) -> None: ...


class MemoryJobStore:
    """Async face over InMemoryStore; jobs are mutated in place, so save is a no-op."""

    def __init__(self, store: InMemoryStore) -> None:
        self.store = store

    async def create_or_get_job(
        self, user_id: str, job_type: str, idempotency_key: str, payload: dict[str, Any]
    ) -> tuple[JobRecord, bool]:
        return self.store.create_or_get_job(user_id, job_type, idempotency_key, payload)

    async def get_job(self, user_id: str, job_id: str) -> JobRecord | None:
        return self.store.get_job(user_id, job_id)

    async def save_job(self, job: JobRecord) -> None:
        return None


def _parse_ts(raw: Any) -> datetime:
    if isinstance(raw, datetime):
        return raw
    if isinstance(raw, str) and raw:
        return datetime.fromisoformat(raw)
    return datetime.now(UTC)


def row_to_job(row: dict[str, Any]) -> JobRecord:
    return JobRecord(
        id=str(row["id"]),
        user_id=str(row["user_id"]),
        job_type=row["job_type"],
        status=row["status"],
        idempotency_key=row["idempotency_key"],
        progress=int(row.get("progress") or 0),
        payload=row.get("payload") or {},
        result=row.get("result"),
        error_code=row.get("error_code"),
        error_message=row.get("error_message"),
        retry_count=int(row.get("retry_count") or 0),
        created_at=_parse_ts(row.get("created_at")),
        updated_at=_parse_ts(row.get("updated_at")),
    )


class SupabaseJobStore:
    """public.jobs and public.ai_usage over PostgREST with the service key."""

    def __init__(
        self,
        supabase_url: str,
        secret_key: str,
        transport: httpx.AsyncBaseTransport | None = None,
        lease_seconds: int = 120,
    ) -> None:
        self.base = supabase_url.rstrip("/") + "/rest/v1"
        self.secret_key = secret_key
        self.transport = transport
        self.lease_seconds = lease_seconds

    @classmethod
    def from_env(cls) -> SupabaseJobStore | None:
        url = (os.getenv("SUPABASE_URL") or os.getenv("NEXT_PUBLIC_SUPABASE_URL") or "").strip()
        key = (os.getenv("SUPABASE_SECRET_KEY") or "").strip()
        if not url or not key:
            return None
        return cls(url, key)

    def _headers(self, extra: dict[str, str] | None = None) -> dict[str, str]:
        hdrs = {"apikey": self.secret_key, "Content-Type": "application/json"}
        # Legacy service_role keys are JWTs and go in Authorization too; new sb_secret_ keys
        # are sent in apikey alone
        if self.secret_key.startswith("eyJ"):
            hdrs["Authorization"] = f"Bearer {self.secret_key}"
        if extra:
            hdrs.update(extra)
        return hdrs

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(timeout=15.0, transport=self.transport)

    @staticmethod
    def _check(resp: httpx.Response, what: str) -> None:
        if resp.status_code >= 300:
            raise RuntimeError(f"Supabase {what} failed with HTTP {resp.status_code}")

    async def create_or_get_job(
        self, user_id: str, job_type: str, idempotency_key: str, payload: dict[str, Any]
    ) -> tuple[JobRecord, bool]:
        async with self._client() as client:
            resp = await client.post(
                f"{self.base}/jobs?on_conflict=user_id,idempotency_key",
                headers=self._headers(
                    {"Prefer": "return=representation,resolution=ignore-duplicates"}
                ),
                json={
                    "user_id": user_id,
                    "job_type": job_type,
                    "idempotency_key": idempotency_key,
                    "payload": payload,
                },
            )
            self._check(resp, "job insert")
            rows = resp.json()
            if rows:
                return row_to_job(rows[0]), True
            # Duplicate idempotency key: return the job that already exists
            resp = await client.get(
                f"{self.base}/jobs?user_id=eq.{quote(user_id)}"
                f"&idempotency_key=eq.{quote(idempotency_key, safe='')}&limit=1",
                headers=self._headers(),
            )
            self._check(resp, "job lookup")
            rows = resp.json()
            if not rows:
                raise RuntimeError("Job insert was ignored but no existing job was found")
            return row_to_job(rows[0]), False

    async def get_job(self, user_id: str, job_id: str) -> JobRecord | None:
        async with self._client() as client:
            resp = await client.get(
                f"{self.base}/jobs?id=eq.{quote(job_id, safe='')}&user_id=eq.{quote(user_id)}&limit=1",
                headers=self._headers(),
            )
        if resp.status_code == 400:
            return None  # not a uuid
        self._check(resp, "job read")
        rows = resp.json()
        return row_to_job(rows[0]) if rows else None

    async def find_inspiration_job(self, user_id: str, inspiration_id: str) -> JobRecord | None:
        async with self._client() as client:
            resp = await client.get(
                f"{self.base}/jobs?user_id=eq.{quote(user_id)}&job_type=eq.inspiration_recreate"
                f"&payload->>inspiration_id=eq.{quote(inspiration_id, safe='')}&limit=1",
                headers=self._headers(),
            )
        self._check(resp, "inspiration job read")
        rows = resp.json()
        return row_to_job(rows[0]) if rows else None

    async def save_job(self, job: JobRecord) -> None:
        body: dict[str, Any] = {k: getattr(job, k) for k in _MUTABLE}
        body["retry_count"] = min(int(job.retry_count), 3)  # matches the column's check constraint
        now = datetime.now(UTC)
        if job.status in ("succeeded", "failed", "cancelled"):
            body["completed_at"] = now.isoformat()
            body["locked_by"] = None
        elif job.status == "running":
            # Every save while running renews the worker's lease
            body["next_run_at"] = (now + timedelta(seconds=self.lease_seconds)).isoformat()
        async with self._client() as client:
            resp = await client.patch(
                f"{self.base}/jobs?id=eq.{quote(job.id, safe='')}&user_id=eq.{quote(job.user_id)}",
                headers=self._headers({"Prefer": "return=minimal"}),
                json=body,
            )
        self._check(resp, "job update")

    async def claim_jobs(self, worker_id: str, limit: int = 1) -> list[JobRecord]:
        async with self._client() as client:
            resp = await client.post(
                f"{self.base}/rpc/claim_jobs",
                headers=self._headers(),
                json={"p_worker": worker_id, "p_limit": limit, "p_lease_seconds": self.lease_seconds},
            )
        self._check(resp, "claim_jobs")
        return [row_to_job(r) for r in resp.json()]

    async def insert_usage(self, records: list[UsageRecord]) -> None:
        if not records:
            return
        async with self._client() as client:
            resp = await client.post(
                f"{self.base}/ai_usage",
                headers=self._headers({"Prefer": "return=minimal"}),
                json=[
                    {
                        "user_id": r.user_id,
                        "job_id": r.job_id,
                        "feature": r.feature,
                        "provider": r.provider,
                        "model": r.model,
                        "unit_type": r.unit_type,
                        "units": r.units,
                        "estimated_cost_usd": r.estimated_cost_usd,
                        "succeeded": r.succeeded,
                    }
                    for r in records
                ],
            )
        self._check(resp, "ai_usage insert")

    # --- Pro subscriptions (public.subscriptions; written only with the secret key) ---

    async def subscriptions_for(self, user_id: str) -> list[dict[str, Any]]:
        async with self._client() as client:
            resp = await client.get(
                f"{self.base}/subscriptions?user_id=eq.{quote(user_id, safe='')}&select=*",
                headers=self._headers(),
            )
        self._check(resp, "subscriptions_for")
        rows = resp.json()
        return rows if isinstance(rows, list) else []

    async def subscription(self, subscription_id: str) -> dict[str, Any] | None:
        async with self._client() as client:
            resp = await client.get(
                f"{self.base}/subscriptions?razorpay_subscription_id=eq.{quote(subscription_id, safe='')}&select=*&limit=1",
                headers=self._headers(),
            )
        self._check(resp, "subscription")
        rows = resp.json()
        return rows[0] if isinstance(rows, list) and rows else None

    async def upsert_subscription(self, row: dict[str, Any]) -> None:
        async with self._client() as client:
            resp = await client.post(
                f"{self.base}/subscriptions?on_conflict=razorpay_subscription_id",
                headers=self._headers({"Prefer": "resolution=merge-duplicates,return=minimal"}),
                json=row,
            )
        self._check(resp, "upsert_subscription")

    async def first_time_event(self, event_id: str) -> bool:
        """Records a webhook event id; False when Razorpay is re-delivering one we handled."""
        async with self._client() as client:
            resp = await client.post(
                f"{self.base}/billing_events?on_conflict=event_id",
                headers=self._headers({"Prefer": "resolution=ignore-duplicates,return=representation"}),
                json={"event_id": event_id},
            )
        self._check(resp, "first_time_event")
        rows = resp.json()
        return bool(rows)

    async def is_pro(self, user_id: str) -> bool:
        from app.billing import best_row, is_pro_row

        row = best_row(await self.subscriptions_for(user_id))
        return bool(row and is_pro_row(row))

    # --- email: addresses from Supabase Auth, preferences and the send log in public ---

    async def user_email(self, user_id: str) -> str | None:
        auth_base = self.base.removesuffix("/rest/v1") + "/auth/v1"
        async with self._client() as client:
            resp = await client.get(f"{auth_base}/admin/users/{quote(user_id, safe='')}", headers=self._headers())
        if resp.status_code == 404:
            return None
        self._check(resp, "user_email")
        data = resp.json()
        email = data.get("email") if isinstance(data, dict) else None
        return str(email) if email else None

    async def email_prefs(self, user_id: str) -> dict[str, bool]:
        from app.notify import DEFAULT_PREFS

        async with self._client() as client:
            resp = await client.get(
                f"{self.base}/email_preferences?user_id=eq.{quote(user_id, safe='')}&select=closet_ready,weekly_outfit",
                headers=self._headers(),
            )
        self._check(resp, "email_prefs")
        rows = resp.json()
        row = rows[0] if isinstance(rows, list) and rows else {}
        return {k: bool(row.get(k, v)) for k, v in DEFAULT_PREFS.items()}

    async def set_email_prefs(self, user_id: str, prefs: dict[str, bool]) -> dict[str, bool]:
        from app.notify import DEFAULT_PREFS

        clean = {k: bool(v) for k, v in prefs.items() if k in DEFAULT_PREFS}
        async with self._client() as client:
            resp = await client.post(
                f"{self.base}/email_preferences?on_conflict=user_id",
                headers=self._headers({"Prefer": "resolution=merge-duplicates,return=minimal"}),
                json={"user_id": user_id, **clean, "updated_at": datetime.now(UTC).isoformat()},
            )
        self._check(resp, "set_email_prefs")
        return await self.email_prefs(user_id)

    async def email_already_sent(self, user_id: str, kind: str, ref: str) -> bool:
        async with self._client() as client:
            resp = await client.get(
                f"{self.base}/email_log?user_id=eq.{quote(user_id, safe='')}&kind=eq.{quote(kind, safe='')}"
                f"&ref=eq.{quote(ref, safe='')}&select=kind&limit=1",
                headers=self._headers(),
            )
        self._check(resp, "email_already_sent")
        rows = resp.json()
        return bool(rows)

    async def record_email(self, user_id: str, kind: str, ref: str) -> None:
        async with self._client() as client:
            resp = await client.post(
                f"{self.base}/email_log?on_conflict=user_id,kind,ref",
                headers=self._headers({"Prefer": "resolution=ignore-duplicates,return=minimal"}),
                json={"user_id": user_id, "kind": kind, "ref": ref},
            )
        self._check(resp, "record_email")

    async def weekly_outfit_subscribers(self) -> list[str]:
        async with self._client() as client:
            resp = await client.get(
                f"{self.base}/email_preferences?weekly_outfit=is.true&select=user_id", headers=self._headers()
            )
        self._check(resp, "weekly_outfit_subscribers")
        rows = resp.json()
        return [str(r["user_id"]) for r in rows] if isinstance(rows, list) else []

    async def admin_overview(self, days: int = 14) -> dict[str, Any]:
        """Aggregate numbers for the operator dashboard (admin_overview SQL function)."""
        async with self._client() as client:
            resp = await client.post(f"{self.base}/rpc/admin_overview", headers=self._headers(), json={"p_days": days})
        self._check(resp, "admin_overview")
        data = resp.json()
        return data if isinstance(data, dict) else {}

    async def usage_summary(self, user_id: str, feature: str) -> UsageSummary:
        async with self._client() as client:
            resp = await client.post(
                f"{self.base}/rpc/ai_usage_summary",
                headers=self._headers(),
                json={"p_user_id": user_id, "p_feature": feature},
            )
        self._check(resp, "ai_usage_summary")
        data = resp.json()
        return UsageSummary(
            month_spend_usd=float(data.get("month_spend_usd") or 0),
            product_today_spend_usd=float(data.get("product_today_spend_usd") or 0),
            user_used_today=int(data.get("user_used_today") or 0),
        )
