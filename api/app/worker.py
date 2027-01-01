"""Background job worker: python -m app.worker

Claims queued garment_analyze and inspiration_recreate jobs from public.jobs (see the
claim_jobs migration), runs them and saves the outcome. Several workers can run at once:
claim_jobs hands each job to exactly one of them, and a job whose worker died is retried
after its lease runs out.

User data is touched only under the job owner's row-level security: for each job the worker
signs a 5-minute token for that user with SUPABASE_JWT_SECRET and makes every wardrobe,
storage and match call with it, exactly as if the user had called the API themselves. The
secret key is used only for the jobs and ai_usage tables.

Environment: SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL), SUPABASE_SECRET_KEY,
SUPABASE_JWT_SECRET and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY. Optional: WORKER_POLL_SECONDS
(default 1), WORKER_BATCH (default 1), WORKER_LEASE_SECONDS (default 120) and PORT, which
starts a tiny health endpoint for platforms such as Cloud Run that expect one.
"""

from __future__ import annotations

import asyncio
import logging
import os
import signal
import socket
import time
from collections.abc import Awaitable, Callable
from typing import Any
from uuid import uuid4

import httpx
import jwt

from app.job_store import SupabaseJobStore
from app.jobs import JobRunner
from app.ledger import QuotaGuard, UsageLedger
from app.notify import EmailConfig, Mailer
from app.pipelines.garments import run_garment_analyze_job
from app.pipelines.inspirations import run_inspiration_recreate_job
from app.providers.registry import ProviderBundle, get_providers
from app.store import InMemoryStore, JobRecord
from app.supabase_repo import SupabaseUserBridge

log = logging.getLogger("fashion_twin.worker")

USER_TOKEN_TTL_SECONDS = 300


def mint_user_token(user_id: str, jwt_secret: str, supabase_url: str) -> str:
    """A short-lived token for one user, so the worker gets that user's RLS and nothing more."""
    now = int(time.time())
    claims = {
        "sub": user_id,
        "role": "authenticated",
        "aud": "authenticated",
        "iss": f"{supabase_url.rstrip('/')}/auth/v1",
        "iat": now,
        "exp": now + USER_TOKEN_TTL_SECONDS,
    }
    return jwt.encode(claims, jwt_secret, algorithm="HS256")


# batches at least this big get a "your closet is ready" email
CLOSET_READY_MIN_PHOTOS = 3


