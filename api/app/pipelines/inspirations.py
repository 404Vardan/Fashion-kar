"""Inspiration-to-Wardrobe Recreate pipeline (Decisions 6, WO-B.6, A-05, A-06, A-07)."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from app.engines.descriptor import garment_descriptor
from app.engines.matching import match_detected_garments
from app.ledger import UsageLedger
from app.providers.registry import ProviderBundle
from app.schemas import DetectedGarment
from app.store import InMemoryStore, InspirationRecord, JobRecord

if TYPE_CHECKING:
    from app.supabase_repo import SupabaseUserBridge


async def run_inspiration_recreate_job(
    job: JobRecord,
    store: InMemoryStore,
    providers: ProviderBundle,
    ledger: UsageLedger,
    supabase_bridge: SupabaseUserBridge | None = None,
    bearer_token: str | None = None,
) -> dict[str, Any]:
    inspiration_id: str = job.payload["inspiration_id"]
    image_id: str = job.payload["image_id"]
    source_hint: str = job.payload.get("source_hint", "other")
    raw_bytes: bytes | None = None
    if supabase_bridge is not None and bearer_token:
        raw_bytes = await supabase_bridge.get_inspiration_bytes(image_id, bearer_token)
    if raw_bytes is None:
        raw_bytes = store.get_image_bytes(job.user_id, image_id)

    det_res = await providers.detector.detect(raw_bytes, hint=source_hint)
    ledger.record(job.user_id, "inspiration_recreate", det_res.usage, job_id=job.id, succeeded=True)
    job.progress = 40

    enriched: list[DetectedGarment] = []
    for idx, det in enumerate(det_res.value):
        attrs = det.attributes
        if attrs is None:
            attr_res = await providers.extractor.extract(raw_bytes, slot_hint=det.slot)
            ledger.record(job.user_id, "inspiration_recreate", attr_res.usage, job_id=job.id, succeeded=True)
            attrs = attr_res.value

        emb_res = await providers.embedder.embed(garment_descriptor(attrs).encode())
        ledger.record(job.user_id, "inspiration_recreate", emb_res.usage, job_id=job.id, succeeded=True)

        enriched.append(
            DetectedGarment(
                id=f"{inspiration_id}-det-{idx + 1}",
                slot=det.slot,
                bbox=det.bbox,
                confidence=det.confidence,
                attributes=attrs,
                embedding=emb_res.value,
            )
        )
    job.progress = 75

    if supabase_bridge is not None and bearer_token:
        user_wardrobe = await supabase_bridge.list_wardrobe(job.user_id, bearer_token)
    else:
        user_wardrobe = store.list_wardrobe(job.user_id)
    results, options = match_detected_garments(enriched, user_wardrobe)

    rec = store.inspirations.get(inspiration_id)
    if rec is None:
        rec = InspirationRecord(
            id=inspiration_id,
            user_id=job.user_id,
            image_id=image_id,
            source_hint=source_hint,
        )
        store.inspirations[inspiration_id] = rec
    rec.status = "ready"
    rec.detected_garments = results
    rec.options = options

    if supabase_bridge is not None and bearer_token:
        await supabase_bridge.persist_inspiration_result(
            user_id=job.user_id,
            image_id=image_id,
            detected_garments=results,
            options=options,
            bearer_token=bearer_token,
        )

    return {"inspiration_id": inspiration_id, "detected_count": len(results)}
