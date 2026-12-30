"""Gemini vision provider: request shape, taxonomy-locked parsing and error handling (mocked HTTP)."""

from __future__ import annotations

import json

import httpx
import pytest

from app.providers.adapters.gemini import (
    GeminiVisionProvider,
    _attribute_schema,
    _box_to_bbox,
    sniff_mime,
)
from app.providers.interfaces import MalformedProviderOutputError, ProviderError
from app.providers.registry import get_providers
from app.taxonomy import load_taxonomy

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 32
JPEG = b"\xff\xd8\xff\xe0" + b"0" * 32
WEBP = b"RIFF\x00\x00\x00\x00WEBPVP8 " + b"0" * 32


def _reply(payload, usage=None, finish="STOP", parts=None) -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "candidates": [
                {
                    "content": {"parts": parts or [{"text": json.dumps(payload)}]},
                    "finishReason": finish,
                }
            ],
            "usageMetadata": usage or {"promptTokenCount": 1200, "candidatesTokenCount": 300},
        },
    )


def _provider(handler, **kw) -> tuple[GeminiVisionProvider, httpx.AsyncClient]:
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return GeminiVisionProvider(api_key="test-key", client=client, **kw), client


KURTA = {
    "slot": "top",
    "family": "western",  # wrong on purpose: the category decides
    "category": "kurta",
    "subcategory": "not_a_real_sub",
    "primary_color": {"name": "Ivory", "hex": "fff"},
    "pattern": "embroidered",
    "fit": "regular",
    "formality": 9,
    "style_tags": ["traditional", "made_up_tag", "traditional"],
    "occasion_tags": ["wedding"],
    "season_tags": [],
    "confidence": {"category": 1.4, "fit": 0.6},
}


def test_mime_sniffing() -> None:
    assert sniff_mime(PNG) == "image/png"
    assert sniff_mime(JPEG) == "image/jpeg"
    assert sniff_mime(WEBP) == "image/webp"


def test_box_conversion() -> None:
    # Gemini: [ymin, xmin, ymax, xmax] on 0-1000 -> ours: [x1, y1, x2, y2] on 0..1
    assert _box_to_bbox([100, 200, 900, 600]) == [0.2, 0.1, 0.6, 0.9]
    assert _box_to_bbox([500, 500, 400, 600]) is None  # inverted
    assert _box_to_bbox([1, 2, 3]) is None


def test_schema_is_locked_to_the_taxonomy() -> None:
    t = load_taxonomy()
    props = _attribute_schema()["properties"]
    assert props["category"]["enum"] == [c["id"] for c in t["categories"]]
    assert props["slot"]["enum"] == t["slots"]
    assert props["style_tags"]["items"]["enum"] == t["style_tags"]


async def test_request_uses_header_key_schema_and_image_first() -> None:
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["key"] = request.headers.get("x-goog-api-key")
        seen["body"] = json.loads(request.content)
        return _reply({"garments": []})

    provider, client = _provider(handler, thinking_level="minimal")
    async with client:
        await provider.detect(WEBP, hint="instagram")
    assert "key=" not in seen["url"]  # never in the URL, where it would be logged
    assert seen["key"] == "test-key"
    assert seen["url"].endswith(f"/models/{provider.model}:generateContent")
    parts = seen["body"]["contents"][0]["parts"]
    assert parts[0]["inlineData"]["mimeType"] == "image/webp"
    cfg = seen["body"]["generationConfig"]
    assert cfg["responseMimeType"] == "application/json"
    assert "garments" in cfg["responseSchema"]["properties"]
    assert cfg["thinkingConfig"] == {"thinkingLevel": "minimal"}


async def test_detection_is_cleaned_against_the_taxonomy() -> None:
    payload = {"garments": [{"box_2d": [50, 300, 600, 700], "confidence": 0.93, "attributes": KURTA}]}
    provider, client = _provider(lambda r: _reply(payload))
    async with client:
        res = await provider.detect(JPEG)
    g = res.value[0]
    a = g.attributes
    assert g.slot == "top" and g.bbox == [0.3, 0.05, 0.7, 0.6]
    assert a.family == "indian"  # taken from the kurta category, not the model's guess
    assert a.subcategory is None
    assert a.primary_color.hex == "#FFFFFF"
    assert a.formality == 4
    assert a.style_tags == ["traditional"]
    assert a.season_tags == ["all"]
    assert a.confidence["category"] == 1.0
    assert a.source == "ai"


