"""Job lifecycle runner (Decisions 5.5, WO-B.2, WO-B.10, A-10)."""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from datetime import datetime, timezone
from typing import TYPE_CHECKING, Any

from app.ledger import QuotaExceededError, QuotaGuard, SpendCircuitBreakerOpenError, UsageLedger
from app.providers.interfaces import MalformedProviderOutputError, ProviderError, ProviderUsage
from app.store import InMemoryStore, JobRecord

if TYPE_CHECKING:
    from app.job_store import SupabaseJobStore


class JobRunner:
    """Executes async jobs with idempotency, progress, and bounded retry rules."""

    def __init__(
        self,
        store: InMemoryStore,
        quota_guard: QuotaGuard,
        ledger: UsageLedger,
        backoff_seconds: float = 0.01,
        remote: SupabaseJobStore | None = None,
    ) -> None:
        self.remote = remote
        self.store = store
        self.quota_guard = quota_guard
        self.ledger = ledger
        self.backoff_seconds = backoff_seconds

    async def run_job(
        self,
        job: JobRecord,
        feature: str,
        work_fn: Callable[[JobRecord], Awaitable[dict[str, Any]]],
    ) -> JobRecord:
        if job.status == "succeeded":
            return job

        try:
            await self.quota_guard.check(job.user_id, feature, remote=self.remote)
        except SpendCircuitBreakerOpenError as exc:
            job.status = "failed"
            job.error_code = "SPEND_CIRCUIT_BREAKER_OPEN"
            job.error_message = str(exc)
            job.updated_at = datetime.now(timezone.utc)
            return job
        except QuotaExceededError as exc:
            job.status = "failed"
            job.error_code = "QUOTA_EXCEEDED"
            job.error_message = str(exc)
            job.updated_at = datetime.now(timezone.utc)
            return job

        job.status = "running"
        job.progress = 10
        job.updated_at = datetime.now(timezone.utc)

        malformed_attempts = 0
        max_retries = 3

        while True:
            try:
                result = await work_fn(job)
                job.status = "succeeded"
                job.progress = 100
                job.result = result
                job.error_code = None
                job.error_message = None
                job.updated_at = datetime.now(timezone.utc)
                return job

            except MalformedProviderOutputError as exc:
                # WO-B.10: invalid model JSON is retried once, then failed
                malformed_attempts += 1
                self.ledger.record(
                    user_id=job.user_id,
                    feature=feature,
                    usage=ProviderUsage("system", "validation", "attempt", 1.0, 0.0),
                    job_id=job.id,
                    succeeded=False,
                )
                if malformed_attempts <= 1:
                    job.retry_count += 1
                    await asyncio.sleep(self.backoff_seconds)
                    continue
                job.status = "failed"
                job.error_code = exc.code
                job.error_message = str(exc)
                job.updated_at = datetime.now(timezone.utc)
                return job

            except ProviderError as exc:
                self.ledger.record(
                    user_id=job.user_id,
                    feature=feature,
                    usage=ProviderUsage("system", "provider_error", "attempt", 1.0, 0.0),
                    job_id=job.id,
                    succeeded=False,
                )
                if exc.retryable and job.retry_count < max_retries:
                    job.retry_count += 1
                    await asyncio.sleep(self.backoff_seconds * job.retry_count)
                    continue
                job.status = "failed"
                job.error_code = exc.code
                job.error_message = str(exc)
                job.updated_at = datetime.now(timezone.utc)
                return job
