"""S2 Embedding candidate adapters (Jina CLIP v2, Marqo FashionSigLIP) via pure httpx."""

from __future__ import annotations

import base64
import math
import os
from typing import Any

import httpx

from app.providers.adapters import estimate_image_cost
from app.providers.interfaces import (
    Embedder,
    MalformedProviderOutputError,
    ProviderError,
    ProviderResult,
    ProviderUsage,
)


def _normalize(vec: list[float]) -> list[float]:
    if not vec:
        raise MalformedProviderOutputError("Empty embedding vector")
    norm = math.sqrt(sum(x * x for x in vec)) or 1.0
    return [round(x / norm, 6) for x in vec]


class JinaClipEmbedder(Embedder):
    def __init__(
        self,
        api_key: str | None = None,
        model: str = "jina-clip-v2",
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self.api_key = api_key or os.getenv("JINA_API_KEY", "")
        self.model = model
        self._client = client

    async def embed(self, cutout_png: bytes) -> ProviderResult[list[float]]:
        if not self.api_key:
            raise ProviderError("MISSING_API_KEY", "JINA_API_KEY is not configured", retryable=False)
        b64 = base64.b64encode(cutout_png).decode("ascii")
        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=30.0)
        try:
            resp = await client.post(
                "https://api.jina.ai/v1/embeddings",
                headers={"Authorization": f"Bearer {self.api_key}"},
                json={"model": self.model, "input": [{"image": b64}]},
            )
        except httpx.TimeoutException as exc:
            raise ProviderError("PROVIDER_TIMEOUT", "Jina embed request timed out", retryable=True) from exc
        except httpx.HTTPError as exc:
            raise ProviderError("PROVIDER_HTTP_ERROR", str(exc), retryable=True) from exc
        finally:
            if owns_client:
                await client.aclose()

        if resp.status_code >= 400:
            raise ProviderError(
                f"JINA_HTTP_{resp.status_code}",
                f"Jina returned HTTP {resp.status_code}",
                retryable=resp.status_code in (429, 500, 502, 503, 504),
            )
        data: Any = resp.json()
        try:
            raw_vec = [float(x) for x in data["data"][0]["embedding"]]
        except (KeyError, IndexError, TypeError, ValueError) as exc:
            raise MalformedProviderOutputError("Unexpected Jina embeddings envelope") from exc

        return ProviderResult(
            value=_normalize(raw_vec),
            usage=ProviderUsage(
                provider="jina",
                model=self.model,
                unit_type="image",
                units=1.0,
                estimated_cost_usd=estimate_image_cost(self.model, 1),
            ),
        )


class FashionSigLipHFEmbedder(Embedder):
    def __init__(
        self,
        api_url: str | None = None,
        api_key: str | None = None,
        model: str = "Marqo/marqo-fashionSigLIP",
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self.api_url = api_url or os.getenv(
            "HF_FASHION_EMBED_URL",
            "https://api-inference.huggingface.co/pipeline/feature-extraction/Marqo/marqo-fashionSigLIP",
        )
        self.api_key = api_key or os.getenv("HF_API_KEY", "")
        self.model = model
        self._client = client

    async def embed(self, cutout_png: bytes) -> ProviderResult[list[float]]:
        if not self.api_key:
            raise ProviderError("MISSING_API_KEY", "HF_API_KEY is not configured", retryable=False)
        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=30.0)
        try:
            resp = await client.post(
                self.api_url,
                headers={"Authorization": f"Bearer {self.api_key}"},
                content=cutout_png,
            )
        except httpx.TimeoutException as exc:
            raise ProviderError("PROVIDER_TIMEOUT", "HF embed request timed out", retryable=True) from exc
        except httpx.HTTPError as exc:
            raise ProviderError("PROVIDER_HTTP_ERROR", str(exc), retryable=True) from exc
        finally:
            if owns_client:
                await client.aclose()

        if resp.status_code >= 400:
            raise ProviderError(
                f"HF_HTTP_{resp.status_code}",
                f"HF returned HTTP {resp.status_code}",
                retryable=resp.status_code in (429, 500, 502, 503, 504),
            )
        data: Any = resp.json()
        if isinstance(data, list) and data and isinstance(data[0], list):
            data = data[0]
        if not isinstance(data, list):
            raise MalformedProviderOutputError("Expected vector list from HF feature extraction")
        try:
            raw_vec = [float(x) for x in data]
        except (TypeError, ValueError) as exc:
            raise MalformedProviderOutputError("Non-numeric vector element from HF") from exc

        return ProviderResult(
            value=_normalize(raw_vec),
            usage=ProviderUsage(
                provider="huggingface",
                model=self.model,
                unit_type="image",
                units=1.0,
                estimated_cost_usd=estimate_image_cost(self.model, 1),
            ),
        )
