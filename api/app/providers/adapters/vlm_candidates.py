"""S1 VLM candidate adapters (Gemini, OpenAI, Anthropic) via pure httpx."""

from __future__ import annotations

import base64
import json
import os
from typing import Any

import httpx
from pydantic import ValidationError

from app.providers.adapters import estimate_token_cost
from app.providers.interfaces import (
    AttributeExtractor,
    Explainer,
    GarmentDetector,
    MalformedProviderOutputError,
    PROMPT_HYGIENE_PREAMBLE,
    ProviderError,
    ProviderResult,
    ProviderUsage,
    sanitize_untrusted_text,
)
from app.schemas import DetectedGarment, GarmentAttributes, OutfitScoreResponse


def _extract_json_payload(raw_text: str) -> Any:
    text = raw_text.strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if len(lines) >= 3:
            text = "\n".join(lines[1:-1]).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError as exc:
        raise MalformedProviderOutputError(f"Invalid JSON from VLM: {exc}") from exc


def _detect_prompt(hint: str) -> str:
    return (
        f"{PROMPT_HYGIENE_PREAMBLE}\n"
        f"Source hint: {sanitize_untrusted_text(hint, 40)}.\n"
        "Detect every visible garment and return JSON: "
        '{"garments": [{"slot": "top|bottom|one_piece|outer|footwear|bag|accessory", '
        '"bbox": [x1,y1,x2,y2], "confidence": 0..1, "attributes": { ...GarmentAttributes }}]}.'
    )


def _attr_prompt(slot_hint: str | None) -> str:
    return (
        f"{PROMPT_HYGIENE_PREAMBLE}\n"
        f"Slot hint: {slot_hint or 'auto'}.\n"
        "Return a single GarmentAttributes JSON object with slot, family (western|indian|universal), "
        "category, primary_color {name, hex}, pattern, fit, formality (0..4), style_tags, occasion_tags, "
        "season_tags, source='ai', confidence."
    )


def _parse_detected_list(payload: Any) -> list[DetectedGarment]:
    items = payload.get("garments") if isinstance(payload, dict) else payload
    if not isinstance(items, list):
        raise MalformedProviderOutputError("Expected 'garments' list from VLM")
    try:
        return [DetectedGarment.model_validate(item) for item in items]
    except ValidationError as exc:
        raise MalformedProviderOutputError(f"DetectedGarment validation failed: {exc}") from exc


def _parse_attributes(payload: Any) -> GarmentAttributes:
    if not isinstance(payload, dict):
        raise MalformedProviderOutputError("Expected JSON object for GarmentAttributes")
    try:
        return GarmentAttributes.model_validate(payload)
    except ValidationError as exc:
        raise MalformedProviderOutputError(f"GarmentAttributes validation failed: {exc}") from exc


class GeminiVLMAdapter(GarmentDetector, AttributeExtractor, Explainer):
    def __init__(
        self,
        api_key: str | None = None,
        model: str = "gemini-2.5-flash",
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self.api_key = api_key or os.getenv("GEMINI_API_KEY", "")
        self.model = model
        self._client = client

    async def _call(self, parts: list[dict[str, Any]], json_mode: bool = True) -> tuple[str, int, int]:
        if not self.api_key:
            raise ProviderError("MISSING_API_KEY", "GEMINI_API_KEY is not configured", retryable=False)
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{self.model}:generateContent"
        body: dict[str, Any] = {"contents": [{"parts": parts}]}
        if json_mode:
            body["generationConfig"] = {"responseMimeType": "application/json"}

        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=30.0)
        try:
            resp = await client.post(url, params={"key": self.api_key}, json=body)
        except httpx.TimeoutException as exc:
            raise ProviderError("PROVIDER_TIMEOUT", "Gemini request timed out", retryable=True) from exc
        except httpx.HTTPError as exc:
            raise ProviderError("PROVIDER_HTTP_ERROR", str(exc), retryable=True) from exc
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
        try:
            text = data["candidates"][0]["content"]["parts"][0]["text"]
        except (KeyError, IndexError, TypeError) as exc:
            raise MalformedProviderOutputError("Unexpected Gemini response envelope") from exc
        meta = data.get("usageMetadata", {})
        return text, int(meta.get("promptTokenCount", 0)), int(meta.get("candidatesTokenCount", 0))

    async def detect(self, image_bytes: bytes, hint: str = "other") -> ProviderResult[list[DetectedGarment]]:
        b64 = base64.b64encode(image_bytes).decode("ascii")
        text, in_tok, out_tok = await self._call(
            [
                {"text": _detect_prompt(hint)},
                {"inlineData": {"mimeType": "image/jpeg", "data": b64}},
            ]
        )
        parsed = _parse_detected_list(_extract_json_payload(text))
        return ProviderResult(
            value=parsed,
            usage=ProviderUsage(
                provider="gemini",
                model=self.model,
                unit_type="token",
                units=float(in_tok + out_tok),
                estimated_cost_usd=estimate_token_cost(self.model, in_tok, out_tok),
            ),
        )

    async def extract(self, cropped_png: bytes, slot_hint: str | None = None) -> ProviderResult[GarmentAttributes]:
        b64 = base64.b64encode(cropped_png).decode("ascii")
        text, in_tok, out_tok = await self._call(
            [
                {"text": _attr_prompt(slot_hint)},
                {"inlineData": {"mimeType": "image/png", "data": b64}},
            ]
        )
        parsed = _parse_attributes(_extract_json_payload(text))
        return ProviderResult(
            value=parsed,
            usage=ProviderUsage(
                provider="gemini",
                model=self.model,
                unit_type="token",
                units=float(in_tok + out_tok),
                estimated_cost_usd=estimate_token_cost(self.model, in_tok, out_tok),
            ),
        )

    async def explain_outfit(
        self, items_summary: list[str], score: OutfitScoreResponse, user_prompt: str | None = None
    ) -> ProviderResult[str]:
        prompt = (
            f"{PROMPT_HYGIENE_PREAMBLE}\n"
            f"Explain concisely in 2 sentences why this outfit ({', '.join(items_summary)}) "
            f"received label '{score.qualitative_label}' based on rules: {', '.join(score.fired_rules)}. "
            "Do NOT invent or change any numeric scores."
        )
        text, in_tok, out_tok = await self._call([{"text": prompt}], json_mode=False)
        return ProviderResult(
            value=text.strip(),
            usage=ProviderUsage(
                provider="gemini",
                model=self.model,
                unit_type="token",
                units=float(in_tok + out_tok),
                estimated_cost_usd=estimate_token_cost(self.model, in_tok, out_tok),
            ),
        )


