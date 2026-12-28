"""Typed Pydantic contracts for Fashion Twin R1 API, engines, and providers."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, Field, field_validator, model_validator

from app.taxonomy import load_taxonomy, resolve_default_formality


Slot = Literal["top", "bottom", "one_piece", "outer", "footwear", "bag", "accessory"]
Family = Literal["western", "indian", "universal"]
Pattern = Literal["solid", "stripe", "check", "floral", "print", "embroidered", "other"]
Fit = Literal["slim", "regular", "relaxed", "oversized", "unknown"]
Sleeve = Literal["sleeveless", "short", "three_quarter", "full", "unknown"]
Length = Literal["cropped", "regular", "midi", "maxi", "ankle", "full", "unknown"]
SourceType = Literal["ai", "user"]
MatchLabel = Literal["exact", "close", "substitute", "missing"]
JobStatus = Literal["queued", "running", "succeeded", "failed", "cancelled"]


class ColorValue(BaseModel):
    name: str
    hex: str = Field(pattern=r"^#[0-9A-Fa-f]{6}$")


class GarmentAttributes(BaseModel):
    slot: Slot
    family: Family
    category: str
    subcategory: str | None = None
    primary_color: ColorValue
    secondary_colors: list[ColorValue] = Field(default_factory=list)
    pattern: Pattern = "solid"
    material_guess: str | None = None
    fit: Fit = "unknown"
    sleeve: Sleeve | None = None
    length: Length | None = None
    formality: int = Field(default=2, ge=0, le=4)
    style_tags: list[str] = Field(default_factory=list)
    occasion_tags: list[str] = Field(default_factory=list)
    season_tags: list[str] = Field(default_factory=lambda: ["all"])
    brand_guess: str | None = None
    source: SourceType = "ai"
    confidence: dict[str, float] = Field(default_factory=dict)

    @model_validator(mode="before")
    @classmethod
    def apply_default_formality(cls, data: Any) -> Any:
        if isinstance(data, dict) and data.get("formality") is None:
            cat = str(data.get("category", ""))
            sub = data.get("subcategory")
            data = {**data, "formality": resolve_default_formality(cat, str(sub) if sub else None)}
        return data

    @field_validator("style_tags")
    @classmethod
    def check_style_tags(cls, v: list[str]) -> list[str]:
        allowed = set(load_taxonomy()["style_tags"])
        bad = [t for t in v if t not in allowed]
        if bad:
            raise ValueError(f"Invalid style_tags {bad}; must come from taxonomy.style_tags")
        return v

    @field_validator("occasion_tags")
    @classmethod
    def check_occasion_tags(cls, v: list[str]) -> list[str]:
        allowed = set(load_taxonomy()["occasion_tags"])
        bad = [t for t in v if t not in allowed]
        if bad:
            raise ValueError(f"Invalid occasion_tags {bad}; must come from taxonomy.occasion_tags")
        return v

    @field_validator("confidence")
    @classmethod
    def check_confidence_bounds(cls, v: dict[str, float]) -> dict[str, float]:
        for k, val in v.items():
            if not (0.0 <= val <= 1.0):
                raise ValueError(f"confidence[{k!r}] must be in [0, 1], got {val}")
        return v


class WardrobeItem(BaseModel):
    id: str
    user_id: str
    set_id: str | None = None
    attributes: GarmentAttributes
    field_sources: dict[str, SourceType] = Field(default_factory=dict)
    cutout_url: str | None = None
    embedding: list[float] | None = None
    status: Literal["pending", "ready", "failed"] = "ready"


class DetectedGarment(BaseModel):
    id: str | None = None
    slot: Slot
    bbox: list[float] | None = Field(default=None, description="[x1, y1, x2, y2] normalized 0..1")
    confidence: float = Field(ge=0.0, le=1.0)
    attributes: GarmentAttributes | None = None
    embedding: list[float] | None = None


class GarmentAnalyzeRequest(BaseModel):
    image_ids: list[str] = Field(min_length=1, max_length=10)
    idempotency_key: str | None = None


class InspirationCreateRequest(BaseModel):
    image_id: str
    source_hint: Literal["pinterest", "instagram", "tiktok", "other"] = "pinterest"
    idempotency_key: str | None = None


class JobAcceptedResponse(BaseModel):
    job_id: str
    status: JobStatus
    idempotency_key: str


class JobStatusResponse(BaseModel):
    id: str
    job_type: Literal["garment_analyze", "inspiration_recreate", "delete_data"]
    status: JobStatus
    progress: int = Field(ge=0, le=100)
    result: dict[str, Any] | None = None
    error_code: str | None = None
    error_message: str | None = None
    retry_count: int = Field(default=0, ge=0, le=3)
    created_at: datetime
    updated_at: datetime


class OutfitScoreContext(BaseModel):
    occasion: str | None = "casual"
    temperature_c: float | None = None
    raining: bool = False
    personal_adjustment: float = Field(default=0.0, ge=-10.0, le=10.0)


class OutfitScoreRequest(BaseModel):
    item_ids: list[str] = Field(min_length=1, max_length=10)
    context: OutfitScoreContext = Field(default_factory=OutfitScoreContext)
    include_explanation: bool = True


class DimensionScore(BaseModel):
    dimension: str
    score: float = Field(ge=0.0, le=100.0)
    weight: float = Field(ge=0.0, le=1.0)
    note: str


class OutfitScoreResponse(BaseModel):
    total_score: float = Field(ge=0.0, le=100.0)
    qualitative_label: str
    dimensions: list[DimensionScore]
    personal_adjustment: float = Field(ge=-10.0, le=10.0)
    fired_rules: list[str]
    explanation: str | None = None


class MatchCandidate(BaseModel):
    wardrobe_item_id: str | None = None
    label: MatchLabel
    score: float = Field(ge=0.0, le=1.0)
    score_components: dict[str, float] = Field(default_factory=dict)
    reason: str
    cutout_url: str | None = None
    category: str | None = None
    primary_color: ColorValue | None = None


class DetectedGarmentResult(BaseModel):
    extracted_garment_id: str
    slot: Slot
    family: Family
    confidence: float
    attributes: GarmentAttributes
    best_match: MatchCandidate
    alternatives: list[MatchCandidate] = Field(default_factory=list)


class MissingPieceDescription(BaseModel):
    slot: Slot
    family: Family
    category: str
    primary_color: ColorValue
    pattern: Pattern
    fit: Fit
    description: str


class RecreateOption(BaseModel):
    option: Literal["A", "B", "C"]
    title: str
    summary: str
    items: list[MatchCandidate] = Field(default_factory=list)
    missing_pieces: list[MissingPieceDescription] = Field(default_factory=list)
    outfit_score: OutfitScoreResponse | None = None


class InspirationResultResponse(BaseModel):
    inspiration_id: str
    status: Literal["pending", "ready", "failed"]
    detected_garments: list[DetectedGarmentResult]
    options: list[RecreateOption]


class StylistSuggestRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=500)
    occasion: str | None = None
    temperature_c: float | None = None
    raining: bool = False


class StylistOutfitCard(BaseModel):
    title: str
    item_ids: list[str]
    items_summary: list[str]
    score: OutfitScoreResponse
    explanation: str


class StylistSuggestResponse(BaseModel):
    reply: str
    outfits: list[StylistOutfitCard]


class TryOnGarment(BaseModel):
    """One garment to try on: a photo (base64, ideally the closet cutout) and/or a description."""

    image_b64: str | None = Field(default=None, max_length=3_000_000)
    description: str | None = Field(default=None, max_length=300)

    @model_validator(mode="after")
    def needs_something(self) -> TryOnGarment:
        if not (self.image_b64 or (self.description or "").strip()):
            raise ValueError("Each garment needs an image or a description")
        return self


class TryOnRequest(BaseModel):
    # Resized in the browser first; the whole request has to fit a 4.5 MB serverless body
    person_image_b64: str = Field(min_length=100, max_length=3_000_000)
    garments: list[TryOnGarment] = Field(min_length=1, max_length=3)
    consent: bool = Field(description="The user agreed to send their photo for this one render")


class TryOnResponse(BaseModel):
    image_b64: str
    mime_type: str
    model: str
    demo: bool = Field(description="True when no real try-on model is configured")


class DeleteDataRequest(BaseModel):
    scope: Literal["photos", "fashion_twin", "account"] = "photos"
    item_ids: list[str] | None = None


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    provider_mode: str
    taxonomy_version: str
