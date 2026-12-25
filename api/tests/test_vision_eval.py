"""The real-photo evaluator pairs garments by slot/category (not list order) and scores colour by ΔE."""

from app.schemas import DetectedGarment, GarmentAttributes
from app.spikes.vision_eval import Tally, render_report, score_image


def _det(slot: str, category: str, family: str, hex_: str, pattern: str = "solid") -> DetectedGarment:
    attrs = GarmentAttributes(
        slot=slot, family=family, category=category,
        primary_color={"name": "x", "hex": hex_}, pattern=pattern,
    )
    return DetectedGarment(slot=slot, confidence=0.9, attributes=attrs)


def test_pairs_by_slot_and_category_not_order() -> None:
    row = {
        "image_file": "a.jpg",
        "garments": [
            {"slot": "top", "category": "kurta", "family": "indian", "color_hex": "#F2EADB", "pattern": "embroidered"},
            {"slot": "footwear", "category": "juttis", "family": "indian", "color_hex": "#C9A227", "pattern": "embroidered"},
        ],
    }
    # Detected in the opposite order, with an off-white that is close to the labelled ivory
    detected = [
        _det("footwear", "juttis", "indian", "#C49B2A", "embroidered"),
        _det("top", "kurta", "indian", "#F5EFE3", "embroidered"),
        _det("bag", "handbag", "universal", "#000000"),
    ]
    t = Tally()
    score_image(row, detected, t)
    assert (t.labelled, t.found, t.category, t.colour, t.pattern, t.extra) == (2, 2, 2, 2, 2, 1)


def test_wrong_colour_and_missed_garment_are_reported() -> None:
    row = {"image_file": "b.jpg", "garments": [
        {"slot": "top", "category": "shirt", "family": "western", "color_hex": "#1F3A93", "pattern": "solid"},
        {"slot": "bottom", "category": "jeans", "family": "western", "color_hex": "#2E4A7D", "pattern": "solid"},
    ]}
    t = Tally()
    score_image(row, [_det("top", "shirt", "western", "#C0392B")], t)
    assert (t.found, t.category, t.colour) == (1, 1, 0)
    assert any("missed jeans" in m for m in t.misses)
    assert "BELOW_BAR" in render_report(t, "fake", "fake", halted=False)
