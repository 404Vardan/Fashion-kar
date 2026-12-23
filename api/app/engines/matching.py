"""Hybrid Matching Engine (Decisions section 6, WO-B.6)."""

from __future__ import annotations

import math

from app.engines.color import color_closeness, delta_e_2000
from app.engines.compatibility import InvalidSlotCombinationError, score_outfit
from app.schemas import (
    DetectedGarment,
    DetectedGarmentResult,
    MatchCandidate,
    MatchLabel,
    MissingPieceDescription,
    OutfitScoreContext,
    OutfitScoreResponse,
    RecreateOption,
    WardrobeItem,
)
from app.taxonomy import load_scoring_config


def cosine_similarity(vec_a: list[float] | None, vec_b: list[float] | None) -> float:
    if not vec_a or not vec_b or len(vec_a) != len(vec_b):
        return 0.5
    dot = sum(a * b for a, b in zip(vec_a, vec_b))
    na = math.sqrt(sum(a * a for a in vec_a))
    nb = math.sqrt(sum(b * b for b in vec_b))
    if na == 0.0 or nb == 0.0:
        return 0.0
    # Map [-1, 1] -> [0, 1]
    raw = dot / (na * nb)
    return max(0.0, min(1.0, (raw + 1.0) / 2.0))


def _classify_label(score: float, thresholds: dict[str, float]) -> MatchLabel:
    if score >= thresholds["exact"]:
        return "exact"
    if score >= thresholds["close"]:
        return "close"
    if score >= thresholds["substitute"]:
        return "substitute"
    return "missing"


def _build_reason(
    target: DetectedGarment,
    candidate: WardrobeItem,
    de: float,
    emb_sim: float,
) -> str:
    t_attr = target.attributes
    c_attr = candidate.attributes
    assert t_attr is not None

    parts: list[str] = []
    if de < 10.0:
        parts.append("near-identical colour")
    elif de < 22.0:
        parts.append("same colour family")
    else:
        parts.append(f"{c_attr.primary_color.name} tone")

    if c_attr.category == t_attr.category:
        parts.append(f"matching {c_attr.category}")
    else:
        parts.append(f"compatible {c_attr.slot} ({c_attr.category})")

    if c_attr.fit != t_attr.fit and c_attr.fit != "unknown":
        parts.append(f"{c_attr.fit} fit")
    elif emb_sim >= 0.85:
        parts.append("strong visual match")

    return ", ".join(parts)