class OpenAIVLMAdapter(GarmentDetector, AttributeExtractor, Explainer):
    def __init__(
        self,
        api_key: str | None = None,
        model: str = "gpt-4.1-mini",
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self.api_key = api_key or os.getenv("OPENAI_API_KEY", "")
        self.model = model
        self._client = client

    async def _call(self, messages: list[dict[str, Any]], json_mode: bool = True) -> tuple[str, int, int]:
        if not self.api_key:
            raise ProviderError("MISSING_API_KEY", "OPENAI_API_KEY is not configured", retryable=False)
        body: dict[str, Any] = {"model": self.model, "messages": messages}
        if json_mode:
            body["response_format"] = {"type": "json_object"}

        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=30.0)
        try:
            resp = await client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {self.api_key}"},
                json=body,
            )
        except httpx.TimeoutException as exc:
            raise ProviderError("PROVIDER_TIMEOUT", "OpenAI request timed out", retryable=True) from exc
        except httpx.HTTPError as exc:
            raise ProviderError("PROVIDER_HTTP_ERROR", str(exc), retryable=True) from exc
        finally:
            if owns_client:
                await client.aclose()

        if resp.status_code >= 400:
            raise ProviderError(
                f"OPENAI_HTTP_{resp.status_code}",
                f"OpenAI returned HTTP {resp.status_code}",
                retryable=resp.status_code in (429, 500, 502, 503, 504),
            )
        data = resp.json()
        try:
            text = data["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as exc:
            raise MalformedProviderOutputError("Unexpected OpenAI response envelope") from exc
        usage = data.get("usage", {})
        return text, int(usage.get("prompt_tokens", 0)), int(usage.get("completion_tokens", 0))

    async def detect(self, image_bytes: bytes, hint: str = "other") -> ProviderResult[list[DetectedGarment]]:
        b64 = base64.b64encode(image_bytes).decode("ascii")
        text, in_tok, out_tok = await self._call(
            [
                {"role": "system", "content": PROMPT_HYGIENE_PREAMBLE},
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": _detect_prompt(hint)},
                        {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}},
                    ],
                },
            ]
        )
        parsed = _parse_detected_list(_extract_json_payload(text))
        return ProviderResult(
            value=parsed,
            usage=ProviderUsage(
                provider="openai",
                model=self.model,
                unit_type="token",
                units=float(in_tok + out_tok),
                estimated_cost_usd=estimate_token_cost(self.model, in_tok, out_tok),
            ),
        )

    async def extract(self, cropped_png: bytes, slot_hint: str | None = None) -> ProviderResult[GarmentAttributes]:
        b64 = base64.b64encode(cropped_png).decode("ascii")
        text, in_tok, out_tok = await self._call(
            [
                {"role": "system", "content": PROMPT_HYGIENE_PREAMBLE},
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": _attr_prompt(slot_hint)},
                        {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}},
                    ],
                },
            ]
        )
        parsed = _parse_attributes(_extract_json_payload(text))
        return ProviderResult(
            value=parsed,
            usage=ProviderUsage(
                provider="openai",
                model=self.model,
                unit_type="token",
                units=float(in_tok + out_tok),
                estimated_cost_usd=estimate_token_cost(self.model, in_tok, out_tok),
            ),
        )

    async def explain_outfit(
        self, items_summary: list[str], score: OutfitScoreResponse, user_prompt: str | None = None
    ) -> ProviderResult[str]:
        text, in_tok, out_tok = await self._call(
            [
                {"role": "system", "content": PROMPT_HYGIENE_PREAMBLE},
                {
                    "role": "user",
                    "content": (
                        f"Explain concisely why {', '.join(items_summary)} received '{score.qualitative_label}' "
                        f"for rules {', '.join(score.fired_rules)}. Never alter scores."
                    ),
                },
            ],
            json_mode=False,
        )
        return ProviderResult(
            value=text.strip(),
            usage=ProviderUsage(
                provider="openai",
                model=self.model,
                unit_type="token",
                units=float(in_tok + out_tok),
                estimated_cost_usd=estimate_token_cost(self.model, in_tok, out_tok),
            ),
        )


