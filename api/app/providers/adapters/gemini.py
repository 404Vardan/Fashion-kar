"""Gemini vision provider: garment detection, attribute extraction and outfit explanations.

Pure httpx, no SDK. Production details:
- The API key goes in the x-goog-api-key header, never in the URL (URLs end up in logs).
- Structured output: the response schema is generated from taxonomy.json, so slots, families,
  categories, patterns, fits and tags can only be values the rest of the app understands.
- Bounding boxes come back as Gemini's [ymin, xmin, ymax, xmax] on a 0-1000 grid and are
  converted to our [x1, y1, x2, y2] in 0..1.
- Answers are checked against the taxonomy again after parsing (category must belong to the
  slot; unknown tags are dropped; colours are normalised to #RRGGBB).

Use a key from a Google project with billing enabled: on the free tier Google may use inputs to
improve its products, which the beta consent text does not allow.
"""

from __future__ import annotations

import base64
import json
import os
import re
from functools import lru_cache
from typing import Any

import httpx
from pydantic import ValidationError

from app.providers.adapters import estimate_image_cost, estimate_token_cost
from app.providers.interfaces import (
    PROMPT_HYGIENE_PREAMBLE,
    AttributeExtractor,
    Embedder,
    Explainer,
    GarmentDetector,
    TryOnProvider,
    MalformedProviderOutputError,
    ProviderError,
    ProviderResult,
    ProviderUsage,
    sanitize_untrusted_text,
)
from app.schemas import DetectedGarment, GarmentAttributes, OutfitScoreResponse
from app.taxonomy import category_map, load_taxonomy

API_BASE = "https://generativelanguage.googleapis.com/v1beta"
DEFAULT_MODEL = "gemini-3.5-flash-lite"
MAX_GARMENTS = 8


def sniff_mime(data: bytes) -> str:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[4:12] in (b"ftypheic", b"ftypheix", b"ftypmif1"):
        return "image/heic"
    return "image/jpeg"


# ---------------------------------------------------------------- schema from the taxonomy


@lru_cache(maxsize=1)
def _attribute_schema() -> dict[str, Any]:
    t = load_taxonomy()

    def enum(values: list[str]) -> dict[str, Any]:
        return {"type": "STRING", "enum": list(values)}

    def tag_list(values: list[str]) -> dict[str, Any]:
        return {"type": "ARRAY", "items": enum(values)}

    colour = {
        "type": "OBJECT",
        "properties": {
            "name": {"type": "STRING", "description": "plain colour name, e.g. ivory, navy, mustard"},
            "hex": {"type": "STRING", "description": "#RRGGBB of the dominant fabric colour"},
        },
        "required": ["name", "hex"],
    }
    return {
        "type": "OBJECT",
        "properties": {
            "slot": enum(t["slots"]),
            "family": enum(t["families"]),
            "category": enum([c["id"] for c in t["categories"]]),
            "subcategory": {"type": "STRING", "nullable": True},
            "primary_color": colour,
            "secondary_colors": {"type": "ARRAY", "items": colour},
            "pattern": enum(t["patterns"] + ["other"]),
            "material_guess": {"type": "STRING", "nullable": True},
            "fit": enum(t["fits"]),
            "sleeve": enum(t["sleeves"]),
            "length": enum(t["lengths"] + ["unknown"]),
            "formality": {
                "type": "INTEGER",
                "description": "0 loungewear, 1 casual, 2 smart casual, 3 formal, 4 festive/black tie",
            },
            "style_tags": tag_list(t["style_tags"]),
            "occasion_tags": tag_list(t["occasion_tags"]),
            "season_tags": tag_list(t["season_tags"]),
            "confidence": {
                "type": "OBJECT",
                "properties": {k: {"type": "NUMBER"} for k in ("category", "primary_color", "pattern", "fit")},
            },
        },
        "required": ["slot", "family", "category", "primary_color", "pattern", "fit", "formality"],
    }


@lru_cache(maxsize=1)
def _detection_schema() -> dict[str, Any]:
    return {
        "type": "OBJECT",
        "properties": {
            "garments": {
                "type": "ARRAY",
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "box_2d": {
                            "type": "ARRAY",
                            "items": {"type": "INTEGER"},
                            "description": "[ymin, xmin, ymax, xmax] normalised to 0-1000",
                        },
                        "confidence": {"type": "NUMBER"},
                        "attributes": _attribute_schema(),
                    },
                    "required": ["box_2d", "confidence", "attributes"],
                },
            }
        },
        "required": ["garments"],
    }


