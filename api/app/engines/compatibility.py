"""Deterministic 7-dimension Outfit Compatibility Engine (Decisions section 7, WO-B.5)."""

from __future__ import annotations

from collections import Counter

from app.engines.color import palette_harmony_score
from app.schemas import DimensionScore, OutfitScoreContext, OutfitScoreResponse, WardrobeItem
from app.taxonomy import load_scoring_config, load_taxonomy


class InvalidSlotCombinationError(ValueError):
    """Raised when an outfit violates config-driven slot-combination rules (D-018.3)."""


def _matches_set_template_exception(
    items: list[WardrobeItem],
    template_ids: list[str],
) -> str | None:
    templates = {t["id"]: t for t in load_taxonomy().get("set_templates", [])}
    one_pieces = [i for i in items if i.attributes.slot == "one_piece"]
    tops = [i for i in items if i.attributes.slot == "top"]
    bottoms = [i for i in items if i.attributes.slot == "bottom"]

    for tid in template_ids:
        tpl = templates.get(tid)
        if not tpl:
            continue
        req = tpl.get("required_slots", [])
        if tid == "saree_set" and len(one_pieces) == 1 and len(tops) == 1 and not bottoms:
            op_req = next((r for r in req if r.get("slot") == "one_piece"), {})
            top_req = next((r for r in req if r.get("slot") == "top"), {})
            if (
                one_pieces[0].attributes.category == op_req.get("category")
                and tops[0].attributes.category == top_req.get("category")
                and tops[0].attributes.subcategory in (None, top_req.get("subcategory"))
            ):
                return tid
    return None


def validate_slot_combination(items: list[WardrobeItem]) -> list[str]:
    """Validate outfit slot rules from scoring.json; return any fired slot rules."""
    if not items:
        raise InvalidSlotCombinationError("Outfit must contain at least one item.")

    slot_rules = load_scoring_config()["slot_rules"]
    max_per_slot: dict[str, int | None] = slot_rules["max_per_slot"]
    counts = Counter(i.attributes.slot for i in items)
    fired: list[str] = []

    for slot, count in counts.items():
        limit = max_per_slot.get(slot)
        if limit is not None and count > limit:
            raise InvalidSlotCombinationError(
                f"Slot {slot!r} allows at most {limit} item(s), got {count}."
            )

    has_one_piece = counts.get("one_piece", 0) > 0
    excluded = set(slot_rules.get("one_piece_excludes_slots", ["top", "bottom"]))
    conflicting = [s for s in excluded if counts.get(s, 0) > 0]

    if has_one_piece and conflicting:
        matched_tpl = _matches_set_template_exception(
            items,
            list(slot_rules.get("one_piece_exceptions_from_set_templates", [])),
        )
        if matched_tpl:
            fired.append(f"slot:set_template_exception:{matched_tpl}")
        else:
            raise InvalidSlotCombinationError(
                f"one_piece cannot combine with {conflicting} except via an approved set template."
            )

    return fired


def _qualitative_label(score: float, bands: list[dict]) -> str:
    for band in sorted(bands, key=lambda b: b["min_score"], reverse=True):
        if score >= band["min_score"]:
            return str(band["label"])
    return "Needs a tweak"