def match_detected_garments(
    detected: list[DetectedGarment],
    wardrobe: list[WardrobeItem],
    weights_override: dict[str, float] | None = None,
) -> tuple[list[DetectedGarmentResult], list[RecreateOption]]:
    """Match detected garments against user's wardrobe and build Options A, B, and C."""
    cfg = load_scoring_config()["matching"]
    weights = weights_override or cfg["weights"]
    thresholds = cfg["thresholds"]
    max_de = float(cfg["delta_e_2000_max"])

    results: list[DetectedGarmentResult] = []
    exact_or_close_items: list[tuple[WardrobeItem, MatchCandidate]] = []
    alternative_pool: list[tuple[WardrobeItem, MatchCandidate]] = []
    missing_pieces: list[MissingPieceDescription] = []

    if not detected:
        return [], [
            RecreateOption(
                option="A",
                title="Exact Recreation",
                summary="No garments detected in this screenshot.",
                items=[],
                outfit_score=None,
            ),
            RecreateOption(
                option="B",
                title="Alternative Recreation",
                summary="Add more wardrobe items to unlock alternative combinations.",
                items=[],
                outfit_score=None,
            ),
            RecreateOption(
                option="C",
                title="Shop the Missing Pieces",
                summary="No missing pieces identified.",
                missing_pieces=[],
            ),
        ]

    # Pre-compute base compatibility & set_id coverage across detected slots (Decisions 5.4 / D-018.2)
    set_slot_hits: dict[str, set[int]] = {}
    pre_scored: dict[int, list[tuple[float, WardrobeItem, MatchCandidate, float, float]]] = {}

    for idx, det in enumerate(detected):
        if det.attributes is None:
            continue
        t_attr = det.attributes

        # 1. Hard filter by slot (and family when non-universal)
        eligible = [
            item
            for item in wardrobe
            if item.status == "ready"
            and item.attributes.slot == t_attr.slot
            and (
                t_attr.family == "universal"
                or item.attributes.family == "universal"
                or item.attributes.family == t_attr.family
            )
        ]

        candidates_for_det: list[tuple[float, WardrobeItem, MatchCandidate, float, float]] = []
        for item in eligible:
            c_attr = item.attributes
            emb_sim = cosine_similarity(det.embedding, item.embedding)
            de = delta_e_2000(t_attr.primary_color.hex, c_attr.primary_color.hex)
            col_sim = color_closeness(t_attr.primary_color.hex, c_attr.primary_color.hex, max_de)
            pat_sim = 1.0 if c_attr.pattern == t_attr.pattern else 0.35

            fit_match = 1.0 if c_attr.fit == t_attr.fit else 0.5
            t_styles = set(t_attr.style_tags)
            c_styles = set(c_attr.style_tags)
            style_overlap = (
                len(t_styles & c_styles) / max(len(t_styles | c_styles), 1)
                if (t_styles or c_styles)
                else 0.5
            )
            fit_style_sim = 0.5 * fit_match + 0.5 * style_overlap

            total = (
                weights["embedding"] * emb_sim
                + weights["color"] * col_sim
                + weights["pattern"] * pat_sim
                + weights["fit_style"] * fit_style_sim
            )
            total = round(max(0.0, min(1.0, total)), 4)
            label = _classify_label(total, thresholds)
            reason = _build_reason(det, item, de, emb_sim)

            if item.set_id and total >= thresholds["substitute"]:
                set_slot_hits.setdefault(item.set_id, set()).add(idx)

            cand = MatchCandidate(
                wardrobe_item_id=item.id,
                label=label,
                score=total,
                score_components={
                    "embedding": round(emb_sim, 3),
                    "color": round(col_sim, 3),
                    "pattern": round(pat_sim, 3),
                    "fit_style": round(fit_style_sim, 3),
                },
                reason=reason,
                cutout_url=item.cutout_url,
                category=c_attr.category,
                primary_color=c_attr.primary_color,
            )
            candidates_for_det.append((total, item, cand, de, emb_sim))

        pre_scored[idx] = candidates_for_det

    coordinated_sets = {sid for sid, slots in set_slot_hits.items() if len(slots) >= 2}

    for idx, det in enumerate(detected):
        if det.attributes is None:
            continue
        t_attr = det.attributes

        scored: list[tuple[float, WardrobeItem, MatchCandidate]] = []
        for base_total, item, cand, _de, _emb_sim in pre_scored.get(idx, []):
            final_total = base_total
            final_cand = cand
            if item.set_id and item.set_id in coordinated_sets:
                final_total = round(min(1.0, base_total + 0.04), 4)
                final_label = _classify_label(final_total, thresholds)
                final_cand = cand.model_copy(
                    update={
                        "score": final_total,
                        "label": final_label,
                        "reason": f"{cand.reason}, coordinated set piece",
                    }
                )
            scored.append((final_total, item, final_cand))

        scored.sort(key=lambda x: (-x[0], x[1].id))

        if scored:
            best_score, best_item, best_cand = scored[0]
            alts = [c for _, _, c in scored[1:4]]
            if best_cand.label in ("exact", "close"):
                exact_or_close_items.append((best_item, best_cand))
                # Pick a distinct second-best for Option B when available
                if len(scored) > 1:
                    alternative_pool.append((scored[1][1], scored[1][2]))
                else:
                    alternative_pool.append((best_item, best_cand))
            elif best_cand.label == "substitute":
                alternative_pool.append((best_item, best_cand))
                missing_pieces.append(
                    MissingPieceDescription(
                        slot=t_attr.slot,
                        family=t_attr.family,
                        category=t_attr.category,
                        primary_color=t_attr.primary_color,
                        pattern=t_attr.pattern,
                        fit=t_attr.fit,
                        description=f"{t_attr.primary_color.name} {t_attr.fit} {t_attr.category} ({t_attr.pattern})",
                    )
                )
            else:
                missing_pieces.append(
                    MissingPieceDescription(
                        slot=t_attr.slot,
                        family=t_attr.family,
                        category=t_attr.category,
                        primary_color=t_attr.primary_color,
                        pattern=t_attr.pattern,
                        fit=t_attr.fit,
                        description=f"{t_attr.primary_color.name} {t_attr.fit} {t_attr.category} ({t_attr.pattern})",
                    )
                )
        else:
            best_cand = MatchCandidate(
                wardrobe_item_id=None,
                label="missing",
                score=0.0,
                score_components={},
                reason=f"No {t_attr.slot} in your wardrobe yet",
                category=t_attr.category,
                primary_color=t_attr.primary_color,
            )
            alts = []
            missing_pieces.append(
                MissingPieceDescription(
                    slot=t_attr.slot,
                    family=t_attr.family,
                    category=t_attr.category,
                    primary_color=t_attr.primary_color,
                    pattern=t_attr.pattern,
                    fit=t_attr.fit,
                    description=f"{t_attr.primary_color.name} {t_attr.fit} {t_attr.category} ({t_attr.pattern})",
                )
            )

        results.append(
            DetectedGarmentResult(
                extracted_garment_id=det.id or f"det-{idx + 1}",
                slot=t_attr.slot,
                family=t_attr.family,
                confidence=det.confidence,
                attributes=t_attr,
                best_match=best_cand,
                alternatives=alts,
            )
        )

    occ = detected[0].attributes.occasion_tags[0] if (detected and detected[0].attributes and detected[0].attributes.occasion_tags) else "casual"
    ctx = OutfitScoreContext(occasion=occ)

    def _safe_score(
        pool: list[tuple[WardrobeItem, MatchCandidate]],
        expand_sets: bool = False,
    ) -> tuple[list[MatchCandidate], OutfitScoreResponse | None]:
        deduped: list[WardrobeItem] = []
        deduped_cands: list[MatchCandidate] = []
        seen_slots: set[str] = set()
        seen_item_ids: set[str] = set()

        for item, cand in pool:
            if item.id in seen_item_ids:
                continue
            slot = item.attributes.slot
            if slot != "accessory" and slot in seen_slots:
                continue
            seen_slots.add(slot)
            seen_item_ids.add(item.id)
            deduped.append(item)
            deduped_cands.append(cand)

        if expand_sets and deduped:
            active_sets = {i.set_id for i in deduped if i.set_id}
            if active_sets:
                for w_item in wardrobe:
                    if w_item.status != "ready" or w_item.set_id not in active_sets:
                        continue
                    if w_item.id in seen_item_ids:
                        continue
                    w_slot = w_item.attributes.slot
                    if w_slot != "accessory" and w_slot in seen_slots:
                        continue
                    trial_items = [*deduped, w_item]
                    try:
                        score_outfit(trial_items, ctx)
                    except InvalidSlotCombinationError:
                        continue
                    seen_slots.add(w_slot)
                    seen_item_ids.add(w_item.id)
                    deduped.append(w_item)
                    deduped_cands.append(
                        MatchCandidate(
                            wardrobe_item_id=w_item.id,
                            label="close",
                            score=0.82,
                            score_components={},
                            reason="completes your matching set",
                            cutout_url=w_item.cutout_url,
                            category=w_item.attributes.category,
                            primary_color=w_item.attributes.primary_color,
                        )
                    )

        if not deduped:
            return [], None
        try:
            return deduped_cands, score_outfit(deduped, ctx)
        except InvalidSlotCombinationError:
            # Greedily keep valid subset in order so conflicting one_piece+top/bottom never breaks scoring
            valid_items: list[WardrobeItem] = []
            valid_cands: list[MatchCandidate] = []
            for item, cand in zip(deduped, deduped_cands):
                trial = [*valid_items, item]
                try:
                    score_outfit(trial, ctx)
                    valid_items = trial
                    valid_cands.append(cand)
                except InvalidSlotCombinationError:
                    continue
            if not valid_items:
                return deduped_cands, None
            return valid_cands, score_outfit(valid_items, ctx)

    opt_a_cands, opt_a_score = _safe_score(exact_or_close_items, expand_sets=False)
    opt_b_cands, opt_b_score = _safe_score(alternative_pool, expand_sets=True)

    options = [
        RecreateOption(
            option="A",
            title="Exact Recreation",
            summary=(
                f"Uses {len(opt_a_cands)} exact/close piece(s) from your wardrobe."
                if opt_a_cands
                else "No exact or close matches found in your wardrobe yet."
            ),
            items=opt_a_cands,
            outfit_score=opt_a_score,
        ),
        RecreateOption(
            option="B",
            title="Alternative Recreation",
            summary=(
                f"Owned wardrobe combination tuned for compatibility ({opt_b_score.qualitative_label})."
                if opt_b_score
                else "Add more wardrobe items to unlock alternative combinations."
            ),
            items=opt_b_cands,
            outfit_score=opt_b_score,
        ),
        RecreateOption(
            option="C",
            title="Shop the Missing Pieces",
            summary=(
                f"{len(missing_pieces)} missing or upgrade piece(s) described for your wishlist."
                if missing_pieces
                else "You already own every piece needed for this look!"
            ),
            missing_pieces=missing_pieces,
        ),
    ]

    return results, options