class AnthropicVLMAdapter(GarmentDetector, AttributeExtractor, Explainer):
    def __init__(
        self,
        api_key: str | None = None,
        model: str = "claude-sonnet-4-5",
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self.api_key = api_key or os.getenv("ANTHROPIC_API_KEY", "")
        self.model = model
        self._client = client

    async def _call(self, content: list[dict[str, Any]]) -> tuple[str, int, int]:
        if not self.api_key:
            raise ProviderError("MISSING_API_KEY", "ANTHROPIC_API_KEY is not configured", retryable=False)

        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=30.0)
        try:
            resp = await client.post(
                "https://api.anthropic.com/v1/messages",
                headers={
                    "x-api-key": self.api_key,
                    "anthropic-version": "2023-06-01",
                },
                json={
                    "model": self.model,
                    "max_tokens": 1024,
                    "system": PROMPT_HYGIENE_PREAMBLE,
                    "messages": [{"role": "user", "content": content}],
                },
            )
        except httpx.TimeoutException as exc:
            raise ProviderError("PROVIDER_TIMEOUT", "Anthropic request timed out", retryable=True) from exc
        except httpx.HTTPError as exc:
            raise ProviderError("PROVIDER_HTTP_ERROR", str(exc), retryable=True) from exc
        finally:
            if owns_client:
                await client.aclose()

        if resp.status_code >= 400:
            raise ProviderError(
                f"ANTHROPIC_HTTP_{resp.status_code}",
                f"Anthropic returned HTTP {resp.status_code}",
                retryable=resp.status_code in (429, 500, 502, 503, 504),
            )
        data = resp.json()
        try:
            text = data["content"][0]["text"]
        except (KeyError, IndexError, TypeError) as exc:
            raise MalformedProviderOutputError("Unexpected Anthropic response envelope") from exc
        usage = data.get("usage", {})
        return text, int(usage.get("input_tokens", 0)), int(usage.get("output_tokens", 0))

    async def detect(self, image_bytes: bytes, hint: str = "other") -> ProviderResult[list[DetectedGarment]]:
        b64 = base64.b64encode(image_bytes).decode("ascii")
        text, in_tok, out_tok = await self._call(
            [
                {
                    "type": "image",
                    "source": {"type": "base64", "media_type": "image/jpeg", "data": b64},
                },
                {"type": "text", "text": _detect_prompt(hint)},
            ]
        )
        parsed = _parse_detected_list(_extract_json_payload(text))
        return ProviderResult(
            value=parsed,
            usage=ProviderUsage(
                provider="anthropic",
                model=self.model,
                unit_type="token",
                units=float(in_tok + out_tok),
                estimated_cost_usd=estimate_token_cost(self.model, in_tok, out_tok),
            ),
        )

    async def extract(self, cropped_png: bytes, slot_hint: str | None = None) -> ProviderResult[GarmentAttributes]:
        b64 = base64.b64encode(cropped_png).decode("ascii")
        text, in_tok, out_tok = await self._call(
            [
                {
                    "type": "image",
                    "source": {"type": "base64", "media_type": "image/png", "data": b64},
                },
                {"type": "text", "text": _attr_prompt(slot_hint)},
            ]
        )
        parsed = _parse_attributes(_extract_json_payload(text))
        return ProviderResult(
            value=parsed,
            usage=ProviderUsage(
                provider="anthropic",
                model=self.model,
                unit_type="token",
                units=float(in_tok + out_tok),
                estimated_cost_usd=estimate_token_cost(self.model, in_tok, out_tok),
            ),
        )

    async def explain_outfit(
        self, items_summary: list[str], score: OutfitScoreResponse, user_prompt: str | None = None
    ) -> ProviderResult[str]:
        text, in_tok, out_tok = await self._call(
            [
                {
                    "type": "text",
                    "text": (
                        f"Explain concisely why {', '.join(items_summary)} received '{score.qualitative_label}' "
                        f"for rules {', '.join(score.fired_rules)}. Never alter scores."
                    ),
                }
            ]
        )
        return ProviderResult(
            value=text.strip(),
            usage=ProviderUsage(
                provider="anthropic",
                model=self.model,
                unit_type="token",
                units=float(in_tok + out_tok),
                estimated_cost_usd=estimate_token_cost(self.model, in_tok, out_tok),
            ),
        )
