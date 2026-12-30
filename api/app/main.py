"""Fashion Twin FastAPI application (Decisions section 5.6, WO-B.1)."""

from __future__ import annotations

import base64
import binascii
from dataclasses import dataclass
import os
from typing import Any
from uuid import uuid4

import jwt
from fastapi import Depends, FastAPI, Header, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware

from app.engines.compatibility import InvalidSlotCombinationError, score_outfit
from app.admin import is_admin, memory_overview
from app.engines.stylist import infer_occasion, infer_raining, suggest_outfits
from app.job_store import SupabaseJobStore
from app.jobs import JobRunner
from app.ledger import QuotaExceededError, QuotaGuard, SpendCircuitBreakerOpenError, UsageLedger
from app.pipelines.deletion import InMemoryStorageClient, StorageClient, SupabaseStorageClient, run_delete_data_job
from app.pipelines.garments import run_garment_analyze_job
from app.pipelines.inspirations import run_inspiration_recreate_job
from app.providers.interfaces import ProviderError
from app.providers.registry import ProviderBundle, get_providers
from app.schemas import (
    DeleteDataRequest,
    GarmentAnalyzeRequest,
    HealthResponse,
    InspirationCreateRequest,
    InspirationResultResponse,
    JobAcceptedResponse,
    JobStatusResponse,
    OutfitScoreContext,
    OutfitScoreRequest,
    OutfitScoreResponse,
    StylistSuggestRequest,
    StylistSuggestResponse,
    TryOnRequest,
    TryOnResponse,
)
from app.store import InMemoryStore, InspirationRecord
from app.supabase_repo import SupabaseUserBridge
from app.observability import install as install_observability
from app.taxonomy import load_taxonomy


@dataclass(frozen=True)
class AuthContext:
    user_id: str
    bearer_token: str | None = None
    is_supabase_user: bool = False


