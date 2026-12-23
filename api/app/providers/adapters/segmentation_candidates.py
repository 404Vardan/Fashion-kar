"""S1 Open Segmentation candidate adapter (SegFormer / HF Inference) via pure httpx."""

from __future__ import annotations

import base64
import os
from typing import Any

import httpx

from app.providers.adapters import estimate_image_cost
from app.providers.interfaces import (
    BackgroundRemover,
    GarmentDetector,
    MalformedProviderOutputError,
    ProviderError,
    ProviderResult,
    ProviderUsage,
)
from app.schemas import DetectedGarment, Slot

SEGFORMER_LABEL_TO_SLOT: dict[str, Slot] = {
    "upper-clothes": "top",
    "pants": "bottom",
    "skirt": "bottom",
    "dress": "one_piece",
    "coat": "outer",
    "jacket": "outer",
    "left-shoe": "footwear",
    "right-shoe": "footwear",
    "bag": "bag",
    "scarf": "accessory",
    "hat": "accessory",
    "sunglasses": "accessory",
    "belt": "accessory",
}


class OpenSegmentationAdapter(GarmentDetector, BackgroundRemover):
    def __init__(
        self,
        api_url: str | None = None,
        api_key: str | None = None,
        model: str = "segformer_b2_clothes",
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self.api_url = api_url or os.getenv(
            "OPEN_SEG_API_URL",
            "https://api-inference.huggingface.co/models/mattmdjaga/segformer_b2_clothes",
        )
        self.api_key = api_key or os.getenv("OPEN_SEG_API_KEY", "")
        self.model = model
        self._client = client

    async def _post_image(self, image_bytes: bytes) -> Any:
        if not self.api_key:
            raise ProviderError("MISSING_API_KEY", "OPEN_SEG_API_KEY is not configured", retryable=False)
        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=30.0)
        try:
            resp = await client.post(
                self.api_url,
                headers={"Authorization": f"Bearer {self.api_key}"},
                content=image_bytes,
            )
        except httpx.TimeoutException as exc:
            raise ProviderError("PROVIDER_TIMEOUT", "Segmentation request timed out", retryable=True) from exc
        except httpx.HTTPError as exc:
            raise ProviderError("PROVIDER_HTTP_ERROR", str(exc), retryable=True) from exc
        finally:
            if owns_client:
                await client.aclose()

        if resp.status_code >= 400:
            raise ProviderError(
                f"SEG_HTTP_{resp.status_code}",
                f"Segmentation returned HTTP {resp.status_code}",
                retryable=resp.status_code in (429, 500, 502, 503, 504),
            )
        try:
            return resp.json()
        except ValueError as exc:
            raise MalformedProviderOutputError("Invalid JSON from segmentation endpoint") from exc

    async def detect(self, image_bytes: bytes, hint: str = "other") -> ProviderResult[list[DetectedGarment]]:
        segments = await self._post_image(image_bytes)
        if not isinstance(segments, list):
            raise MalformedProviderOutputError("Expected list of segments from segmentation model")

        seen_slots: set[Slot] = set()
        detected: list[DetectedGarment] = []
        for seg in segments:
            if not isinstance(seg, dict) or "label" not in seg:
                raise MalformedProviderOutputError("Malformed segment object")
            label_key = str(seg["label"]).strip().lower()
            slot = SEGFORMER_LABEL_TO_SLOT.get(label_key)
            if not slot or slot in seen_slots:
                continue
            seen_slots.add(slot)
            score = float(seg.get("score", 0.85))
            detected.append(
                DetectedGarment(
                    slot=slot,
                    bbox=seg.get("bbox"),
                    confidence=max(0.0, min(1.0, score)),
                )
            )

        return ProviderResult(
            value=detected,
            usage=ProviderUsage(
                provider="open_segmentation",
                model=self.model,
                unit_type="image",
                units=1.0,
                estimated_cost_usd=estimate_image_cost(self.model, 1),
            ),
        )

    async def remove_background(self, image_bytes: bytes) -> ProviderResult[bytes]:
        payload = await self._post_image(image_bytes)
        if isinstance(payload, list) and payload and isinstance(payload[0], dict) and "mask" in payload[0]:
            mask_b64 = str(payload[0]["mask"])
            try:
                cutout = base64.b64decode(mask_b64)
            except ValueError as exc:
                raise MalformedProviderOutputError("Invalid base64 mask from segmentation") from exc
        else:
            raise MalformedProviderOutputError("No mask returned by segmentation model")

        return ProviderResult(
            value=cutout,
            usage=ProviderUsage(
                provider="open_segmentation",
                model=self.model,
                unit_type="image",
                units=1.0,
                estimated_cost_usd=estimate_image_cost(self.model, 1),
            ),
        )