async def test_thinking_tokens_are_billed_and_thoughts_ignored() -> None:
    usage = {"promptTokenCount": 1000, "candidatesTokenCount": 200, "thoughtsTokenCount": 300}
    parts = [{"text": "pondering...", "thought": True}, {"text": json.dumps(KURTA)}]
    provider, client = _provider(lambda r: _reply(None, usage=usage, parts=parts))
    async with client:
        res = await provider.extract(PNG, slot_hint="top")
    assert res.value.category == "kurta"
    assert res.usage.units == 1500
    assert res.usage.estimated_cost_usd > 0


@pytest.mark.parametrize(
    ("status", "retryable"), [(429, True), (503, True), (400, False), (403, False)]
)
async def test_http_errors(status: int, retryable: bool) -> None:
    provider, client = _provider(lambda r: httpx.Response(status, json={"error": {}}))
    async with client:
        with pytest.raises(ProviderError) as err:
            await provider.extract(PNG)
    assert err.value.code == f"GEMINI_HTTP_{status}" and err.value.retryable is retryable


async def test_safety_block_and_bad_json() -> None:
    provider, client = _provider(lambda r: _reply(None, finish="SAFETY", parts=[{"text": ""}]))
    async with client:
        with pytest.raises(ProviderError) as err:
            await provider.detect(JPEG)
    assert err.value.code == "PROVIDER_REFUSED" and not err.value.retryable

    provider, client = _provider(lambda r: _reply(None, parts=[{"text": "not json"}]))
    async with client:
        with pytest.raises(MalformedProviderOutputError):
            await provider.extract(PNG)


async def test_missing_key_is_not_retryable(monkeypatch) -> None:
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    with pytest.raises(ProviderError) as err:
        await GeminiVisionProvider().extract(PNG)
    assert err.value.code == "MISSING_API_KEY" and not err.value.retryable


async def test_explanation_keeps_scores_out() -> None:
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["body"] = json.loads(request.content)
        return _reply(None, parts=[{"text": "Ivory and beige keep it calm and festive."}])

    from app.schemas import OutfitScoreResponse

    score = OutfitScoreResponse.model_validate(
        {"total_score": 82, "qualitative_label": "Works well", "fired_rules": ["color:analogous"],
         "dimensions": [], "personal_adjustment": 0,
         "explanation": ""}
    )
    provider, client = _provider(handler)
    async with client:
        res = await provider.explain_outfit(["ivory kurta", "beige churidar"], score)
    prompt = seen["body"]["contents"][0]["parts"][0]["text"]
    assert "82" not in prompt and "responseSchema" not in seen["body"]["generationConfig"]
    assert res.value.startswith("Ivory")


def test_registry_gemini_mode(monkeypatch) -> None:
    monkeypatch.setenv("GEMINI_MODEL", "gemini-3.8-flash")
    bundle = get_providers("gemini")
    assert isinstance(bundle.detector, GeminiVisionProvider)
    assert bundle.detector.model == "gemini-3.8-flash"
    assert type(bundle.embedder).__name__ == "GeminiEmbedder"
    with pytest.raises(ValueError):
        get_providers("something-else")


async def test_explanation_follows_the_users_language() -> None:
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["body"] = json.loads(request.content)
        return _reply(None, parts=[{"text": "आइवरी और बेज रंग साथ में शांत लगते हैं।"}])

    from app.schemas import OutfitScoreResponse

    score = OutfitScoreResponse.model_validate(
        {"total_score": 82, "qualitative_label": "Works well", "fired_rules": ["color:analogous"],
         "dimensions": [], "personal_adjustment": 0, "explanation": ""}
    )
    provider, client = _provider(handler)
    async with client:
        res = await provider.explain_outfit(["ivory kurta"], score, user_prompt="मेहंदी के लिए?", language="hi")
    prompt = seen["body"]["contents"][0]["parts"][0]["text"]
    assert "Devanagari" in prompt and "82" not in prompt
    assert res.value.startswith("आइवरी")