@lru_cache(maxsize=1)
def _category_guide() -> str:
    """Compact category list per slot so the model picks the right id (e.g. kurta vs shirt)."""
    by_slot: dict[str, list[str]] = {}
    for c in load_taxonomy()["categories"]:
        by_slot.setdefault(c["slot"], []).append(f'{c["id"]} ({c["family"]})')
    return "\n".join(f"- {slot}: {', '.join(ids)}" for slot, ids in by_slot.items())


def _detect_prompt(hint: str) -> str:
    return (
        f"{PROMPT_HYGIENE_PREAMBLE}\n"
        "You are a fashion cataloguer for an Indian and Western wardrobe app.\n"
        f"The image is an outfit screenshot (source: {sanitize_untrusted_text(hint, 40)}).\n"
        f"List every distinct garment worn by the main person (at most {MAX_GARMENTS}), including "
        "footwear, bags and accessories such as dupattas, but not background objects or other people.\n"
        "For each garment give box_2d, your confidence (0-1) and its attributes.\n"
        "Pick category ids ONLY from this list, matching the slot:\n"
        f"{_category_guide()}\n"
        "Colour: name the dominant fabric colour in plain words and give its hex, ignoring "
        "lighting, shadows and skin. Use 'embroidered' for zari, chikankari or thread work."
    )


def _attr_prompt(slot_hint: str | None) -> str:
    return (
        f"{PROMPT_HYGIENE_PREAMBLE}\n"
        "You are a fashion cataloguer for an Indian and Western wardrobe app.\n"
        "The image shows ONE garment, usually on a plain or transparent background.\n"
        f"Slot hint: {sanitize_untrusted_text(slot_hint or 'auto', 20)}.\n"
        "Describe it. Pick the category id ONLY from this list, matching the slot:\n"
        f"{_category_guide()}\n"
        "Colour: the dominant fabric colour in plain words with its hex. "
        "Use 'embroidered' for zari, chikankari or thread work."
    )


# ---------------------------------------------------------------- answer clean-up


_HEX = re.compile(r"^#?([0-9a-fA-F]{6})$")
_SHORT_HEX = re.compile(r"^#?([0-9a-fA-F]{3})$")


def _clean_hex(value: Any) -> str:
    text = str(value or "").strip()
    if m := _HEX.match(text):
        return f"#{m.group(1).upper()}"
    if m := _SHORT_HEX.match(text):
        return "#" + "".join(ch * 2 for ch in m.group(1)).upper()
    return "#808080"


def _clean_attributes(raw: dict[str, Any], slot_hint: str | None = None) -> dict[str, Any]:
    t = load_taxonomy()
    cats = category_map()
    attrs = dict(raw)
    attrs["source"] = "ai"

    cat = cats.get(str(attrs.get("category", "")))
    if cat is not None:
        # The category decides slot and family; the model sometimes disagrees with itself
        attrs["slot"] = cat["slot"]
        attrs["family"] = cat["family"]
        sub = attrs.get("subcategory")
        if sub and sub not in cat.get("subcategories", []):
            attrs["subcategory"] = None
    elif slot_hint in t["slots"]:
        attrs["slot"] = slot_hint

    for key in ("primary_color",):
        colour = attrs.get(key) or {}
        attrs[key] = {"name": str(colour.get("name") or "unknown")[:40], "hex": _clean_hex(colour.get("hex"))}
    attrs["secondary_colors"] = [
        {"name": str(c.get("name") or "unknown")[:40], "hex": _clean_hex(c.get("hex"))}
        for c in (attrs.get("secondary_colors") or [])[:3]
        if isinstance(c, dict)
    ]
    for key, allowed in (
        ("style_tags", t["style_tags"]),
        ("occasion_tags", t["occasion_tags"]),
        ("season_tags", t["season_tags"]),
    ):
        attrs[key] = [v for v in dict.fromkeys(attrs.get(key) or []) if v in allowed]
    if not attrs["season_tags"]:
        attrs["season_tags"] = ["all"]
    try:
        attrs["formality"] = min(4, max(0, int(attrs.get("formality", 2))))
    except (TypeError, ValueError):
        attrs.pop("formality", None)
    conf = attrs.get("confidence")
    attrs["confidence"] = (
        {k: min(1.0, max(0.0, float(v))) for k, v in conf.items() if isinstance(v, int | float)}
        if isinstance(conf, dict)
        else {}
    )
    for key in ("material_guess", "subcategory", "brand_guess"):
        if attrs.get(key) is not None:
            attrs[key] = sanitize_untrusted_text(str(attrs[key]), 60) or None
    return attrs


