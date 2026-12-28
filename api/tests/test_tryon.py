from __future__ import annotations

import base64
import json

import httpx
import pytest

from app.providers.adapters.gemini import GeminiTryOnProvider
from app.providers.interfaces import MalformedProviderOutputError, ProviderError

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
JPG = b"\xff\xd8\xff" + b"\x00" * 32


async def test_tryon_sends_garments_then_person_and_returns_image() -> None:
    seen = {}

    def handler(req: httpx.Request) -> httpx.Response:
        seen["url"] = str(req.url)
        seen["body"] = json.loads(req.content)
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [
            {"text": "here you go"},
            {"inlineData": {"mimeType": "image/jpeg", "data": base64.b64encode(JPG).decode()}},
        ]}}]})

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    res = await GeminiTryOnProvider(api_key="k", client=client).generate_tryon(PNG, [PNG], ["ivory chikankari kurta"])
    parts = seen["body"]["contents"][0]["parts"]
    images = [p for p in parts if "inline_data" in p]
    assert seen["url"].endswith("/models/gemini-nano-banana-3:generateContent")
    assert len(images) == 2 and parts[-1]["text"].startswith("Virtual try-on")
    assert any("ivory chikankari kurta" in p.get("text", "") for p in parts)
    assert seen["body"]["generationConfig"]["responseModalities"] == ["TEXT", "IMAGE"]
    assert res.value["image_bytes"] == JPG and res.value["mime_type"] == "image/jpeg"
    assert res.value["garment_count"] == 2


async def test_tryon_refusal_and_no_image() -> None:
    def refuse(req):
        return httpx.Response(200, json={"candidates": [{"finishReason": "IMAGE_SAFETY"}]})

    def empty(req):
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": "no"}]}}]})

    for handler, exc in ((refuse, ProviderError), (empty, MalformedProviderOutputError)):
        client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        with pytest.raises(exc):
            await GeminiTryOnProvider(api_key="k", client=client).generate_tryon(PNG, [PNG])


def test_tryon_endpoint_needs_consent_and_never_needs_storage() -> None:
    from fastapi.testclient import TestClient

    from app.main import app

    c = TestClient(app)
    person = base64.b64encode(PNG * 4).decode()
    body = {"person_image_b64": person, "garments": [{"description": "black blazer"}], "consent": False}
    assert c.post("/v1/tryon", json=body).status_code == 422
    body["consent"] = True
    res = c.post("/v1/tryon", json=body)
    assert res.status_code == 200 and res.json()["demo"] is True
    bad = {**body, "garments": [{}]}
    assert c.post("/v1/tryon", json=bad).status_code == 422
