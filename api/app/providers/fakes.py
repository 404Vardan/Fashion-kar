"""Deterministic fake providers for CI, local dev, and R0 spike harness testing."""

from __future__ import annotations

import hashlib
import math
import struct
import zlib
from typing import Any

from app.providers.interfaces import (
    AttributeExtractor,
    BackgroundRemover,
    Embedder,
    Explainer,
    GarmentDetector,
    MalformedProviderOutputError,
    ProviderError,
    ProviderResult,
    ProviderUsage,
    TryOnProvider,
)
from app.schemas import ColorValue, DetectedGarment, GarmentAttributes, OutfitScoreResponse


def _build_valid_1x1_png(r: int = 242, g: int = 235, b: int = 221, a: int = 255) -> bytes:
    def _chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack("!IIBBBBB", 1, 1, 8, 6, 0, 0, 0)
    raw_scanline = bytes([0, r, g, b, a])
    idat = zlib.compress(raw_scanline)
    return b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", idat) + _chunk(b"IEND", b"")


# Minimal valid 1x1 silk-ivory PNG for fake cutout previews
TRANSPARENT_1X1_PNG = _build_valid_1x1_png()


def deterministic_vector(seed_bytes: bytes, dim: int = 8) -> list[float]:
    digest = hashlib.sha256(seed_bytes).digest()
    raw = [((digest[i % len(digest)] / 255.0) * 2.0 - 1.0) for i in range(dim)]
    norm = math.sqrt(sum(x * x for x in raw)) or 1.0
    return [round(x / norm, 6) for x in raw]


class FakeBackgroundRemover(BackgroundRemover):
    def __init__(self, fail_mode: str | None = None) -> None:
        self.fail_mode = fail_mode

    async def remove_background(self, image_bytes: bytes) -> ProviderResult[bytes]:
        if self.fail_mode == "error":
            raise ProviderError("PROVIDER_UNAVAILABLE", "Fake background remover unavailable", retryable=True)
        return ProviderResult(
            value=TRANSPARENT_1X1_PNG,
            usage=ProviderUsage(
                provider="fake",
                model="fake-bg-v1",
                unit_type="image",
                units=1.0,
                estimated_cost_usd=0.0,
            ),
        )


class FakeAttributeExtractor(AttributeExtractor):
    def __init__(self, fail_times: int = 0, malformed_times: int = 0) -> None:
        self.fail_times = fail_times
        self.malformed_times = malformed_times
        self.calls = 0

    async def extract(self, cropped_png: bytes, slot_hint: str | None = None) -> ProviderResult[GarmentAttributes]:
        self.calls += 1
        if self.malformed_times > 0:
            self.malformed_times -= 1
            raise MalformedProviderOutputError("Fake model returned invalid JSON schema")
        if self.fail_times > 0:
            self.fail_times -= 1
            raise ProviderError("PROVIDER_TIMEOUT", "Fake attribute extractor timed out", retryable=True)

        slot = slot_hint or "top"
        presets: dict[str, GarmentAttributes] = {
            "top": GarmentAttributes(
                slot="top",
                family="western",
                category="shirt",
                subcategory="oxford",
                primary_color=ColorValue(name="white", hex="#F8F9FA"),
                pattern="solid",
                material_guess="cotton",
                fit="oversized",
                sleeve="full",
                length="regular",
                formality=2,
                style_tags=["minimalist", "casual"],
                occasion_tags=["casual", "college", "office"],
                season_tags=["all"],
                source="ai",
                confidence={"slot": 0.96, "category": 0.93, "primary_color": 0.92},
            ),
            "bottom": GarmentAttributes(
                slot="bottom",
                family="western",
                category="trousers",
                subcategory="relaxed_trousers",
                primary_color=ColorValue(name="beige", hex="#D8C3A5"),
                pattern="solid",
                material_guess="cotton_twill",
                fit="relaxed",
                length="full",
                formality=2,
                style_tags=["minimalist", "old_money"],
                occasion_tags=["casual", "office", "date"],
                season_tags=["all"],
                source="ai",
                confidence={"slot": 0.95, "category": 0.91, "primary_color": 0.90},
            ),
            "footwear": GarmentAttributes(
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
                source="ai",
                confidence={"slot": 0.94, "category": 0.92, "primary_color": 0.95},
            ),
        }
        attrs = presets.get(slot, presets["top"])
        return ProviderResult(
            value=attrs,
            usage=ProviderUsage(
                provider="fake",
                model="fake-attr-v1",
                unit_type="image",
                units=1.0,
                estimated_cost_usd=0.0,
            ),
        )