def _box_to_bbox(box: Any) -> list[float] | None:
    """Gemini [ymin, xmin, ymax, xmax] on 0-1000 -> our [x1, y1, x2, y2] on 0..1."""
    if not isinstance(box, list) or len(box) != 4:
        return None
    try:
        ymin, xmin, ymax, xmax = (min(1000.0, max(0.0, float(v))) / 1000.0 for v in box)
    except (TypeError, ValueError):
        return None
    if xmax <= xmin or ymax <= ymin:
        return None
    return [round(xmin, 4), round(ymin, 4), round(xmax, 4), round(ymax, 4)]


def _parse_json(text: str) -> Any:
    body = text.strip()
    if body.startswith("```"):
        body = "\n".join(body.splitlines()[1:-1]).strip()
    try:
        return json.loads(body)
    except json.JSONDecodeError as exc:
        raise MalformedProviderOutputError(f"Invalid JSON from Gemini: {exc}") from exc


def parse_detection(payload: Any) -> list[DetectedGarment]:
    items = payload.get("garments") if isinstance(payload, dict) else payload
    if not isinstance(items, list):
        raise MalformedProviderOutputError("Expected a 'garments' list from Gemini")
    out: list[DetectedGarment] = []
    for item in items[:MAX_GARMENTS]:
        if not isinstance(item, dict):
            continue
        attrs_raw = item.get("attributes")
        attrs = None
        if isinstance(attrs_raw, dict):
            try:
                attrs = GarmentAttributes.model_validate(_clean_attributes(attrs_raw))
            except ValidationError as exc:
                raise MalformedProviderOutputError(f"Garment attributes failed validation: {exc}") from exc
        slot = attrs.slot if attrs else item.get("slot")
        bbox = _box_to_bbox(item.get("box_2d")) if "box_2d" in item else item.get("bbox")
        try:
            confidence = min(1.0, max(0.0, float(item.get("confidence", 0.5))))
            out.append(DetectedGarment(slot=slot, bbox=bbox, confidence=confidence, attributes=attrs))
        except (ValidationError, TypeError, ValueError) as exc:
            raise MalformedProviderOutputError(f"Detected garment failed validation: {exc}") from exc
    return out


def parse_attributes(payload: Any, slot_hint: str | None = None) -> GarmentAttributes:
    if not isinstance(payload, dict):
        raise MalformedProviderOutputError("Expected a JSON object of garment attributes")
    try:
        return GarmentAttributes.model_validate(_clean_attributes(payload, slot_hint))
    except ValidationError as exc:
        raise MalformedProviderOutputError(f"Garment attributes failed validation: {exc}") from exc


# ---------------------------------------------------------------- provider


DEFAULT_EMBED_MODEL = "gemini-embedding-2"
DEFAULT_EMBED_DIM = 768


