"""Pure-httpx candidate adapters for R0 Spikes S1 & S2 (zero vendor SDKs)."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.taxonomy import API_ROOT

PRICING_PATH: Path = API_ROOT / "config" / "provider_pricing.json"


@lru_cache(maxsize=1)
def load_provider_pricing() -> dict[str, dict[str, float]]:
    with PRICING_PATH.open("r", encoding="utf-8") as f:
        data: dict[str, Any] = json.load(f)
    return data["models"]


def estimate_token_cost(model: str, input_tokens: int, output_tokens: int) -> float:
    rates = load_provider_pricing().get(model, {})
    in_rate = float(rates.get("input_per_1m_usd", 0.0))
    out_rate = float(rates.get("output_per_1m_usd", 0.0))
    return round((input_tokens / 1_000_000.0) * in_rate + (output_tokens / 1_000_000.0) * out_rate, 6)


def estimate_image_cost(model: str, count: int = 1) -> float:
    rates = load_provider_pricing().get(model, {})
    return round(float(rates.get("per_image_usd", 0.0)) * count, 6)