def create_app(
    store: InMemoryStore | None = None,
    providers: ProviderBundle | None = None,
    storage_client: StorageClient | None = None,
    supabase_bridge: SupabaseUserBridge | None = None,
    job_queue: SupabaseJobStore | None = None,
) -> FastAPI:
    app = FastAPI(
        title="Fashion Twin API",
        version="0.1.0",
        description="AI & deterministic fashion engines for Fashion Twin (Fashion-kar).",
    )

    install_observability(app)

    extra_origins = [o.strip() for o in os.getenv("CORS_ALLOW_ORIGINS", "").split(",") if o.strip()]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            "http://localhost:3101",
            "http://127.0.0.1:3101",
            *extra_origins,
        ],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["x-request-id"],
    )

    app_store = store or InMemoryStore()
    app_providers = providers or get_providers()
    app_storage = storage_client or InMemoryStorageClient()
    app_sb_bridge = supabase_bridge or SupabaseUserBridge()
    quota_guard = QuotaGuard(app_store)
    ledger = UsageLedger(app_store)
    runner = JobRunner(app_store, quota_guard, ledger)
    # Signed-in users' jobs go to public.jobs and run on the worker (python -m app.worker);
    # demo users and local dev without Supabase keep running jobs in this process
    queue = job_queue if job_queue is not None else SupabaseJobStore.from_env()

    app.state.store = app_store
    app.state.providers = app_providers
    app.state.storage_client = app_storage
    app.state.supabase_bridge = app_sb_bridge
    app.state.quota_guard = quota_guard
    app.state.ledger = ledger
    app.state.runner = runner
    app.state.job_queue = queue

    def queue_for(auth: AuthContext) -> SupabaseJobStore | None:
        return queue if (queue is not None and auth.is_supabase_user) else None

    async def check_quota_or_raise(
        user_id: str, feature: str, remote: SupabaseJobStore | None
    ) -> None:
        try:
            await quota_guard.check(user_id, feature, remote=remote)
        except SpendCircuitBreakerOpenError as exc:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
        except QuotaExceededError as exc:
            raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=str(exc)) from exc

    async def get_auth_context(
        authorization: str | None = Header(default=None),
        x_demo_user_id: str | None = Header(default=None),
    ) -> AuthContext:
        jwt_secret = os.getenv("SUPABASE_JWT_SECRET")
        if authorization and authorization.lower().startswith("bearer "):
            token = authorization.split(" ", 1)[1].strip()
            if jwt_secret:
                try:
                    claims = jwt.decode(
                        token,
                        jwt_secret,
                        algorithms=["HS256"],
                        audience="authenticated",
                    )
                    sub = claims.get("sub")
                    if not sub:
                        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing sub claim")
                    return AuthContext(
                        user_id=str(sub),
                        bearer_token=token,
                        is_supabase_user=app_sb_bridge.is_configured,
                    )
                except jwt.PyJWTError as exc:
                    raise HTTPException(
                        status_code=status.HTTP_401_UNAUTHORIZED,
                        detail="Invalid Supabase JWT",
                    ) from exc

            if app_sb_bridge.is_configured:
                try:
                    uid = await app_sb_bridge.verify_user_token(token)
                    return AuthContext(user_id=uid, bearer_token=token, is_supabase_user=True)
                except PermissionError as exc:
                    raise HTTPException(
                        status_code=status.HTTP_401_UNAUTHORIZED,
                        detail="Invalid or expired Supabase session",
                    ) from exc

            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Supabase token verification is not configured on the API",
            )

        # Allow explicit demo header only in non-production stub mode when JWT secret is unset
        if not jwt_secret:
            uid = x_demo_user_id or "demo-user"
            app_store.seed_demo_user(uid)
            return AuthContext(user_id=uid, bearer_token=None, is_supabase_user=False)

        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")

    @app.get("/v1/health", response_model=HealthResponse, tags=["system"])
    async def health() -> HealthResponse:
        tax = load_taxonomy()
        return HealthResponse(
            status="ok",
            provider_mode=os.getenv("FASHION_TWIN_PROVIDER_MODE", "fake"),
            taxonomy_version=str(tax.get("version", "unknown")),
        )

    @app.post("/v1/garments/analyze", response_model=JobAcceptedResponse, tags=["wardrobe"])
    async def analyze_garments(
        body: GarmentAnalyzeRequest,
        auth: AuthContext = Depends(get_auth_context),
    ) -> JobAcceptedResponse:
        user_id = auth.user_id
        idem = body.idempotency_key or f"garment:{','.join(body.image_ids)}"
        remote = queue_for(auth)
        if remote is not None:
            await check_quota_or_raise(user_id, "garment_analyze", remote)
            job, _ = await remote.create_or_get_job(
                user_id, "garment_analyze", idem, {"image_ids": body.image_ids}
            )
            return JobAcceptedResponse(job_id=job.id, status=job.status, idempotency_key=job.idempotency_key)
        job, created = app_store.create_or_get_job(
            user_id=user_id,
            job_type="garment_analyze",
            idempotency_key=idem,
            payload={"image_ids": body.image_ids},
        )
        if created:
            sb_bridge_arg = app_sb_bridge if auth.is_supabase_user else None
            await runner.run_job(
                job,
                feature="garment_analyze",
                work_fn=lambda j: run_garment_analyze_job(
                    j,
                    app_store,
                    app_providers,
                    ledger,
                    supabase_bridge=sb_bridge_arg,
                    bearer_token=auth.bearer_token,
                ),
            )
            if job.error_code == "SPEND_CIRCUIT_BREAKER_OPEN":
                raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=job.error_message)
            if job.error_code == "QUOTA_EXCEEDED":
                raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=job.error_message)
        return JobAcceptedResponse(job_id=job.id, status=job.status, idempotency_key=job.idempotency_key)

    @app.post("/v1/inspirations", response_model=JobAcceptedResponse, tags=["recreate"])
    async def create_inspiration(
        body: InspirationCreateRequest,
        auth: AuthContext = Depends(get_auth_context),
    ) -> JobAcceptedResponse:
        user_id = auth.user_id
        idem = body.idempotency_key or f"insp:{body.image_id}"
        inspiration_id = str(uuid4())
        remote = queue_for(auth)
        if remote is not None:
            await check_quota_or_raise(user_id, "inspiration_recreate", remote)
            job, _ = await remote.create_or_get_job(
                user_id,
                "inspiration_recreate",
                idem,
                {"inspiration_id": inspiration_id, "image_id": body.image_id, "source_hint": body.source_hint},
            )
            return JobAcceptedResponse(job_id=job.id, status=job.status, idempotency_key=job.idempotency_key)
        job, created = app_store.create_or_get_job(
            user_id=user_id,
            job_type="inspiration_recreate",
            idempotency_key=idem,
            payload={
                "inspiration_id": inspiration_id,
                "image_id": body.image_id,
                "source_hint": body.source_hint,
            },
        )
        if created:
            app_store.inspirations[inspiration_id] = InspirationRecord(
                id=inspiration_id,
                user_id=user_id,
                image_id=body.image_id,
                source_hint=body.source_hint,
            )
            sb_bridge_arg = app_sb_bridge if auth.is_supabase_user else None
            await runner.run_job(
                job,
                feature="inspiration_recreate",
                work_fn=lambda j: run_inspiration_recreate_job(
                    j,
                    app_store,
                    app_providers,
                    ledger,
                    supabase_bridge=sb_bridge_arg,
                    bearer_token=auth.bearer_token,
                ),
            )
            if job.error_code == "SPEND_CIRCUIT_BREAKER_OPEN":
                raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=job.error_message)
            if job.error_code == "QUOTA_EXCEEDED":
                raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=job.error_message)
        return JobAcceptedResponse(job_id=job.id, status=job.status, idempotency_key=job.idempotency_key)

    @app.get(
        "/v1/inspirations/{inspiration_id}/result",
        response_model=InspirationResultResponse,
        tags=["recreate"],
    )
    async def get_inspiration_result(
        inspiration_id: str,
        auth: AuthContext = Depends(get_auth_context),
    ) -> InspirationResultResponse:
        remote = queue_for(auth)
        if remote is not None:
            rjob = await remote.find_inspiration_job(auth.user_id, inspiration_id)
            if rjob is None:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Inspiration not found")
            res = rjob.result or {}
            state = {"succeeded": "ready", "failed": "failed", "cancelled": "failed"}.get(rjob.status, "pending")
            return InspirationResultResponse(
                inspiration_id=inspiration_id,
                status=state,  # type: ignore[arg-type]
                detected_garments=res.get("detected_garments", []) if state == "ready" else [],
                options=res.get("options", []) if state == "ready" else [],
            )
        rec = app_store.inspirations.get(inspiration_id)
        if not rec or rec.user_id != auth.user_id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Inspiration not found")
        return InspirationResultResponse(
            inspiration_id=rec.id,
            status=rec.status,  # type: ignore[arg-type]
            detected_garments=rec.detected_garments,
            options=rec.options,
        )

    @app.post("/v1/outfits/score", response_model=OutfitScoreResponse, tags=["outfits"])
    async def score_outfit_endpoint(
        body: OutfitScoreRequest,
        auth: AuthContext = Depends(get_auth_context),
    ) -> OutfitScoreResponse:
        if auth.is_supabase_user and auth.bearer_token:
            items = await app_sb_bridge.list_wardrobe(
                auth.user_id, auth.bearer_token, item_ids=body.item_ids
            )
        else:
            items = app_store.get_wardrobe_items(auth.user_id, body.item_ids)
        if not items:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No matching wardrobe items found")
        try:
            result = score_outfit(items, body.context)
        except InvalidSlotCombinationError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=str(exc),
            ) from exc
        if body.include_explanation:
            summary = [f"{i.attributes.primary_color.name} {i.attributes.category}" for i in items]
            exp = await app_providers.explainer.explain_outfit(summary, result)
            result.explanation = exp.value
        return result

    @app.post("/v1/stylist/suggest", response_model=StylistSuggestResponse, tags=["stylist"])
    async def stylist_suggest(
        body: StylistSuggestRequest,
        auth: AuthContext = Depends(get_auth_context),
    ) -> StylistSuggestResponse:
        user_id = auth.user_id
        remote = queue_for(auth)
        await check_quota_or_raise(user_id, "stylist_suggest", remote)

        if auth.is_supabase_user and auth.bearer_token:
            wardrobe = await app_sb_bridge.list_wardrobe(user_id, auth.bearer_token)
        else:
            wardrobe = app_store.list_wardrobe(user_id)
        ctx = OutfitScoreContext(
            # An explicit occasion wins; otherwise read it from the prompt ("...for a mehndi?")
            occasion=body.occasion or infer_occasion(body.prompt) or "casual",
            temperature_c=body.temperature_c,
            raining=body.raining or infer_raining(body.prompt),
        )
        reply, cards, usages = await suggest_outfits(wardrobe, body.prompt, app_providers.explainer, ctx)
        req_ledger = UsageLedger(app_store, sink=remote) if remote is not None else ledger
        for u in usages:
            req_ledger.record(user_id, "stylist_suggest", u, succeeded=True)
        await req_ledger.flush()
        return StylistSuggestResponse(reply=reply, outfits=cards)

    @app.get("/v1/jobs/{job_id}", response_model=JobStatusResponse, tags=["jobs"])
    async def get_job_status(
        job_id: str,
        auth: AuthContext = Depends(get_auth_context),
    ) -> JobStatusResponse:
        remote = queue_for(auth)
        job = await remote.get_job(auth.user_id, job_id) if remote is not None else app_store.get_job(auth.user_id, job_id)
        if not job:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found")
        return JobStatusResponse(
            id=job.id,
            job_type=job.job_type,  # type: ignore[arg-type]
            status=job.status,
            progress=job.progress,
            result=job.result,
            error_code=job.error_code,
            error_message=job.error_message,
            retry_count=job.retry_count,
            created_at=job.created_at,
            updated_at=job.updated_at,
        )

    @app.post("/v1/tryon", response_model=TryOnResponse, tags=["tryon"])
    async def try_on(
        body: TryOnRequest,
        auth: AuthContext = Depends(get_auth_context),
    ) -> TryOnResponse:
        """Render the user wearing 1-3 garments. The photo is used for this render only: it is
        never written to storage, the database or logs."""
        if not body.consent:
            raise HTTPException(status_code=422, detail="Please agree to send your photo for the try-on.")

        def b64(data: str) -> bytes:
            try:
                raw = base64.b64decode(data.split(",", 1)[-1], validate=True)
            except (ValueError, binascii.Error) as exc:
                raise HTTPException(status_code=422, detail="An image could not be read.") from exc
            if not raw:
                raise HTTPException(status_code=422, detail="An image is empty.")
            return raw

        person = b64(body.person_image_b64)
        images = [b64(g.image_b64) for g in body.garments if g.image_b64]
        notes = [g.description.strip() for g in body.garments if not g.image_b64 and g.description]

        user_id = auth.user_id
        remote = queue_for(auth)
        await check_quota_or_raise(user_id, "tryon", remote)
        req_ledger = UsageLedger(app_store, sink=remote) if remote is not None else ledger
        try:
            res = await app_providers.tryon.generate_tryon(person, images, notes)
        except ProviderError as exc:
            code = 503 if exc.code == "MISSING_API_KEY" else 422 if not exc.retryable else 502
            raise HTTPException(status_code=code, detail=str(exc)) from exc
        req_ledger.record(user_id, "tryon", res.usage, succeeded=True)
        await req_ledger.flush()
        return TryOnResponse(
            image_b64=base64.b64encode(res.value["image_bytes"]).decode(),
            mime_type=res.value.get("mime_type", "image/png"),
            model=res.usage.model,
            demo=res.usage.provider == "fake",
        )

    @app.get("/v1/admin/overview", tags=["admin"])
    async def admin_overview(
        days: int = Query(default=14, ge=1, le=90),
        auth: AuthContext = Depends(get_auth_context),
    ) -> dict[str, Any]:
        if not is_admin(auth.user_id):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This account isn't an admin.")
        remote = queue_for(auth)
        if remote is not None:
            try:
                body = await remote.admin_overview(days)
            except RuntimeError as exc:
                raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="Couldn't load the numbers.") from exc
        else:
            body = memory_overview(app_store, days)
        # the D-013 spend caps the circuit breaker enforces, so the page can show headroom
        body["caps"] = {
            "daily_usd": quota_guard.daily_spend_limit_usd(),
            "monthly_usd": quota_guard.monthly_spend_cap_usd(),
        }
        return body

    @app.post("/v1/me/delete-data", response_model=JobAcceptedResponse, tags=["privacy"])
    async def delete_my_data(
        body: DeleteDataRequest,
        auth: AuthContext = Depends(get_auth_context),
    ) -> JobAcceptedResponse:
        user_id = auth.user_id
        idem = f"delete:{body.scope}:{uuid4().hex}"
        delete_payload = {
            "scope": body.scope,
            "targeted_item_count": len(body.item_ids or []),
        }
        # Deletion runs right away in this request; with Supabase the job row is still kept in
        # public.jobs so its outcome survives restarts (the purge RPC preserves this row)
        remote = queue_for(auth)
        if remote is not None:
            job, _ = await remote.create_or_get_job(user_id, "delete_data", idem, delete_payload)
        else:
            job, _ = app_store.create_or_get_job(
                user_id=user_id,
                job_type="delete_data",
                idempotency_key=idem,
                payload=delete_payload,
            )
        active_storage: StorageClient = app_storage
        sb_url = os.getenv("NEXT_PUBLIC_SUPABASE_URL", "").strip()
        sb_pub = os.getenv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "").strip()
        sb_secret = os.getenv("SUPABASE_SECRET_KEY", "").strip()
        user_token: str | None = auth.bearer_token
        if user_token and storage_client is None and sb_url and (sb_secret or sb_pub):
            active_storage = SupabaseStorageClient(
                supabase_url=sb_url,
                api_key=sb_secret or sb_pub,
                bearer_token=sb_secret or user_token,
            )

        await run_delete_data_job(
            job,
            app_store,
            active_storage,
            item_ids=body.item_ids,
            supabase_url=sb_url or None,
            supabase_secret_key=sb_secret or None,
            user_bearer_token=user_token,
            supabase_publishable_key=sb_pub or None,
        )
        if remote is not None:
            await remote.save_job(job)
        return JobAcceptedResponse(job_id=job.id, status=job.status, idempotency_key=job.idempotency_key)

    return app


app = create_app()