class GeminiEmbedder(Embedder):
    """Garment embeddings from Gemini's embedding model.

    The pipelines pass the garment's text description (app.engines.descriptor), so closet pieces
    and inspiration pieces share one space; raw image bytes are also accepted and sent as an image.
    Vectors are L2-normalised here whatever the model does, so cosine scores stay comparable.
    """

    def __init__(
        self,
        api_key: str | None = None,
        model: str | None = None,
        dim: int | None = None,
        client: httpx.AsyncClient | None = None,
        timeout_seconds: float = 20.0,
    ) -> None:
        self.api_key = api_key or os.getenv("GEMINI_API_KEY", "") or os.getenv("GOOGLE_API_KEY", "")
        self.model = model or os.getenv("GEMINI_EMBED_MODEL", "") or DEFAULT_EMBED_MODEL
        self.dim = dim or int(os.getenv("GEMINI_EMBED_DIM", "") or DEFAULT_EMBED_DIM)
        self._client = client
        self.timeout_seconds = timeout_seconds

    async def embed(self, cutout_png: bytes) -> ProviderResult[list[float]]:
        if not self.api_key:
            raise ProviderError("MISSING_API_KEY", "GEMINI_API_KEY is not configured", retryable=False)
        try:
            part: dict[str, Any] = {"text": cutout_png.decode("utf-8")}
            unit = "text"
        except UnicodeDecodeError:
            part = {"inline_data": {"mime_type": sniff_mime(cutout_png), "data": base64.b64encode(cutout_png).decode()}}
            unit = "image"
        body = {"content": {"parts": [part]}, "output_dimensionality": self.dim}

        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=self.timeout_seconds)
        try:
            resp = await client.post(
                f"{API_BASE}/models/{self.model}:embedContent",
                headers={"x-goog-api-key": self.api_key},
                json=body,
            )
        except httpx.TimeoutException as exc:
            raise ProviderError("PROVIDER_TIMEOUT", "Gemini embedding timed out", retryable=True) from exc
        except httpx.HTTPError as exc:
            raise ProviderError("PROVIDER_HTTP_ERROR", type(exc).__name__, retryable=True) from exc
        finally:
            if owns_client:
                await client.aclose()
        if resp.status_code >= 400:
            raise ProviderError(
                f"GEMINI_HTTP_{resp.status_code}",
                f"Gemini embedding returned HTTP {resp.status_code}",
                retryable=resp.status_code in (429, 500, 502, 503, 504),
            )
        data = resp.json()
        # v1beta answers {"embedding": {"values": [...]}}; newer envelopes use "embeddings": [...]
        emb = data.get("embedding") or (data.get("embeddings") or [{}])[0]
        values = emb.get("values") if isinstance(emb, dict) else None
        if not values or not all(isinstance(v, (int, float)) for v in values):
            raise MalformedProviderOutputError("Gemini returned no embedding values")
        norm = sum(v * v for v in values) ** 0.5 or 1.0
        meta = data.get("usageMetadata", {})
        tokens = int(meta.get("promptTokenCount", 0) or meta.get("totalTokenCount", 0))
        return ProviderResult(
            value=[float(v) / norm for v in values],
            usage=ProviderUsage(
                provider="gemini",
                model=self.model,
                unit_type=unit,
                units=1.0,
                estimated_cost_usd=estimate_token_cost(self.model, tokens, 0),
            ),
        )


DEFAULT_IMAGE_MODEL = "gemini-nano-banana-3"

TRYON_PROMPT = (
    "Virtual try-on for a fashion app. The LAST image is the customer. Dress the customer in the "
    "garments given before it (images and/or descriptions), replacing what they wear in those "
    "slots and keeping everything else they wear. Keep the customer exactly the same person: face, "
    "skin tone, hair, body shape, pose, expression, background and lighting must not change. "
    "Keep each garment's colour, pattern, fabric, embroidery and length; drape it naturally on "
    "their body. Photorealistic, full figure as framed in the customer's photo. No text, logos "
    "or watermarks. Do not change the customer's body size or features."
)