class Worker:
    def __init__(
        self,
        jobs: SupabaseJobStore,
        bridge: SupabaseUserBridge,
        jwt_secret: str,
        providers: ProviderBundle | None = None,
        worker_id: str | None = None,
        poll_seconds: float = 1.0,
        batch: int = 1,
        backoff_seconds: float = 1.0,
    ) -> None:
        self.jobs = jobs
        self.bridge = bridge
        self.jwt_secret = jwt_secret
        self.providers = providers or get_providers()
        self.worker_id = worker_id or f"{socket.gethostname()}-{uuid4().hex[:6]}"
        self.poll_seconds = poll_seconds
        self.batch = batch
        self.backoff_seconds = backoff_seconds
        self.email_transport: httpx.AsyncBaseTransport | None = None  # tests swap in a fake Resend

    async def run_once(self) -> int:
        """Claims and runs one batch. Returns how many jobs it ran."""
        claimed = await self.jobs.claim_jobs(self.worker_id, self.batch)
        for job in claimed:
            await self.process(job)
        return len(claimed)

    async def notify_closet_ready(self, job: JobRecord) -> bool:
        """A big batch takes a while, so tell people when it's done (they can turn this off)."""
        if job.status != "succeeded" or job.job_type != "garment_analyze":
            return False
        count = len(job.payload.get("image_ids") or [])
        if count < CLOSET_READY_MIN_PHOTOS:
            return False
        return await Mailer(EmailConfig.from_env(), self.jobs, self.email_transport).send(
            job.user_id, "closet_ready", job.id, {"count": count}
        )

    async def process(self, job: JobRecord) -> JobRecord:
        token = mint_user_token(job.user_id, self.jwt_secret, self.bridge.supabase_url)
        # Per-job scratch state: pipelines keep intermediate results here, the real data is in Supabase
        scratch = InMemoryStore()
        ledger = UsageLedger(scratch, sink=self.jobs)
        runner = JobRunner(
            scratch,
            QuotaGuard(scratch),
            ledger,
            backoff_seconds=self.backoff_seconds,
            remote=self.jobs,
        )

        work: Callable[[JobRecord], Awaitable[dict[str, Any]]]
        if job.job_type == "garment_analyze":
            def work(j: JobRecord) -> Awaitable[dict[str, Any]]:
                return run_garment_analyze_job(
                    j, scratch, self.providers, ledger, supabase_bridge=self.bridge, bearer_token=token
                )
        elif job.job_type == "inspiration_recreate":
            def work(j: JobRecord) -> Awaitable[dict[str, Any]]:
                return run_inspiration_recreate_job(
                    j, scratch, self.providers, ledger, supabase_bridge=self.bridge, bearer_token=token
                )
        else:
            job.status = "failed"
            job.error_code = "UNSUPPORTED_JOB_TYPE"
            job.error_message = "This job type is not run by the worker."
            await self.jobs.save_job(job)
            return job

        started = time.monotonic()
        try:
            await runner.run_job(job, feature=job.job_type, work_fn=work)
        except LookupError:
            # The pipeline could not find the uploaded image (deleted, or the upload never finished)
            job.status = "failed"
            job.error_code = "IMAGE_NOT_FOUND"
            job.error_message = "The uploaded photo could not be found. Please upload it again."
        except Exception:
            # Unexpected failure: keep the row free of personal data, details go to the log
            log.exception("job %s (%s) crashed", job.id, job.job_type)
            job.status = "failed"
            job.error_code = "WORKER_ERROR"
            job.error_message = "Something went wrong while processing. Please retry."

        if job.status == "succeeded" and job.job_type == "inspiration_recreate":
            rec = scratch.inspirations.get(str(job.payload.get("inspiration_id", "")))
            if rec is not None:
                # The API's result endpoint reads these back from the job row
                job.result = {
                    **(job.result or {}),
                    "detected_garments": [d.model_dump(mode="json") for d in rec.detected_garments],
                    "options": [o.model_dump(mode="json") for o in rec.options],
                }

        try:
            await ledger.flush()
        except Exception:
            log.exception("job %s: could not record AI usage", job.id)
        await self.jobs.save_job(job)
        await self.notify_closet_ready(job)
        log.info(
            "job %s %s -> %s in %.2fs", job.id, job.job_type, job.status, time.monotonic() - started
        )
        return job

    async def run_forever(self, stop: asyncio.Event) -> None:
        log.info("worker %s polling every %.1fs", self.worker_id, self.poll_seconds)
        failures = 0
        while not stop.is_set():
            wait = self.poll_seconds
            try:
                ran = await self.run_once()
                if failures:
                    log.info("polling recovered after %d failed attempt(s)", failures)
                failures = 0
            except Exception as exc:
                failures += 1
                ran = 0
                # Back off while Supabase is unreachable instead of logging a trace every second
                wait = min(30.0, self.poll_seconds * 2**failures)
                if failures == 1:
                    log.exception("poll failed; retrying in %.0fs", wait)
                else:
                    log.warning("poll failed again (%s); retrying in %.0fs", type(exc).__name__, wait)
            if ran == 0:
                try:
                    await asyncio.wait_for(stop.wait(), timeout=wait)
                except TimeoutError:
                    pass
        log.info("worker %s stopped", self.worker_id)


async def _health_server(port: int) -> asyncio.base_events.Server:
    async def handle(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        try:
            await reader.read(1024)
            writer.write(b"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 2\r\n\r\nok")
            await writer.drain()
        finally:
            writer.close()

    return await asyncio.start_server(handle, "0.0.0.0", port)


def build_worker_from_env() -> Worker:
    jobs = SupabaseJobStore.from_env()
    jwt_secret = (os.getenv("SUPABASE_JWT_SECRET") or "").strip()
    bridge = SupabaseUserBridge()
    missing = [
        name
        for name, ok in (
            ("SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL", bool(bridge.supabase_url)),
            ("SUPABASE_SECRET_KEY", jobs is not None),
            ("SUPABASE_JWT_SECRET", bool(jwt_secret)),
            ("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", bool(bridge.publishable_key)),
        )
        if not ok
    ]
    if missing or jobs is None:
        raise SystemExit("Worker needs: " + ", ".join(missing))
    jobs.lease_seconds = int(os.getenv("WORKER_LEASE_SECONDS", "120"))
    return Worker(
        jobs,
        bridge,
        jwt_secret,
        poll_seconds=float(os.getenv("WORKER_POLL_SECONDS", "1")),
        batch=int(os.getenv("WORKER_BATCH", "1")),
    )


async def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    from app.observability import configure_logging, init_sentry

    configure_logging()
    init_sentry()
    worker = build_worker_from_env()
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM, signal.SIGINT):
        try:
            loop.add_signal_handler(sig, stop.set)
        except NotImplementedError:  # Windows
            pass
    server = None
    if os.getenv("PORT"):
        server = await _health_server(int(os.environ["PORT"]))
    try:
        await worker.run_forever(stop)
    finally:
        if server is not None:
            server.close()


if __name__ == "__main__":
    asyncio.run(main())
