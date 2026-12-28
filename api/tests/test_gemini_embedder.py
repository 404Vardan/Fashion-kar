from __future__ import annotations

import json

import httpx
import pytest

from app.engines.descriptor import garment_descriptor
from app.providers.adapters.gemini import GeminiEmbedder
from app.providers.interfaces import MalformedProviderOutputError, ProviderError
from app.schemas import GarmentAttributes


def _embedder(handler, **kw) -> GeminiEmbedder:
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return GeminiEmbedder(api_key="test-key", client=client, **kw)


async def test_text_request_and_normalised_vector() -> None:
    seen = {}

    def handler(req: httpx.Request) -> httpx.Response:
        seen["url"] = str(req.url)
        seen["key"] = req.headers.get("x-goog-api-key")
        seen["body"] = json.loads(req.content)
        return httpx.Response(200, json={"embedding": {"values": [3.0, 4.0]}})

    res = await _embedder(handler, dim=2).embed(b"kurta; colour: ivory")
    assert seen["url"].endswith("/models/gemini-embedding-2:embedContent")
    assert "key=" not in seen["url"] and seen["key"] == "test-key"
    assert seen["body"] == {"content": {"parts": [{"text": "kurta; colour: ivory"}]}, "output_dimensionality": 2}
    assert res.value == pytest.approx([0.6, 0.8])
    assert res.usage.provider == "gemini" and res.usage.unit_type == "text"


async def test_newer_envelope_and_image_bytes() -> None:
    def handler(req: httpx.Request) -> httpx.Response:
        part = json.loads(req.content)["content"]["parts"][0]
        assert part["inline_data"]["mime_type"] == "image/png"
        return httpx.Response(200, json={"embeddings": [{"values": [1.0, 0.0]}]})

    res = await _embedder(handler).embed(b"\x89PNG\r\n\x1a\n" + b"\x00" * 16)
    assert res.value == [1.0, 0.0] and res.usage.unit_type == "image"


async def test_errors() -> None:
    with pytest.raises(ProviderError) as e:
        await _embedder(lambda r: httpx.Response(429)).embed(b"x")
    assert e.value.retryable
    with pytest.raises(MalformedProviderOutputError):
        await _embedder(lambda r: httpx.Response(200, json={"embedding": {}})).embed(b"x")
    with pytest.raises(ProviderError) as e:
        await GeminiEmbedder(api_key="").embed(b"x")
    assert not e.value.retryable


def test_descriptor_is_shared_and_readable() -> None:
    attrs = GarmentAttributes.model_validate(
        {
            "slot": "top",
            "family": "indian",
            "category": "kurta",
            "primary_color": {"name": "ivory", "hex": "#F3EBDD"},
            "pattern": "solid",
            "material_guess": "cotton",
            "style_tags": ["indo_western"],
        }
    )
    text = garment_descriptor(attrs)
    assert text.startswith("kurta (indian top)")
    assert "colour: ivory #F3EBDD" in text and "fabric: cotton" in text and "style: indo western" in text

