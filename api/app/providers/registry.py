"""Provider registry configured via environment (zero vendor SDKs in app code)."""

from __future__ import annotations

import os
from dataclasses import dataclass

from app.providers.adapters.background import build_background_remover
from app.providers.adapters.embedding_candidates import (
    FashionSigLipHFEmbedder,
    JinaClipEmbedder,
)
from app.providers.adapters.gemini import GeminiEmbedder, GeminiTryOnProvider, GeminiVisionProvider
from app.providers.adapters.segmentation_candidates import OpenSegmentationAdapter
from app.providers.adapters.vlm_candidates import (
    AnthropicVLMAdapter,
    GeminiVLMAdapter,
    OpenAIVLMAdapter,
)
from app.providers.fakes import (
    FakeAttributeExtractor,
    FakeBackgroundRemover,
    FakeEmbedder,
    FakeExplainer,
    FakeGarmentDetector,
    FakeTryOnProvider,
)
from app.providers.interfaces import (
    AttributeExtractor,
    BackgroundRemover,
    Embedder,
    Explainer,
    GarmentDetector,
    TryOnProvider,
)


@dataclass
class ProviderBundle:
    detector: GarmentDetector
    extractor: AttributeExtractor
    bg_remover: BackgroundRemover
    embedder: Embedder
    tryon: TryOnProvider
    explainer: Explainer


def build_s1_candidate(name: str) -> tuple[GarmentDetector, AttributeExtractor]:
    key = name.strip().lower()
    if key == "fake":
        return FakeGarmentDetector(), FakeAttributeExtractor()
    if key == "gemini_vlm":
        adapter = GeminiVLMAdapter()
        return adapter, adapter
    if key == "openai_vlm":
        adapter = OpenAIVLMAdapter()
        return adapter, adapter
    if key == "anthropic_vlm":
        adapter = AnthropicVLMAdapter()
        return adapter, adapter
    if key == "open_seg_hf":
        return OpenSegmentationAdapter(), FakeAttributeExtractor()
    raise ValueError(f"Unknown S1 candidate {name!r}")


def build_s2_embedder(name: str) -> Embedder:
    key = name.strip().lower()
    if key == "fake":
        return FakeEmbedder()
    if key == "jina_clip_v2":
        return JinaClipEmbedder()
    if key == "fashion_siglip_hf":
        return FashionSigLipHFEmbedder()
    raise ValueError(f"Unknown S2 embedder {name!r}")


def get_providers(mode: str | None = None) -> ProviderBundle:
    selected = (mode or os.getenv("FASHION_TWIN_PROVIDER_MODE", "fake")).lower()
    if selected == "fake":
        return ProviderBundle(
            detector=FakeGarmentDetector(),
            extractor=FakeAttributeExtractor(),
            bg_remover=FakeBackgroundRemover(),
            embedder=FakeEmbedder(),
            tryon=FakeTryOnProvider(),
            explainer=FakeExplainer(),
        )
    if selected == "gemini":
        # Real garment recognition, explanations, embeddings and try-on, all on one Gemini key.
        # Background removal runs locally (ONNX) where the model is installed, else passes through.
        vision = GeminiVisionProvider()
        return ProviderBundle(
            detector=vision,
            extractor=vision,
            bg_remover=build_background_remover(),
            embedder=GeminiEmbedder(),
            tryon=GeminiTryOnProvider(),
            explainer=vision,
        )
    raise ValueError(
        f"Provider mode {selected!r} is not configured. Use 'fake' or 'gemini'."
    )
