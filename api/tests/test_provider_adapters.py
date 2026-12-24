"""Mocked HTTP tests for all 6 S1/S2 candidate provider adapters."""

from __future__ import annotations

import json

import httpx
import pytest

from app.providers.adapters.embedding_candidates import (
    FashionSigLipHFEmbedder,
    JinaClipEmbedder,
)
from app.providers.adapters.segmentation_candidates import OpenSegmentationAdapter
from app.providers.adapters.vlm_candidates import (
    AnthropicVLMAdapter,
    GeminiVLMAdapter,
    OpenAIVLMAdapter,
)
from app.providers.interfaces import (
    MalformedProviderOutputError,
    PROMPT_HYGIENE_PREAMBLE,
    ProviderError,
)


SAMPLE_ATTRS = {
    "slot": "top",
    "family": "indian",
    "category": "kurta",
    "primary_color": {"name": "ivory", "hex": "#FAF6EB"},
    "pattern": "embroidered",
    "fit": "regular",
    "formality": 3,
    "style_tags": ["traditional"],
    "occasion_tags": ["festive"],
    "season_tags": ["all"],
    "source": "ai",
    "confidence": {"slot": 0.95},
}


async def test_gemini_vlm_adapter_extract_and_malformed() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        texts = [p["text"] for p in body["contents"][0]["parts"] if "text" in p]
        assert any(PROMPT_HYGIENE_PREAMBLE in t for t in texts)
        return httpx.Response(
            200,
            json={
                "candidates": [{"content": {"parts": [{"text": json.dumps(SAMPLE_ATTRS)}]}}],
                "usageMetadata": {"promptTokenCount": 1000, "candidatesTokenCount": 200},
            },
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        adapter = GeminiVLMAdapter(api_key="test-key", client=client)
        res = await adapter.extract(b"fake-png")
        assert res.value.category == "kurta"
        assert res.usage.provider == "gemini"
        assert res.usage.estimated_cost_usd > 0

    def bad_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"candidates": [{"content": {"parts": [{"text": "not-json"}]}}]},
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(bad_handler)) as client:
        adapter = GeminiVLMAdapter(api_key="test-key", client=client)
        with pytest.raises(MalformedProviderOutputError):
            await adapter.extract(b"fake-png")


async def test_openai_and_anthropic_vlm_adapters() -> None:
    def openai_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": json.dumps({"garments": [{"slot": "top", "confidence": 0.9, "attributes": SAMPLE_ATTRS}]})}}],
                "usage": {"prompt_tokens": 800, "completion_tokens": 150},
            },
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(openai_handler)) as client:
        oa = OpenAIVLMAdapter(api_key="test-key", client=client)
        det = await oa.detect(b"fake-jpg")
        assert len(det.value) == 1
        assert det.value[0].attributes is not None
        assert det.value[0].attributes.family == "indian"

    def anthropic_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "content": [{"text": json.dumps(SAMPLE_ATTRS)}],
                "usage": {"input_tokens": 500, "output_tokens": 120},
            },
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(anthropic_handler)) as client:
        ant = AnthropicVLMAdapter(api_key="test-key", client=client)
        res = await ant.extract(b"fake-png")
        assert res.value.slot == "top"
        assert res.usage.provider == "anthropic"


async def test_open_segmentation_and_embeddings_adapters() -> None:
    def seg_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json=[
                {"label": "Upper-clothes", "score": 0.92},
                {"label": "Pants", "score": 0.88},
            ],
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(seg_handler)) as client:
        seg = OpenSegmentationAdapter(api_key="test-key", client=client)
        res = await seg.detect(b"fake-jpg")
        assert [g.slot for g in res.value] == ["top", "bottom"]

    def jina_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"data": [{"embedding": [3.0, 4.0]}]})

    async with httpx.AsyncClient(transport=httpx.MockTransport(jina_handler)) as client:
        jina = JinaClipEmbedder(api_key="test-key", client=client)
        emb = await jina.embed(b"fake-png")
        assert emb.value == pytest.approx([0.6, 0.8], abs=1e-5)

    def hf_err_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, json={"error": "loading"})

    async with httpx.AsyncClient(transport=httpx.MockTransport(hf_err_handler)) as client:
        hf = FashionSigLipHFEmbedder(api_key="test-key", client=client)
        with pytest.raises(ProviderError, match="HTTP 503"):
            await hf.embed(b"fake-png")