class GeminiTryOnProvider(TryOnProvider):
    """Virtual try-on on Gemini's image model: garments first, the customer's photo last.

    Nothing is stored here: the photo goes to Gemini once and the render comes straight back.
    Use a key from a billed Google project (paid-tier inputs are not used for training).
    """

    trains_on_user_photos_by_default = False

    def __init__(
        self,
        api_key: str | None = None,
        model: str | None = None,
        client: httpx.AsyncClient | None = None,
        timeout_seconds: float = 120.0,
    ) -> None:
        self.api_key = api_key or os.getenv("GEMINI_API_KEY", "") or os.getenv("GOOGLE_API_KEY", "")
        self.model = model or os.getenv("GEMINI_IMAGE_MODEL", "") or DEFAULT_IMAGE_MODEL
        self._client = client
        self.timeout_seconds = timeout_seconds

    async def generate_tryon(
        self,
        person_image: bytes,
        garment_images: list[bytes],
        garment_descriptions: list[str] | None = None,
    ) -> ProviderResult[dict[str, Any]]:
        if not self.api_key:
            raise ProviderError("MISSING_API_KEY", "GEMINI_API_KEY is not configured", retryable=False)
        notes = [sanitize_untrusted_text(d)[:300] for d in (garment_descriptions or []) if d.strip()]
        if not garment_images and not notes:
            raise ProviderError("NO_GARMENTS", "Pick at least one garment to try on", retryable=False)
        parts: list[dict[str, Any]] = []
        for i, img in enumerate(garment_images, 1):
            parts.append({"text": f"Garment image {i}:"})
            parts.append({"inline_data": {"mime_type": sniff_mime(img), "data": base64.b64encode(img).decode()}})
        for i, note in enumerate(notes, 1):
            parts.append({"text": f"Garment description {i}: {note}"})
        parts.append({"text": "Customer photo (last image):"})
        parts.append({"inline_data": {"mime_type": sniff_mime(person_image), "data": base64.b64encode(person_image).decode()}})
        parts.append({"text": TRYON_PROMPT})
        body = {
            "contents": [{"role": "user", "parts": parts}],
            "generationConfig": {"responseModalities": ["TEXT", "IMAGE"]},
        }

        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=self.timeout_seconds)
        try:
            resp = await client.post(
                f"{API_BASE}/models/{self.model}:generateContent",
                headers={"x-goog-api-key": self.api_key},
                json=body,
            )
        except httpx.TimeoutException as exc:
            raise ProviderError("PROVIDER_TIMEOUT", "Try-on took too long, please retry", retryable=True) from exc
        except httpx.HTTPError as exc:
            raise ProviderError("PROVIDER_HTTP_ERROR", type(exc).__name__, retryable=True) from exc
        finally:
            if owns_client:
                await client.aclose()
        if resp.status_code >= 400:
            raise ProviderError(
                f"GEMINI_HTTP_{resp.status_code}",
                f"Gemini returned HTTP {resp.status_code}",
                retryable=resp.status_code in (429, 500, 502, 503, 504),
            )
        data = resp.json()
        candidate = (data.get("candidates") or [{}])[0]
        if candidate.get("finishReason") in ("SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "IMAGE_SAFETY"):
            raise ProviderError("PROVIDER_REFUSED", "This photo can't be used for try-on. Try another one.", retryable=False)
        image: dict[str, Any] | None = None
        for p in (candidate.get("content") or {}).get("parts") or []:
            blob = p.get("inlineData") or p.get("inline_data")
            if blob and not p.get("thought") and blob.get("data"):
                image = blob
        if image is None:
            raise MalformedProviderOutputError("Gemini returned no image")
        return ProviderResult(
            value={
                "image_bytes": base64.b64decode(image["data"]),
                "mime_type": image.get("mimeType") or image.get("mime_type") or "image/png",
                "garment_count": len(garment_images) + len(notes),
                "identity_preserved": True,
            },
            usage=ProviderUsage(
                provider="gemini",
                model=self.model,
                unit_type="image",
                units=1.0,
                estimated_cost_usd=estimate_image_cost(self.model, 1),
            ),
        )


class GeminiVisionProvider(GarmentDetector, AttributeExtractor, Explainer):
    def __init__(
        self,
        api_key: str | None = None,
        model: str | None = None,
        client: httpx.AsyncClient | None = None,
        thinking_level: str | None = None,
        timeout_seconds: float = 45.0,
    ) -> None:
        self.api_key = api_key or os.getenv("GEMINI_API_KEY", "") or os.getenv("GOOGLE_API_KEY", "")
        self.model = model or os.getenv("GEMINI_MODEL", "") or DEFAULT_MODEL
        # Only sent when set: each model has its own default and not every level fits every model
        self.thinking_level = thinking_level or os.getenv("GEMINI_THINKING_LEVEL", "") or None
        self.timeout_seconds = timeout_seconds
        self._client = client

    def _usage(self, in_tok: int, out_tok: int) -> ProviderUsage:
        return ProviderUsage(
            provider="gemini",
            model=self.model,
            unit_type="token",
            units=float(in_tok + out_tok),
            estimated_cost_usd=estimate_token_cost(self.model, in_tok, out_tok),
        )

    async def _call(self, parts: list[dict[str, Any]], schema: dict[str, Any] | None) -> tuple[str, int, int]:
        if not self.api_key:
            raise ProviderError("MISSING_API_KEY", "GEMINI_API_KEY is not configured", retryable=False)
        config: dict[str, Any] = {"temperature": 0.1}
        if schema is not None:
            config["responseMimeType"] = "application/json"
            config["responseSchema"] = schema
        if self.thinking_level:
            config["thinkingConfig"] = {"thinkingLevel": self.thinking_level}
        body = {"contents": [{"role": "user", "parts": parts}], "generationConfig": config}

        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=self.timeout_seconds)
        try:
            resp = await client.post(
                f"{API_BASE}/models/{self.model}:generateContent",
                headers={"x-goog-api-key": self.api_key},
                json=body,
            )
        except httpx.TimeoutException as exc:
            raise ProviderError("PROVIDER_TIMEOUT", "Gemini request timed out", retryable=True) from exc
        except httpx.HTTPError as exc:
            raise ProviderError("PROVIDER_HTTP_ERROR", type(exc).__name__, retryable=True) from exc
        finally:
            if owns_client:
                await client.aclose()

        if resp.status_code >= 400:
            raise ProviderError(
                f"GEMINI_HTTP_{resp.status_code}",
                f"Gemini returned HTTP {resp.status_code}",
                retryable=resp.status_code in (429, 500, 502, 503, 504),
            )
        data = resp.json()
        meta = data.get("usageMetadata", {})
        in_tok = int(meta.get("promptTokenCount", 0))
        # Thinking tokens are billed as output
        out_tok = int(meta.get("candidatesTokenCount", 0)) + int(meta.get("thoughtsTokenCount", 0))
        candidate = (data.get("candidates") or [{}])[0]
        if candidate.get("finishReason") in ("SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST"):
            raise ProviderError("PROVIDER_REFUSED", "Gemini declined to analyse this image", retryable=False)
        try:
            text = "".join(
                p.get("text", "") for p in candidate["content"]["parts"] if not p.get("thought")
            )
        except (KeyError, TypeError) as exc:
            raise MalformedProviderOutputError("Unexpected Gemini response envelope") from exc
        if not text:
            raise MalformedProviderOutputError("Gemini returned no text")
        return text, in_tok, out_tok

    @staticmethod
    def _image_part(data: bytes) -> dict[str, Any]:
        return {"inlineData": {"mimeType": sniff_mime(data), "data": base64.b64encode(data).decode("ascii")}}

    async def detect(self, image_bytes: bytes, hint: str = "other") -> ProviderResult[list[DetectedGarment]]:
        text, in_tok, out_tok = await self._call(
            [self._image_part(image_bytes), {"text": _detect_prompt(hint)}], _detection_schema()
        )
        return ProviderResult(value=parse_detection(_parse_json(text)), usage=self._usage(in_tok, out_tok))

    async def extract(self, cropped_png: bytes, slot_hint: str | None = None) -> ProviderResult[GarmentAttributes]:
        text, in_tok, out_tok = await self._call(
            [self._image_part(cropped_png), {"text": _attr_prompt(slot_hint)}], _attribute_schema()
        )
        return ProviderResult(
            value=parse_attributes(_parse_json(text), slot_hint), usage=self._usage(in_tok, out_tok)
        )

    async def explain_outfit(
        self,
        items_summary: list[str],
        score: OutfitScoreResponse,
        user_prompt: str | None = None,
        language: str = "en",
    ) -> ProviderResult[str]:
        ask = f" The user asked: {sanitize_untrusted_text(user_prompt, 200)}." if user_prompt else ""
        voice = {
            "hi": " Reply in Hindi, written in Devanagari script.",
            "hinglish": " Reply in Hinglish: conversational Hindi in Latin letters mixed with English, the way the user wrote.",
        }.get(language, "")
        prompt = (
            f"{PROMPT_HYGIENE_PREAMBLE}\n"
            f"In at most 2 short, friendly sentences, explain why this outfit "
            f"({', '.join(sanitize_untrusted_text(s, 60) for s in items_summary)}) got the label "
            f"'{score.qualitative_label}', based only on these rules: {', '.join(score.fired_rules)}.{ask} "
            f"Do not mention or invent any numeric score.{voice}"
        )
        text, in_tok, out_tok = await self._call([{"text": prompt}], None)
        return ProviderResult(value=sanitize_untrusted_text(text, 400), usage=self._usage(in_tok, out_tok))
