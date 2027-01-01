"""User-scoped data store abstraction (in-memory RLS-isolated store for local/CI)."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from app.schemas import (
    ColorValue,
    DetectedGarmentResult,
    GarmentAttributes,
    JobStatus,
    RecreateOption,
    WardrobeItem,
)


@dataclass
class UsageRecord:
    id: str
    user_id: str
    job_id: str | None
    feature: str
    provider: str
    model: str
    unit_type: str
    units: float
    estimated_cost_usd: float
    succeeded: bool
    created_at: datetime


@dataclass
class JobRecord:
    id: str
    user_id: str
    job_type: str
    status: JobStatus
    idempotency_key: str
    progress: int
    payload: dict[str, Any]
    result: dict[str, Any] | None = None
    error_code: str | None = None
    error_message: str | None = None
    retry_count: int = 0
    created_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))


@dataclass
class InspirationRecord:
    id: str
    user_id: str
    image_id: str
    source_hint: str
    status: str = "pending"
    detected_garments: list[DetectedGarmentResult] = field(default_factory=list)
    options: list[RecreateOption] = field(default_factory=list)


class InMemoryStore:
    """Thread-safe-enough local store enforcing strict user_id isolation."""

    def __init__(self) -> None:
        self.wardrobe: dict[str, WardrobeItem] = {}
        # Pro subscriptions (demo/local only; Supabase keeps public.subscriptions)
        self.subscriptions: dict[str, dict[str, Any]] = {}
        self.billing_events: set[str] = set()
        # email (demo/local only; Supabase keeps email_preferences and email_log)
        self.user_emails: dict[str, str] = {}
        self.email_prefs: dict[str, dict[str, bool]] = {}
        self.email_log: set[tuple[str, str, str]] = set()
        self.embeddings: dict[str, list[float]] = {}
        self.images: dict[str, bytes] = {}
        self.inspirations: dict[str, InspirationRecord] = {}
        self.jobs: dict[str, JobRecord] = {}
        self.idempotency_index: dict[tuple[str, str], str] = {}
        self.usage: list[UsageRecord] = []
        self._seeded_users: set[str] = set()
        self.seed_demo_user("demo-user")

    def seed_demo_user(self, user_id: str) -> None:
        """Seed sample Western + Indian items once for a demo user so Recreate works out of the box."""
        if user_id in self._seeded_users or any(w.user_id == user_id for w in self.wardrobe.values()):
            self._seeded_users.add(user_id)
            return
        self._seeded_users.add(user_id)
        from app.providers.fakes import deterministic_vector

        demo_items = [
            WardrobeItem(
                id="demo-top-1",
                user_id=user_id,
                cutout_url="/demo/white-shirt.svg",
                embedding=deterministic_vector(b"white-oxford-shirt"),
                attributes=GarmentAttributes(
                    slot="top",
                    family="western",
                    category="shirt",
                    subcategory="oxford",
                    primary_color=ColorValue(name="white", hex="#F8F9FA"),
                    pattern="solid",
                    fit="oversized",
                    sleeve="full",
                    formality=2,
                    style_tags=["minimalist", "casual"],
                    occasion_tags=["casual", "college", "office"],
                    season_tags=["all"],
                ),
            ),
            WardrobeItem(
                id="demo-bottom-1",
                user_id=user_id,
                cutout_url="/demo/beige-trousers.svg",
                embedding=deterministic_vector(b"beige-relaxed-trousers"),
                attributes=GarmentAttributes(
                    slot="bottom",
                    family="western",
                    category="trousers",
                    subcategory="relaxed_trousers",
                    primary_color=ColorValue(name="beige", hex="#D8C3A5"),
                    pattern="solid",
                    fit="relaxed",
                    length="full",
                    formality=2,
                    style_tags=["minimalist", "old_money"],
                    occasion_tags=["casual", "office", "date"],
                    season_tags=["all"],
                ),
            ),
            WardrobeItem(
                id="demo-shoes-1",
                user_id=user_id,
                cutout_url="/demo/white-sneakers.svg",
                embedding=deterministic_vector(b"white-minimal-sneakers"),
                attributes=GarmentAttributes(
                    slot="footwear",
                    family="universal",
                    category="sneakers",
                    subcategory="minimal_leather",
                    primary_color=ColorValue(name="white", hex="#FFFFFF"),
                    pattern="solid",
                    fit="regular",
                    formality=1,
                    style_tags=["minimalist", "casual"],
                    occasion_tags=["casual", "college"],
                    season_tags=["all"],
                ),
            ),
            WardrobeItem(
                id="demo-kurta-1",
                user_id=user_id,
                cutout_url="/demo/ivory-kurta.svg",
                embedding=deterministic_vector(b"ivory-straight-kurta"),
                attributes=GarmentAttributes(
                    slot="top",
                    family="indian",
                    category="kurta",
                    subcategory="straight_kurta",
                    primary_color=ColorValue(name="ivory", hex="#FAF6EB"),
                    pattern="embroidered",
                    fit="regular",
                    sleeve="full",
                    formality=3,
                    style_tags=["traditional"],
                    occasion_tags=["festive", "wedding"],
                    season_tags=["all"],
                ),
            ),
        ]
        for item in demo_items:
            self.wardrobe[item.id] = item
            if item.embedding is not None:
                self.embeddings[item.id] = item.embedding

    def list_wardrobe(self, user_id: str) -> list[WardrobeItem]:
        return [w for w in self.wardrobe.values() if w.user_id == user_id]

    def get_wardrobe_items(self, user_id: str, item_ids: list[str]) -> list[WardrobeItem]:
        return [
            self.wardrobe[iid]
            for iid in item_ids
            if iid in self.wardrobe and self.wardrobe[iid].user_id == user_id
        ]

    def upsert_wardrobe_item(self, item: WardrobeItem) -> WardrobeItem:
        self.wardrobe[item.id] = item
        if item.embedding is not None:
            self.embeddings[item.id] = item.embedding
        return item

    def get_image_bytes(self, user_id: str, image_id: str) -> bytes:
        key = f"{user_id}:{image_id}"
        return self.images.get(key, image_id.encode("utf-8"))

    def create_or_get_job(
        self,
        user_id: str,
        job_type: str,
        idempotency_key: str,
        payload: dict[str, Any],
    ) -> tuple[JobRecord, bool]:
        idx_key = (user_id, idempotency_key)
        if idx_key in self.idempotency_index:
            existing = self.jobs[self.idempotency_index[idx_key]]
            return existing, False
        job = JobRecord(
            id=str(uuid4()),
            user_id=user_id,
            job_type=job_type,
            status="queued",
            idempotency_key=idempotency_key,
            progress=0,
            payload=payload,
        )
        self.jobs[job.id] = job
        self.idempotency_index[idx_key] = job.id
        return job, True

    def get_job(self, user_id: str, job_id: str) -> JobRecord | None:
        job = self.jobs.get(job_id)
        if job and job.user_id == user_id:
            return job
        return None

    def purge_user(
        self,
        user_id: str,
        item_ids: list[str] | None = None,
        keep_job_id: str | None = None,
    ) -> int:
        deleted = 0
        if item_ids is not None:
            id_set = set(item_ids)
            to_del = [k for k, v in self.wardrobe.items() if v.user_id == user_id and k in id_set]
        else:
            to_del = [k for k, v in self.wardrobe.items() if v.user_id == user_id]
        for k in to_del:
            del self.wardrobe[k]
            self.embeddings.pop(k, None)
            deleted += 1

        if item_ids is None:
            for k in [k for k, v in self.inspirations.items() if v.user_id == user_id]:
                del self.inspirations[k]
            for k in [
                k
                for k, v in self.jobs.items()
                if v.user_id == user_id and (keep_job_id is None or k != keep_job_id)
            ]:
                del self.jobs[k]
            for k in [k for k in self.images if k.startswith(f"{user_id}:")]:
                del self.images[k]
        return deleted