def score_outfit(items: list[WardrobeItem], context: OutfitScoreContext) -> OutfitScoreResponse:
    """Evaluate an outfit deterministically across the 7 locked dimensions."""
    cfg_all = load_scoring_config()
    cfg = cfg_all["compatibility"]
    slot_rules = cfg_all["slot_rules"]
    weights: dict[str, float] = cfg["weights"]
    fired_rules: list[str] = validate_slot_combination(items)

    core_items = [i for i in items if i.attributes.slot not in ("accessory", "bag")]
    acc_items = [i for i in items if i.attributes.slot in ("accessory", "bag")]
    eval_items = core_items or items

    # 1. Color (0.25)
    colors = [i.attributes.primary_color.hex for i in eval_items]
    color_score, color_rule = palette_harmony_score(colors)
    fired_rules.append(f"color:{color_rule}")

    # 2. Style & Formality (0.20)
    formalities = [i.attributes.formality for i in eval_items]
    spread = max(formalities) - min(formalities) if formalities else 0
    if spread == 0:
        style_score = 95.0
        fired_rules.append("style:aligned_formality")
    elif spread == 1:
        style_score = 86.0
        fired_rules.append("style:adjacent_formality")
    elif spread == 2:
        style_score = 68.0
        fired_rules.append("style:mixed_formality")
    else:
        style_score = 45.0
        fired_rules.append("style:formality_clash")

    families = {i.attributes.family for i in eval_items if i.attributes.family != "universal"}
    if len(families) > 1:
        # Indian + Western fusion (e.g. kurta + jeans or blazer + saree) is valid but checked
        style_score = max(55.0, style_score - 6.0)
        fired_rules.append("style:indo_western_fusion")

    set_ids = [i.set_id for i in eval_items if i.set_id]
    if len(set_ids) >= 2 and len(set(set_ids)) == 1:
        style_score = min(100.0, style_score + 5.0)
        fired_rules.append("style:matching_indian_set")

    # 3. Silhouette & Fit (0.15)
    tops = [i for i in eval_items if i.attributes.slot == "top"]
    bottoms = [i for i in eval_items if i.attributes.slot == "bottom"]
    one_pieces = [i for i in eval_items if i.attributes.slot == "one_piece"]

    if one_pieces:
        fit_score = 92.0
        fired_rules.append("silhouette:one_piece_anchor")
    elif tops and bottoms:
        t_fit = tops[0].attributes.fit
        b_fit = bottoms[0].attributes.fit
        if t_fit in ("oversized", "relaxed") and b_fit in ("slim", "regular", "relaxed"):
            fit_score = 92.0
            fired_rules.append("silhouette:balanced_top_bottom_proportion")
        elif t_fit == "oversized" and b_fit == "oversized":
            fit_score = 74.0
            fired_rules.append("silhouette:double_oversized")
        else:
            fit_score = 85.0
            fired_rules.append("silhouette:standard_proportion")
    else:
        fit_score = 76.0
        fired_rules.append("silhouette:partial_outfit")

    # 4. Occasion (0.15)
    target_occ = (context.occasion or "casual").lower()
    occ_matches = sum(1 for i in eval_items if target_occ in [o.lower() for o in i.attributes.occasion_tags])
    occ_ratio = occ_matches / max(len(eval_items), 1)
    occ_score = 55.0 + 40.0 * occ_ratio
    fired_rules.append(f"occasion:{target_occ}_match_{int(occ_ratio * 100)}pct")

    # 5. Pattern (0.10) — one-statement-piece rule
    non_solid = [i for i in eval_items if i.attributes.pattern != "solid"]
    if len(non_solid) <= 1:
        pattern_score = 94.0
        fired_rules.append("pattern:single_or_zero_statement_piece")
    elif len(non_solid) == 2 and {i.attributes.pattern for i in non_solid} == {"embroidered"}:
        pattern_score = 84.0
        fired_rules.append("pattern:coordinated_indian_embroidery")
    else:
        pattern_score = 52.0
        fired_rules.append("pattern:multiple_competing_patterns")

    # 6. Footwear (0.10) — required for occasions other than workout_at_home; absence lowers dimension without blocking
    footwear = [i for i in eval_items if i.attributes.slot == "footwear"]
    if not footwear:
        optional_occs = {o.lower() for o in slot_rules.get("footwear_optional_occasions", [])}
        if target_occ in optional_occs:
            footwear_score = float(slot_rules.get("optional_missing_footwear_score", 88.0))
            fired_rules.append("footwear:optional_for_workout_at_home")
        else:
            footwear_score = float(slot_rules.get("missing_footwear_score", 45.0))
            fired_rules.append("footwear:missing_required_footwear")
    else:
        fw_form = footwear[0].attributes.formality
        non_fw_forms = [i.attributes.formality for i in eval_items if i.attributes.slot != "footwear"]
        avg_form = sum(non_fw_forms) / len(non_fw_forms) if non_fw_forms else fw_form
        gap = abs(fw_form - avg_form)
        if gap <= 1.0:
            footwear_score = 92.0
            fired_rules.append("footwear:formality_aligned")
        elif gap <= 2.0:
            footwear_score = 70.0
            fired_rules.append("footwear:slight_formality_gap")
        else:
            footwear_score = 45.0
            fired_rules.append("footwear:formality_mismatch")

    # 7. Weather (0.05)
    weather_score = 88.0
    if context.temperature_c is not None:
        if context.temperature_c >= 30.0:
            has_heavy = any(i.attributes.slot == "outer" or "winter" in i.attributes.season_tags for i in eval_items)
            if has_heavy:
                weather_score = 45.0
                fired_rules.append("weather:too_heavy_for_heat")
            else:
                weather_score = 94.0
                fired_rules.append("weather:breathable_for_heat")
        elif context.temperature_c <= 15.0:
            has_layer = any(i.attributes.slot == "outer" or "winter" in i.attributes.season_tags for i in eval_items)
            weather_score = 95.0 if has_layer else 60.0
            fired_rules.append("weather:layering_for_cool" if has_layer else "weather:needs_outer_layer")
    if context.raining:
        has_monsoon_risk = any(i.attributes.category in ("saree", "lehenga_skirt", "suede") for i in eval_items)
        if has_monsoon_risk:
            weather_score = min(weather_score, 55.0)
            fired_rules.append("weather:monsoon_hem_caution")

    dims = [
        DimensionScore(dimension="color", score=round(color_score, 1), weight=weights["color"], note=color_rule.replace("_", " ")),
        DimensionScore(dimension="style_formality", score=round(style_score, 1), weight=weights["style_formality"], note="formality & family balance"),
        DimensionScore(dimension="silhouette_fit", score=round(fit_score, 1), weight=weights["silhouette_fit"], note="proportion balance"),
        DimensionScore(dimension="occasion", score=round(occ_score, 1), weight=weights["occasion"], note=f"suitability for {target_occ}"),
        DimensionScore(dimension="pattern", score=round(pattern_score, 1), weight=weights["pattern"], note="pattern balance"),
        DimensionScore(dimension="footwear", score=round(footwear_score, 1), weight=weights["footwear"], note="footwear alignment"),
        DimensionScore(dimension="weather", score=round(weather_score, 1), weight=weights["weather"], note="climate suitability"),
    ]

    base_total = sum(d.score * d.weight for d in dims)

    # Accessories add bonus only, never lower score (Decisions section 7)
    acc_bonus = min(float(cfg["accessory_max_bonus"]), len(acc_items) * 2.5) if acc_items else 0.0
    if acc_bonus > 0:
        fired_rules.append("accessory:bonus_applied")

    min_adj, max_adj = cfg["personal_adjustment_bounds"]
    clamped_adj = max(float(min_adj), min(float(max_adj), float(context.personal_adjustment)))
    final_score = max(0.0, min(100.0, round(base_total + acc_bonus + clamped_adj, 1)))

    return OutfitScoreResponse(
        total_score=final_score,
        qualitative_label=_qualitative_label(final_score, cfg["qualitative_labels"]),
        dimensions=dims,
        personal_adjustment=clamped_adj,
        fired_rules=fired_rules,
    )
