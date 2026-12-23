"""Single-source-of-truth taxonomy and config loaders."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
API_ROOT = Path(__file__).resolve().parents[1]
TAXONOMY_PATH = REPO_ROOT / "taxonomy" / "taxonomy.json"
SCORING_CONFIG_PATH = API_ROOT / "config" / "scoring.json"
QUOTAS_CONFIG_PATH = API_ROOT / "config" / "quotas.json"
FORMALITY_CONFIG_PATH = API_ROOT / "config" / "formality_defaults.json"


@lru_cache(maxsize=1)
def load_taxonomy() -> dict[str, Any]:
    with TAXONOMY_PATH.open("r", encoding="utf-8") as f:
        return json.load(f)


@lru_cache(maxsize=1)
def load_scoring_config() -> dict[str, Any]:
    with SCORING_CONFIG_PATH.open("r", encoding="utf-8") as f:
        return json.load(f)


@lru_cache(maxsize=1)
def load_quotas_config() -> dict[str, Any]:
    with QUOTAS_CONFIG_PATH.open("r", encoding="utf-8") as f:
        return json.load(f)


@lru_cache(maxsize=1)
def load_formality_defaults() -> dict[str, Any]:
    with FORMALITY_CONFIG_PATH.open("r", encoding="utf-8") as f:
        return json.load(f)


def resolve_default_formality(category: str, subcategory: str | None = None) -> int:
    cfg = load_formality_defaults()
    cat_entry = cfg.get("categories", {}).get(category, {})
    if subcategory and subcategory in cat_entry.get("subcategories", {}):
        return int(cat_entry["subcategories"][subcategory])
    if "default" in cat_entry:
        return int(cat_entry["default"])
    return int(cfg.get("fallback_formality", 2))


def category_map() -> dict[str, dict[str, Any]]:
    taxonomy = load_taxonomy()
    return {c["id"]: c for c in taxonomy["categories"]}
