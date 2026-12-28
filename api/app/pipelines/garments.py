"""Garment analysis pipeline (WO-B.7) — preserves user-edited tags (A-03)."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from app.engines.descriptor import garment_descriptor
from app.ledger import UsageLedger
from app.providers.registry import ProviderBundle
from app.schemas import GarmentAttributes, WardrobeItem
from app.store import InMemoryStore, JobRecord

if TYPE_CHECKING:
    from app.supabase_repo import SupabaseUserBridge


def merge_attributes_preserving_user_edits(
    existing: WardrobeItem | None,
    ai_attrs: GarmentAttributes,
) -> tuple[GarmentAttributes, dict[str, str]]:
    """Never overwrite any field where field_sources[field] == 'user' (A-03)."""
    if existing is None:
        return ai_attrs, {}

    merged = ai_attrs.model_dump()
    existing_data = existing.attributes.model_dump()
    preserved_sources = dict(existing.field_sources)

    for field_name, src in preserved_sources.items():
        if src == "user" and field_name in existing_data:
            merged[field_name] = existing_data[field_name]

    if any(v == "user" for v in preserved_sources.values()):
        merged["source"] = "user"

    return GarmentAttributes(**merged), preserved_sources


async def run_garment_analyze_job(
    job: JobRecord,
    store: InMemoryStore,
    providers: ProviderBundle,
    ledger: UsageLedger,
    supabase_bridge: SupabaseUserBridge | None = None,
    bearer_token: str | None = None,
) -> dict[str, Any]:
    image_ids: list[str] = job.payload["image_ids"]
    created_ids: list[str] = []

    for idx, image_id in enumerate(image_ids):
        if supabase_bridge is not None and bearer_token:
            raw_bytes = await supabase_bridge.get_garment_original_bytes(image_id, bearer_token)
            existing = await supabase_bridge.get_wardrobe_item(job.user_id, image_id, bearer_token)
        else:
            raw_bytes = store.get_image_bytes(job.user_id, image_id)
            item_id = f"item-{image_id}"
            existing = store.wardrobe.get(item_id)
            if existing and existing.user_id != job.user_id:
                existing = None

        bg_res = await providers.bg_remover.remove_background(raw_bytes)
        ledger.record(job.user_id, "garment_analyze", bg_res.usage, job_id=job.id, succeeded=True)

        attr_res = await providers.extractor.extract(bg_res.value)
        ledger.record(job.user_id, "garment_analyze", attr_res.usage, job_id=job.id, succeeded=True)

        merged_attrs, field_sources = merge_attributes_preserving_user_edits(existing, attr_res.value)

        # Embed the description (after the user's own edits win), the same way inspirations do
        emb_res = await providers.embedder.embed(garment_descriptor(merged_attrs).encode())
        ledger.record(job.user_id, "garment_analyze", emb_res.usage, job_id=job.id, succeeded=True)

        if supabase_bridge is not None and bearer_token:
            item = await supabase_bridge.save_analyzed_garment(
                user_id=job.user_id,
                wardrobe_item_id=image_id,
                cutout_bytes=bg_res.value,
                attrs=merged_attrs,
                field_sources=field_sources,
                embedding=emb_res.value,
                model_name=emb_res.usage.model,
                bearer_token=bearer_token,
            )
            created_ids.append(item.id)
        else:
            item_id = f"item-{image_id}"
            item = WardrobeItem(
                id=item_id,
                user_id=job.user_id,
                set_id=existing.set_id if existing else None,
                attributes=merged_attrs,
                field_sources=field_sources,
                cutout_url=f"/api/cutouts/{image_id}.png",
                embedding=emb_res.value,
                status="ready",
            )
            store.upsert_wardrobe_item(item)
            created_ids.append(item.id)
        job.progress = min(95, int(((idx + 1) / len(image_ids)) * 90))

    return {"wardrobe_item_ids": created_ids}
