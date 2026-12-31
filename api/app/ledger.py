"""Cost ledger (ai_usage) and server-side daily quota + spend circuit breaker (Decisions D-009, D-013)."""

from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import TYPE_CHECKING
from uuid import uuid4

import httpx

from app.providers.interfaces import ProviderUsage
from app.store import InMemoryStore, UsageRecord
from app.taxonomy import load_quotas_config

if TYPE_CHECKING:
    from app.job_store import SupabaseJobStore


class QuotaExceededError(RuntimeError):
    """Raised before provider invocation when a user hits their daily cap (A-11)."""

    def __init__(self, feature: str, used: int, limit: int) -> None:
        super().__init__(f"Daily quota exceeded for {feature}: {used}/{limit}")
        self.feature = feature
        self.used = used
        self.limit = limit


class SpendCircuitBreakerOpenError(RuntimeError):
    """Raised when global daily spend exceeds (monthly_cap / 30) * 1.5 (D-013)."""

    def __init__(self, spent_usd: float, daily_limit_usd: float) -> None:
        super().__init__(
            f"AI features are temporarily paused (daily spend ${spent_usd:.4f} >= limit ${daily_limit_usd:.4f}). Please try again later."
        )
        self.spent_usd = spent_usd
        self.daily_limit_usd = daily_limit_usd


class QuotaGuard:
    def __init__(self, store: InMemoryStore) -> None:
        self.store = store

    def get_limit(self, feature: str, pro: bool = False) -> int:
        cfg = load_quotas_config()
        limits: dict[str, int] = cfg["daily_limits"]
        if pro:
            limits = {**limits, **cfg.get("pro_daily_limits", {})}
        return int(limits.get(feature, 20))

    def monthly_spend_cap_usd(self) -> float:
        cfg = load_quotas_config()
        raw = os.getenv("FASHION_TWIN_MONTHLY_SPEND_CAP_USD")
        if raw is not None and raw.strip() != "":
            return float(raw)
        return float(cfg.get("default_monthly_spend_cap_usd", 10.0))

    def daily_spend_limit_usd(self) -> float:
        cfg = load_quotas_config()
        mult = float(cfg.get("daily_circuit_breaker_multiplier", 1.5))
        return (self.monthly_spend_cap_usd() / 30.0) * mult

    def product_spend_today_usd(self) -> float:
        """Daily product spend excluding feature='spike' (D-015)."""
        today = datetime.now(timezone.utc).date()
        return sum(
            r.estimated_cost_usd
            for r in self.store.usage
            if r.created_at.date() == today and r.feature != "spike"
        )

    def global_spend_this_month_usd(self) -> float:
        """Total monthly spend across all features including feature='spike' (D-015)."""
        now = datetime.now(timezone.utc)
        return sum(
            r.estimated_cost_usd
            for r in self.store.usage
            if r.created_at.year == now.year and r.created_at.month == now.month
        )

    def used_today(self, user_id: str, feature: str) -> int:
        today = datetime.now(timezone.utc).date()
        succeeded_job_ids: set[str] = set()
        direct_calls = 0
        for r in self.store.usage:
            if r.user_id != user_id or r.feature != feature or not r.succeeded:
                continue
            if r.created_at.date() != today:
                continue
            if r.job_id is None:
                direct_calls += 1
            else:
                job = self.store.jobs.get(r.job_id)
                if job is None or job.status == "succeeded":
                    succeeded_job_ids.add(r.job_id)
        return direct_calls + len(succeeded_job_ids)

    def assert_within_quota(self, user_id: str, feature: str, pro: bool = False) -> None:
        """In-memory check (local dev, CI, demo users)."""
        self._evaluate(
            feature,
            monthly_spent=self.global_spend_this_month_usd(),
            product_spent_today=self.product_spend_today_usd(),
            used_today=lambda: self.used_today(user_id, feature),
            pro=pro,
        )

    async def check(
        self, user_id: str, feature: str, remote: SupabaseJobStore | None = None
    ) -> None:
        """Same rules as assert_within_quota; with a Supabase store the totals come from
        public.ai_usage, so they hold across every API and worker instance."""
        if remote is None:
            from app.billing import MemoryBilling

            pro = feature != "spike" and await MemoryBilling(self.store).is_pro(user_id)
            self.assert_within_quota(user_id, feature, pro=pro)
            return
        try:
            pro = feature != "spike" and await remote.is_pro(user_id)
        except (RuntimeError, httpx.HTTPError):
            # a billing lookup problem must not block AI features: fall back to Free limits
            pro = False
        summary = await remote.usage_summary(user_id, feature)
        self._evaluate(
            feature,
            monthly_spent=summary.month_spend_usd,
            product_spent_today=summary.product_today_spend_usd,
            used_today=lambda: summary.user_used_today,
            pro=pro,
        )

    def _evaluate(
        self,
        feature: str,
        monthly_spent: float,
        product_spent_today: float,
        used_today,
        pro: bool = False,
    ) -> None:
        monthly_cap = self.monthly_spend_cap_usd()
        if monthly_cap <= 0 or monthly_spent >= monthly_cap:
            raise SpendCircuitBreakerOpenError(spent_usd=monthly_spent, daily_limit_usd=monthly_cap)

        daily_breaker = self.daily_spend_limit_usd()
        if feature != "spike" and product_spent_today > daily_breaker:
            raise SpendCircuitBreakerOpenError(spent_usd=product_spent_today, daily_limit_usd=daily_breaker)

        if feature == "spike":
            return

        limit = self.get_limit(feature, pro=pro)
        used = used_today()
        if used >= limit:
            raise QuotaExceededError(feature=feature, used=used, limit=limit)


class UsageLedger:
    """Records provider usage in memory; with a Supabase sink it also queues each record for
    public.ai_usage, written by flush() (the pipelines call record() synchronously)."""

    def __init__(self, store: InMemoryStore, sink: SupabaseJobStore | None = None) -> None:
        self.store = store
        self.sink = sink
        self.pending: list[UsageRecord] = []

    def record(
        self,
        user_id: str,
        feature: str,
        usage: ProviderUsage,
        job_id: str | None = None,
        succeeded: bool = True,
    ) -> UsageRecord:
        rec = UsageRecord(
            id=str(uuid4()),
            user_id=user_id,
            job_id=job_id,
            feature=feature,
            provider=usage.provider,
            model=usage.model,
            unit_type=usage.unit_type,
            units=usage.units,
            estimated_cost_usd=usage.estimated_cost_usd,
            succeeded=succeeded,
            created_at=datetime.now(timezone.utc),
        )
        self.store.usage.append(rec)
        if self.sink is not None:
            self.pending.append(rec)
        return rec

    async def flush(self) -> None:
        if self.sink is None or not self.pending:
            return
        batch, self.pending = self.pending, []
        try:
            await self.sink.insert_usage(batch)
        except Exception:
            self.pending = batch + self.pending
            raise
