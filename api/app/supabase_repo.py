"""Supabase Auth, PostgREST & Storage RLS bridge (pure httpx, zero service-role required)."""

from __future__ import annotations

import json
import os
from typing import Any
from urllib.parse import quote

import httpx

from app.schemas import (
    ColorValue,
    DetectedGarmentResult,
    GarmentAttributes,
    RecreateOption,
    WardrobeItem,
)


def parse_pgvector(raw: Any) -> list[float] | None:
    if raw is None:
        return None
    if isinstance(raw, list):
        return [float(x) for x in raw]
    if isinstance(raw, str):
        text = raw.strip()
        if text.startswith("[") and text.endswith("]"):
            inner = text[1:-1].strip()
            if not inner:
                return []
            return [float(x) for x in inner.split(",")]
        try:
            parsed = json.loads(text)
            if isinstance(parsed, list):
                return [float(x) for x in parsed]
        except json.JSONDecodeError:
            return None
    return None


def format_pgvector(vec: list[float]) -> str:
    return "[" + ",".join(f"{float(v):.6f}" for v in vec) + "]"


class SupabaseUserBridge:
    """User-scoped Supabase HTTP bridge forwarding the caller's JWT under RLS."""

    def __init__(
        self,
        supabase_url: str | None = None,
        publishable_key: str | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.supabase_url = (
            supabase_url
            or os.getenv("SUPABASE_URL")
            or os.getenv("NEXT_PUBLIC_SUPABASE_URL")
            or ""
        ).rstrip("/")
        self.publishable_key = (
            publishable_key
            or os.getenv("SUPABASE_PUBLISHABLE_KEY")
            or os.getenv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY")
            or ""
        ).strip()
        self.transport = transport

    @property
    def is_configured(self) -> bool:
        return bool(self.supabase_url and self.publishable_key)

    def _client(self, timeout: float = 20.0) -> httpx.AsyncClient:
        return httpx.AsyncClient(timeout=timeout, transport=self.transport)

    def _headers(self, bearer_token: str, extra: dict[str, str] | None = None) -> dict[str, str]:
        hdrs = {
            "apikey": self.publishable_key,
            "Authorization": f"Bearer {bearer_token}",
        }
        if extra:
            hdrs.update(extra)
        return hdrs

    async def verify_user_token(self, bearer_token: str) -> str:
        """Verify a Supabase JWT via GoTrue /auth/v1/user using only publishable key."""
        if not self.is_configured:
            raise RuntimeError("Supabase URL/publishable key not configured")
        async with self._client(timeout=10.0) as client:
            resp = await client.get(
                f"{self.supabase_url}/auth/v1/user",
                headers=self._headers(bearer_token),
            )
        if resp.status_code != 200:
            raise PermissionError("Invalid or expired Supabase session token")
        data = resp.json()
        uid = data.get("id")
        if not uid:
            raise PermissionError("Supabase user payload missing id")
        return str(uid)

    def _row_to_wardrobe_item(
        self,
        row: dict[str, Any],
        images_by_item: dict[str, list[dict[str, Any]]],
        embeddings_by_item: dict[str, list[float]],
    ) -> WardrobeItem:
        item_id = str(row["id"])
        raw_pc = row.get("primary_color") or {"name": "neutral", "hex": "#808080"}
        if isinstance(raw_pc, str):
            raw_pc = json.loads(raw_pc)
        raw_sc = row.get("secondary_colors") or []
        if isinstance(raw_sc, str):
            raw_sc = json.loads(raw_sc)

        imgs = images_by_item.get(item_id, [])
        cutout = next((i for i in imgs if i.get("kind") == "cutout"), None)
        orig = next((i for i in imgs if i.get("kind") == "original"), None)
        chosen = cutout or orig
        cutout_ref = (
            f"{chosen['storage_bucket']}/{chosen['storage_path']}"
            if chosen and chosen.get("storage_bucket") and chosen.get("storage_path")
            else None
        )

        attrs = GarmentAttributes(
            slot=row["slot"],
            family=row.get("family") or "universal",
            category=row["category"],
            subcategory=row.get("subcategory"),
            primary_color=ColorValue(**raw_pc),
            secondary_colors=[ColorValue(**c) for c in raw_sc],
            pattern=row.get("pattern") or "solid",
            material_guess=row.get("material_guess"),
            fit=row.get("fit") or "unknown",
            sleeve=row.get("sleeve"),
            length=row.get("length"),
            formality=int(row.get("formality") if row.get("formality") is not None else 2),
            style_tags=list(row.get("style_tags") or []),
            occasion_tags=list(row.get("occasion_tags") or []),
            season_tags=list(row.get("season_tags") or []),
            brand_guess=row.get("brand_guess"),
            source=row.get("source") or "ai",
            confidence=dict(row.get("confidence") or {}),
        )
        return WardrobeItem(
            id=item_id,
            user_id=str(row["user_id"]),
            set_id=str(row["set_id"]) if row.get("set_id") else None,
            attributes=attrs,
            field_sources=dict(row.get("field_sources") or {}),
            cutout_url=cutout_ref,
            embedding=embeddings_by_item.get(item_id),
            status=row.get("status") or "ready",
        )

    async def list_wardrobe(
        self,
        user_id: str,
        bearer_token: str,
        item_ids: list[str] | None = None,
    ) -> list[WardrobeItem]:
        params = "select=*&order=created_at.desc"
        if item_ids:
            joined = ",".join(quote(str(i), safe="") for i in item_ids)
            params += f"&id=in.({joined})"
        async with self._client() as client:
            w_resp = await client.get(
                f"{self.supabase_url}/rest/v1/wardrobe_items?{params}",
                headers=self._headers(bearer_token),
            )
            if w_resp.status_code != 200:
                raise RuntimeError(f"Failed to query wardrobe_items ({w_resp.status_code})")
            rows: list[dict[str, Any]] = w_resp.json()
            if not rows:
                return []

            img_resp = await client.get(
                f"{self.supabase_url}/rest/v1/garment_images?select=wardrobe_item_id,kind,storage_bucket,storage_path",
                headers=self._headers(bearer_token),
            )
            emb_resp = await client.get(
                f"{self.supabase_url}/rest/v1/garment_embeddings?select=wardrobe_item_id,embedding",
                headers=self._headers(bearer_token),
            )

        images_by_item: dict[str, list[dict[str, Any]]] = {}
        if img_resp.status_code == 200:
            for img in img_resp.json():
                wid = str(img.get("wardrobe_item_id") or "")
                if wid:
                    images_by_item.setdefault(wid, []).append(img)

        embeddings_by_item: dict[str, list[float]] = {}
        if emb_resp.status_code == 200:
            for emb in emb_resp.json():
                wid = str(emb.get("wardrobe_item_id") or "")
                vec = parse_pgvector(emb.get("embedding"))
                if wid and vec is not None:
                    embeddings_by_item[wid] = vec

        return [
            self._row_to_wardrobe_item(r, images_by_item, embeddings_by_item)
            for r in rows
            if str(r.get("user_id")) == user_id
        ]

    async def get_wardrobe_item(
        self,
        user_id: str,
        wardrobe_item_id: str,
        bearer_token: str,
    ) -> WardrobeItem | None:
        items = await self.list_wardrobe(user_id, bearer_token, item_ids=[wardrobe_item_id])
        return items[0] if items else None

    async def get_garment_original_bytes(
        self,
        wardrobe_item_id: str,
        bearer_token: str,
    ) -> bytes:
        async with self._client() as client:
            resp = await client.get(
                f"{self.supabase_url}/rest/v1/garment_images?wardrobe_item_id=eq.{quote(wardrobe_item_id, safe='')}&kind=eq.original&select=storage_bucket,storage_path&limit=1",
                headers=self._headers(bearer_token),
            )
            if resp.status_code != 200:
                raise RuntimeError(f"Failed to read garment_images ({resp.status_code})")
            rows = resp.json()
            if not rows:
                raise LookupError(f"No original image row found for {wardrobe_item_id}")
            bucket = rows[0]["storage_bucket"]
            storage_path = str(rows[0]["storage_path"]).lstrip("/")
            encoded_path = "/".join(quote(part, safe="") for part in storage_path.split("/"))
            obj_resp = await client.get(
                f"{self.supabase_url}/storage/v1/object/authenticated/{bucket}/{encoded_path}",
                headers=self._headers(bearer_token),
            )
            if obj_resp.status_code != 200:
                raise RuntimeError(
                    f"Failed to download original from storage ({obj_resp.status_code})"
                )
            return obj_resp.content

    async def save_analyzed_garment(
        self,
        user_id: str,
        wardrobe_item_id: str,
        cutout_bytes: bytes,
        attrs: GarmentAttributes,
        field_sources: dict[str, str],
        embedding: list[float],
        model_name: str,
        bearer_token: str,
    ) -> WardrobeItem:
        cutout_path = f"{user_id}/{wardrobe_item_id}-cutout.png"
        encoded_path = "/".join(quote(part, safe="") for part in cutout_path.split("/"))
        patch_payload = {
            "slot": attrs.slot,
            "family": attrs.family,
            "category": attrs.category,
            "subcategory": attrs.subcategory,
            "primary_color": attrs.primary_color.model_dump(),
            "secondary_colors": [c.model_dump() for c in attrs.secondary_colors],
            "pattern": attrs.pattern,
            "material_guess": attrs.material_guess,
            "fit": attrs.fit,
            "sleeve": attrs.sleeve,
            "length": attrs.length,
            "formality": attrs.formality,
            "style_tags": attrs.style_tags,
            "occasion_tags": attrs.occasion_tags,
            "season_tags": attrs.season_tags,
            "brand_guess": attrs.brand_guess,
            "source": attrs.source,
            "field_sources": field_sources,
            "confidence": attrs.confidence,
            "status": "ready",
        }

        async with self._client() as client:
            up_resp = await client.post(
                f"{self.supabase_url}/storage/v1/object/cutouts/{encoded_path}",
                headers=self._headers(
                    bearer_token,
                    {"Content-Type": "image/png", "x-upsert": "true"},
                ),
                content=cutout_bytes,
            )
            if up_resp.status_code not in (200, 201):
                raise RuntimeError(f"Failed to upload cutout ({up_resp.status_code})")

            # Replace any prior cutout row for this item and insert current cutout metadata
            await client.delete(
                f"{self.supabase_url}/rest/v1/garment_images?wardrobe_item_id=eq.{quote(wardrobe_item_id, safe='')}&kind=eq.cutout",
                headers=self._headers(bearer_token),
            )
            img_resp = await client.post(
                f"{self.supabase_url}/rest/v1/garment_images",
                headers=self._headers(
                    bearer_token,
                    {"Content-Type": "application/json", "Prefer": "return=minimal"},
                ),
                json={
                    "user_id": user_id,
                    "wardrobe_item_id": wardrobe_item_id,
                    "kind": "cutout",
                    "storage_bucket": "cutouts",
                    "storage_path": cutout_path,
                    "mime_type": "image/png",
                },
            )
            if img_resp.status_code not in (200, 201, 204):
                raise RuntimeError(f"Failed to save cutout garment_images ({img_resp.status_code})")

            patch_resp = await client.patch(
                f"{self.supabase_url}/rest/v1/wardrobe_items?id=eq.{quote(wardrobe_item_id, safe='')}",
                headers=self._headers(
                    bearer_token,
                    {"Content-Type": "application/json", "Prefer": "return=representation"},
                ),
                json=patch_payload,
            )
            if patch_resp.status_code not in (200, 201, 204):
                raise RuntimeError(f"Failed to update wardrobe_items ({patch_resp.status_code})")

            emb_resp = await client.post(
                f"{self.supabase_url}/rest/v1/garment_embeddings?on_conflict=wardrobe_item_id",
                headers=self._headers(
                    bearer_token,
                    {
                        "Content-Type": "application/json",
                        "Prefer": "resolution=merge-duplicates,return=minimal",
                    },
                ),
                json={
                    "user_id": user_id,
                    "wardrobe_item_id": wardrobe_item_id,
                    "model_name": model_name,
                    "dimension": len(embedding),
                    "embedding": format_pgvector(embedding),
                },
            )
            if emb_resp.status_code not in (200, 201, 204):
                raise RuntimeError(f"Failed to upsert garment_embeddings ({emb_resp.status_code})")

        return WardrobeItem(
            id=wardrobe_item_id,
            user_id=user_id,
            attributes=attrs,
            field_sources=field_sources,
            cutout_url=f"cutouts/{cutout_path}",
            embedding=embedding,
            status="ready",
        )

    async def get_inspiration_bytes(
        self,
        image_id: str,
        bearer_token: str,
    ) -> bytes | None:
        """Load uploaded inspiration bytes when image_id maps to inspiration_uploads."""
        async with self._client() as client:
            resp = await client.get(
                f"{self.supabase_url}/rest/v1/inspiration_uploads?id=eq.{quote(image_id, safe='')}&select=storage_bucket,storage_path&limit=1",
                headers=self._headers(bearer_token),
            )
            if resp.status_code != 200:
                return None
            rows = resp.json()
            if not rows:
                return None
            bucket = rows[0].get("storage_bucket") or "inspirations"
            storage_path = str(rows[0]["storage_path"]).lstrip("/")
            encoded_path = "/".join(quote(part, safe="") for part in storage_path.split("/"))
            obj_resp = await client.get(
                f"{self.supabase_url}/storage/v1/object/authenticated/{bucket}/{encoded_path}",
                headers=self._headers(bearer_token),
            )
            if obj_resp.status_code != 200:
                return None
            return obj_resp.content

    async def persist_inspiration_result(
        self,
        user_id: str,
        image_id: str,
        detected_garments: list[DetectedGarmentResult],
        options: list[RecreateOption],
        bearer_token: str,
    ) -> None:
        """Best-effort persistence of extracted_garments & matches when image_id is in inspiration_uploads."""
        async with self._client() as client:
            chk = await client.get(
                f"{self.supabase_url}/rest/v1/inspiration_uploads?id=eq.{quote(image_id, safe='')}&select=id&limit=1",
                headers=self._headers(bearer_token),
            )
            if chk.status_code != 200 or not chk.json():
                return

            opt_a_ids = {i.wardrobe_item_id for o in options if o.option == "A" for i in o.items if i.wardrobe_item_id}
            opt_b_ids = {i.wardrobe_item_id for o in options if o.option == "B" for i in o.items if i.wardrobe_item_id}

            for idx, dg in enumerate(detected_garments):
                ext_resp = await client.post(
                    f"{self.supabase_url}/rest/v1/extracted_garments",
                    headers=self._headers(
                        bearer_token,
                        {"Content-Type": "application/json", "Prefer": "return=representation"},
                    ),
                    json={
                        "user_id": user_id,
                        "inspiration_id": image_id,
                        "ordinal": idx + 1,
                        "slot": dg.slot,
                        "detection_confidence": dg.confidence,
                        "attributes": dg.attributes.model_dump(),
                    },
                )
                if ext_resp.status_code not in (200, 201):
                    continue
                ext_rows = ext_resp.json()
                if not ext_rows:
                    continue
                ext_id = ext_rows[0]["id"]
                bm = dg.best_match
                membership: list[str] = []
                if bm.wardrobe_item_id in opt_a_ids:
                    membership.append("A")
                if bm.wardrobe_item_id in opt_b_ids:
                    membership.append("B")
                if bm.label in ("substitute", "missing"):
                    membership.append("C")

                await client.post(
                    f"{self.supabase_url}/rest/v1/inspiration_matches",
                    headers=self._headers(
                        bearer_token,
                        {"Content-Type": "application/json", "Prefer": "return=minimal"},
                    ),
                    json={
                        "user_id": user_id,
                        "inspiration_id": image_id,
                        "extracted_garment_id": ext_id,
                        "wardrobe_item_id": bm.wardrobe_item_id,
                        "rank": 1,
                        "score": bm.score,
                        "score_components": bm.score_components,
                        "label": bm.label,
                        "reason": bm.reason,
                        "option_membership": membership,
                    },
                )

            await client.patch(
                f"{self.supabase_url}/rest/v1/inspiration_uploads?id=eq.{quote(image_id, safe='')}",
                headers=self._headers(bearer_token, {"Content-Type": "application/json"}),
                json={"status": "ready"},
            )