class FakeGarmentDetector(GarmentDetector):
    def __init__(self, fail_mode: str | None = None) -> None:
        self.fail_mode = fail_mode

    async def detect(self, image_bytes: bytes, hint: str = "other") -> ProviderResult[list[DetectedGarment]]:
        if self.fail_mode == "error":
            raise ProviderError("DETECTOR_FAILED", "Fake detector failed", retryable=False)

        if b"indian" in image_bytes.lower():
            detected = [
                DetectedGarment(
                    slot="top",
                    bbox=[0.2, 0.1, 0.8, 0.6],
                    confidence=0.94,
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
                        source="ai",
                        confidence={"slot": 0.94, "category": 0.91},
                    ),
                ),
                DetectedGarment(
                    slot="bottom",
                    bbox=[0.25, 0.58, 0.75, 0.95],
                    confidence=0.91,
                    attributes=GarmentAttributes(
                        slot="bottom",
                        family="indian",
                        category="churidar",
                        primary_color=ColorValue(name="ivory", hex="#F5F0E1"),
                        pattern="solid",
                        fit="slim",
                        formality=3,
                        style_tags=["traditional"],
                        occasion_tags=["festive", "wedding"],
                        season_tags=["all"],
                        source="ai",
                        confidence={"slot": 0.91, "category": 0.88},
                    ),
                ),
            ]
        else:
            detected = [
                DetectedGarment(slot="top", bbox=[0.2, 0.12, 0.8, 0.52], confidence=0.95),
                DetectedGarment(slot="bottom", bbox=[0.25, 0.50, 0.75, 0.88], confidence=0.93),
                DetectedGarment(slot="footwear", bbox=[0.3, 0.88, 0.7, 0.99], confidence=0.89),
            ]

        return ProviderResult(
            value=detected,
            usage=ProviderUsage(
                provider="fake",
                model="fake-detector-v1",
                unit_type="image",
                units=1.0,
                estimated_cost_usd=0.0,
            ),
        )


class FakeEmbedder(Embedder):
    def __init__(self, dim: int = 8) -> None:
        self.dim = dim

    async def embed(self, cutout_png: bytes) -> ProviderResult[list[float]]:
        vec = deterministic_vector(cutout_png, dim=self.dim)
        return ProviderResult(
            value=vec,
            usage=ProviderUsage(
                provider="fake",
                model=f"fake-embed-{self.dim}d",
                unit_type="image",
                units=1.0,
                estimated_cost_usd=0.0,
            ),
        )


class FakeTryOnProvider(TryOnProvider):
    trains_on_user_photos_by_default = False

    async def generate_tryon(
        self,
        person_image: bytes,
        garment_images: list[bytes],
        garment_descriptions: list[str] | None = None,
    ) -> ProviderResult[dict[str, Any]]:
        return ProviderResult(
            value={
                "image_bytes": TRANSPARENT_1X1_PNG,
                "mime_type": "image/png",
                "garment_count": len(garment_images) + len(garment_descriptions or []),
                "identity_preserved": True,
            },
            usage=ProviderUsage(
                provider="fake",
                model="fake-tryon-v1",
                unit_type="image",
                units=1.0,
                estimated_cost_usd=0.0,
            ),
        )


class FakeExplainer(Explainer):
    def __init__(self, tamper_score: bool = False) -> None:
        self.tamper_score = tamper_score

    async def explain_outfit(
        self,
        items_summary: list[str],
        score: OutfitScoreResponse,
        user_prompt: str | None = None,
        language: str = "en",
    ) -> ProviderResult[str]:
        if self.tamper_score:
            bad_score = min(100, int(round(score.total_score)) + 17) % 101
            text = f"Score: {bad_score}/100. These pieces work together."
        else:
            top_dim = max(score.dimensions, key=lambda d: d.score) if score.dimensions else None
            highlight = top_dim.note if top_dim else "balanced proportions and palette"
            items_str = " + ".join(items_summary)
            text = {
                "hinglish": f"{score.qualitative_label}: {items_str} saath mein acche lagte hain, kyunki {highlight}.",
                "hi": f"{score.qualitative_label}: {items_str} साथ में अच्छे लगते हैं, क्योंकि {highlight}.",
            }.get(language, f"{score.qualitative_label}: {items_str} pair well because of {highlight}.")
        return ProviderResult(
            value=text,
            usage=ProviderUsage(
                provider="fake",
                model="fake-explainer-v1",
                unit_type="token",
                units=float(len(text.split())),
                estimated_cost_usd=0.0,
            ),
        )
