"""Unit & property tests for color, compatibility, matching, and stylist engines."""

from __future__ import annotations

import pytest

from app.engines.color import color_closeness, delta_e_2000
from app.engines.compatibility import InvalidSlotCombinationError, score_outfit
from app.engines.matching import match_detected_garments
from app.engines.stylist import assert_no_contradictory_score, suggest_outfits
from app.providers.fakes import FakeExplainer, deterministic_vector
from app.schemas import (
    ColorValue,
    DetectedGarment,
    GarmentAttributes,
    OutfitScoreContext,
    WardrobeItem,
)


def _item(
    item_id: str,
    slot: str,
    family: str,
    category: str,
    hex_color: str,
    color_name: str = "neutral",
    pattern: str = "solid",
    fit: str = "regular",
    formality: int = 2,
    occasion_tags: list[str] | None = None,
    set_id: str | None = None,
    seed: bytes | None = None,
) -> WardrobeItem:
    return WardrobeItem(
        id=item_id,
        user_id="u1",
        set_id=set_id,
        embedding=deterministic_vector(seed or item_id.encode()),
        attributes=GarmentAttributes(
            slot=slot,  # type: ignore[arg-type]
            family=family,  # type: ignore[arg-type]
            category=category,
            primary_color=ColorValue(name=color_name, hex=hex_color),
            pattern=pattern,  # type: ignore[arg-type]
            fit=fit,  # type: ignore[arg-type]
            formality=formality,
            style_tags=["minimalist"],
            occasion_tags=occasion_tags or ["casual"],
            season_tags=["all"],
        ),
    )


def test_ciede2000_identical_and_distant() -> None:
    assert delta_e_2000("#FFFFFF", "#FFFFFF") == pytest.approx(0.0, abs=1e-6)
    assert color_closeness("#FFFFFF", "#FFFFFF") == pytest.approx(1.0, abs=1e-6)
    assert delta_e_2000("#FF0000", "#0000FF") > 35.0
    assert color_closeness("#FF0000", "#0000FF") < 0.25


def test_compatibility_western_and_indian_sets() -> None:
    # Western smart-casual
    top = _item("t1", "top", "western", "shirt", "#F8F9FA", "white", fit="oversized", formality=2, occasion_tags=["casual", "office"])
    bot = _item("b1", "bottom", "western", "trousers", "#D8C3A5", "beige", fit="relaxed", formality=2, occasion_tags=["casual", "office"])
    shoes = _item("s1", "footwear", "universal", "sneakers", "#FFFFFF", "white", formality=1, occasion_tags=["casual"])
    watch = _item("a1", "accessory", "universal", "watch", "#C0C0C0", "silver", formality=2, occasion_tags=["casual", "office"])

    base = score_outfit([top, bot, shoes], OutfitScoreContext(occasion="office"))
    with_acc = score_outfit([top, bot, shoes, watch], OutfitScoreContext(occasion="office"))
    assert 0 <= base.total_score <= 100
    assert with_acc.total_score >= base.total_score  # Accessories never lower score

    # Indian saree one-piece
    saree = _item("ind1", "one_piece", "indian", "saree", "#8B0000", "maroon", pattern="embroidered", formality=4, occasion_tags=["wedding", "festive"])
    saree_score = score_outfit([saree], OutfitScoreContext(occasion="wedding"))
    assert "silhouette:one_piece_anchor" in saree_score.fired_rules
    assert saree_score.total_score >= 75.0

    # Indian lehenga set_id coherence
    choli = _item("c1", "top", "indian", "choli", "#D4AF37", "gold", pattern="embroidered", formality=4, occasion_tags=["wedding"], set_id="set-leh-1")
    lehenga = _item("l1", "bottom", "indian", "lehenga_skirt", "#800020", "burgundy", pattern="embroidered", formality=4, occasion_tags=["wedding"], set_id="set-leh-1")
    leh_score = score_outfit([choli, lehenga], OutfitScoreContext(occasion="wedding"))
    assert "style:matching_indian_set" in leh_score.fired_rules
    assert "pattern:coordinated_indian_embroidery" in leh_score.fired_rules


def test_matching_invariants_slot_filter_and_duplicate() -> None:
    seed = b"exact-white-shirt"
    shirt = _item("w-top", "top", "western", "shirt", "#FFFFFF", "white", seed=seed)
    trousers = _item("w-bot", "bottom", "western", "trousers", "#FFFFFF", "white", seed=seed)

    # Query is a top -> must never match trousers even with identical color & embedding
    det_top = DetectedGarment(
        id="det-1",
        slot="top",
        confidence=0.95,
        attributes=shirt.attributes,
        embedding=deterministic_vector(seed),
    )
    results, options = match_detected_garments([det_top], [trousers])
    assert results[0].best_match.wardrobe_item_id is None
    assert results[0].best_match.label == "missing"

    # Exact duplicate in same slot must score >= 0.85 and label == "exact"
    results2, options2 = match_detected_garments([det_top], [shirt, trousers])
    assert results2[0].best_match.wardrobe_item_id == "w-top"
    assert results2[0].best_match.score >= 0.85
    assert results2[0].best_match.label == "exact"
    assert [o.option for o in options2] == ["A", "B", "C"]


async def test_stylist_fails_if_llm_contradicts_engine_score() -> None:
    top = _item("t1", "top", "western", "shirt", "#FFFFFF", "white")
    bot = _item("b1", "bottom", "western", "jeans", "#1D3557", "navy")
    tampering_explainer = FakeExplainer(tamper_score=True)

    with pytest.raises(ValueError, match="contradicting engine score"):
        await suggest_outfits(
            [top, bot],
            "What should I wear?",
            tampering_explainer,
            OutfitScoreContext(occasion="casual"),
        )

    clean_score = score_outfit([top, bot], OutfitScoreContext(occasion="casual"))
    assert_no_contradictory_score(
        f"Score: {round(clean_score.total_score)}/100. Balanced look.",
        clean_score,
    )


def test_taxonomy_passes_d011_lock_checklist() -> None:
    import re
    from app.taxonomy import load_taxonomy

    tax = load_taxonomy()
    snake = re.compile(r"^[a-z][a-z0-9_]*$")

    # 1. Exactly 7 slots
    assert tax["slots"] == ["top", "bottom", "one_piece", "outer", "footwear", "bag", "accessory"]
    # 2. Exactly 3 families
    assert tax["families"] == ["western", "indian", "universal"]
    # 3. Indian items map as in Decisions 5.4
    by_id = {c["id"]: c for c in tax["categories"]}
    assert by_id["saree"]["slot"] == "one_piece" and by_id["saree"]["family"] == "indian"
    assert by_id["kurta"]["slot"] == "top" and by_id["kurta"]["family"] == "indian"
    assert by_id["lehenga_skirt"]["slot"] == "bottom" and by_id["choli"]["slot"] == "top"
    assert by_id["sherwani"]["slot"] == "outer" and by_id["sherwani"]["family"] == "indian"
    assert by_id["dupatta"]["slot"] == "accessory" and by_id["dupatta"]["family"] == "indian"
    # 4. All IDs & enum tags are stable snake_case
    for c in tax["categories"]:
        assert snake.match(c["id"]), f"Bad category id: {c['id']}"
        for sub in c["subcategories"]:
            assert snake.match(sub), f"Bad subcategory: {sub}"
    for key in ("patterns", "fits", "sleeves", "lengths", "style_tags", "occasion_tags", "season_tags"):
        assert isinstance(tax[key], list) and len(tax[key]) > 0
        for val in tax[key]:
            assert snake.match(val), f"Bad {key} value: {val}"
    # 5. Version v1.1.0, LOCKED_D011, D-018.1 categories, D-018.2 set templates
    assert tax["version"] == "1.1.0"
    assert tax["status"] == "LOCKED_D011"
    for new_cat in ("joggers", "leggings", "pyjama", "tie"):
        assert new_cat in by_id
    set_tpls = {t["id"]: t for t in tax["set_templates"]}
    assert "pyjama" in set_tpls["kurta_set"]["required_slots"][1]["categories"]
    for tpl_id in ("lehenga_set", "kurta_set", "saree_set", "sherwani_set", "bandhgala_set"):
        assert tpl_id in set_tpls

    assert [t["label"] for t in tax["wardrobe_tabs"]] == [
        "All",
        "Tops",
        "Bottoms",
        "One-Piece",
        "Outerwear",
        "Footwear",
        "Accessories & Bags",
        "Indian wear",
        "Outfits",
    ]


def test_slot_combination_rules_and_footwear_d018_3() -> None:
    dress = _item("d1", "one_piece", "western", "dress", "#111111", "black")
    jeans = _item("j1", "bottom", "western", "jeans", "#1D3557", "navy")
    shirt = _item("sh1", "top", "western", "shirt", "#FFFFFF", "white")
    blazer = _item("bl1", "outer", "western", "blazer", "#111111", "black")
    shoes = _item("fw1", "footwear", "universal", "sneakers", "#FFFFFF", "white")
    watch = _item("a1", "accessory", "universal", "watch", "#C0C0C0", "silver")
    shades = _item("a2", "accessory", "universal", "sunglasses", "#111111", "black")
    bag1 = _item("bg1", "bag", "universal", "tote", "#D8C3A5", "beige")
    bag2 = _item("bg2", "bag", "universal", "handbag", "#111111", "black")

    # dress + jeans MUST be rejected
    with pytest.raises(InvalidSlotCombinationError):
        score_outfit([dress, jeans], OutfitScoreContext(occasion="casual"))

    # duplicate top or duplicate bag MUST be rejected
    with pytest.raises(InvalidSlotCombinationError):
        score_outfit([shirt, shirt], OutfitScoreContext(occasion="casual"))
    with pytest.raises(InvalidSlotCombinationError):
        score_outfit([dress, bag1, bag2], OutfitScoreContext(occasion="casual"))

    # saree + choli MUST be accepted (saree_set exception) + multiple accessories allowed
    saree = _item("sar1", "one_piece", "indian", "saree", "#8B0000", "maroon", formality=3, occasion_tags=["wedding"])
    blouse = WardrobeItem(
        id="cho1",
        user_id="u1",
        attributes=GarmentAttributes(
            slot="top",
            family="indian",
            category="choli",
            subcategory="saree_blouse",
            primary_color=ColorValue(name="gold", hex="#D4AF37"),
            pattern="embroidered",
            fit="regular",
            formality=3,
            style_tags=["traditional"],
            occasion_tags=["wedding"],
        ),
    )
    res_saree = score_outfit([saree, blouse, watch, shades], OutfitScoreContext(occasion="wedding"))
    assert "slot:set_template_exception:saree_set" in res_saree.fired_rules
    # Missing footwear for wedding lowers footwear dimension (45.0) without blocking
    fw_dim = next(d for d in res_saree.dimensions if d.dimension == "footwear")
    assert fw_dim.score == 45.0

    # outer + one_piece is valid
    res_outer = score_outfit([blazer, dress, shoes], OutfitScoreContext(occasion="office"))
    assert res_outer.total_score > 0

    # workout at home does not penalize missing footwear
    res_home = score_outfit([shirt, jeans], OutfitScoreContext(occasion="workout at home"))
    fw_home = next(d for d in res_home.dimensions if d.dimension == "footwear")
    assert fw_home.score == 88.0


def test_tag_list_separation_and_formality_defaults_d018_4_and_5() -> None:
    from pydantic import ValidationError
    from app.taxonomy import load_formality_defaults, load_taxonomy

    tax = load_taxonomy()
    defaults = load_formality_defaults()["categories"]

    # Every category & subcategory in v1.1.0 must exist in formality_defaults.json
    for cat in tax["categories"]:
        assert cat["id"] in defaults, f"Missing category {cat['id']} in formality_defaults.json"
        for sub in cat["subcategories"]:
            assert sub in defaults[cat["id"]]["subcategories"], (
                f"Missing subcategory {sub} under {cat['id']} in formality_defaults.json"
            )

    # Default formality examples from D-018.5
    pique = GarmentAttributes(
        slot="top",
        family="western",
        category="polo",
        subcategory="pique_polo",
        primary_color=ColorValue(name="navy", hex="#1D3557"),
        style_tags=["casual"],
        occasion_tags=["casual"],
    )
    assert pique.formality == 1

    bridal = GarmentAttributes(
        slot="bottom",
        family="indian",
        category="lehenga_skirt",
        subcategory="bridal_lehenga",
        primary_color=ColorValue(name="maroon", hex="#800020"),
        style_tags=["traditional"],
        occasion_tags=["wedding"],
    )
    assert bridal.formality == 4

    # Explicit AI/user formality overrides default
    custom = GarmentAttributes(
        slot="top",
        family="western",
        category="polo",
        subcategory="pique_polo",
        primary_color=ColorValue(name="white", hex="#FFFFFF"),
        formality=3,
    )
    assert custom.formality == 3

    # D-018.4: occasion tag 'wedding' cannot be placed in style_tags
    with pytest.raises(ValidationError):
        GarmentAttributes(
            slot="top",
            family="western",
            category="shirt",
            primary_color=ColorValue(name="white", hex="#FFFFFF"),
            style_tags=["wedding"],
        )


def test_matching_edge_case_indian_sets() -> None:
    # 1. Lehenga set (choli + lehenga_skirt + dupatta sharing set_id)
    choli = _item(
        "leh-choli",
        "top",
        "indian",
        "choli",
        "#800020",
        "maroon",
        pattern="embroidered",
        formality=4,
        occasion_tags=["wedding"],
        set_id="set-lehenga-1",
        seed=b"leh-choli",
    )
    skirt = _item(
        "leh-skirt",
        "bottom",
        "indian",
        "lehenga_skirt",
        "#800020",
        "maroon",
        pattern="embroidered",
        formality=4,
        occasion_tags=["wedding"],
        set_id="set-lehenga-1",
        seed=b"leh-skirt",
    )
    dupatta = _item(
        "leh-dupatta",
        "accessory",
        "indian",
        "dupatta",
        "#D4AF37",
        "gold",
        pattern="embroidered",
        formality=4,
        occasion_tags=["wedding"],
        set_id="set-lehenga-1",
        seed=b"leh-dup",
    )
    det_leh = [
        DetectedGarment(id="d-choli", slot="top", confidence=0.9, attributes=choli.attributes, embedding=choli.embedding),
        DetectedGarment(id="d-skirt", slot="bottom", confidence=0.92, attributes=skirt.attributes, embedding=skirt.embedding),
        DetectedGarment(id="d-dup", slot="accessory", confidence=0.88, attributes=dupatta.attributes, embedding=dupatta.embedding),
    ]
    res_leh, opts_leh = match_detected_garments(det_leh, [choli, skirt, dupatta])
    assert all(r.best_match.label == "exact" for r in res_leh)
    assert all("coordinated set piece" in r.best_match.reason for r in res_leh)
    opt_a_leh = next(o for o in opts_leh if o.option == "A")
    assert {i.wardrobe_item_id for i in opt_a_leh.items} == {"leh-choli", "leh-skirt", "leh-dupatta"}
    assert opt_a_leh.outfit_score is not None
    assert "style:matching_indian_set" in opt_a_leh.outfit_score.fired_rules

    # 2. Saree + Choli set (one_piece + top with subcategory=saree_blouse)
    saree = _item(
        "sar-1",
        "one_piece",
        "indian",
        "saree",
        "#8B0000",
        "crimson",
        pattern="embroidered",
        formality=4,
        occasion_tags=["wedding"],
        set_id="set-saree-1",
        seed=b"sar-1",
    )
    blouse = WardrobeItem(
        id="sar-blouse-1",
        user_id="u1",
        set_id="set-saree-1",
        embedding=deterministic_vector(b"sar-blouse-1"),
        attributes=GarmentAttributes(
            slot="top",
            family="indian",
            category="choli",
            subcategory="saree_blouse",
            primary_color=ColorValue(name="gold", hex="#D4AF37"),
            pattern="embroidered",
            fit="regular",
            formality=4,
            style_tags=["traditional"],
            occasion_tags=["wedding"],
        ),
    )
    det_sar = [
        DetectedGarment(id="d-sar", slot="one_piece", confidence=0.95, attributes=saree.attributes, embedding=saree.embedding),
        DetectedGarment(id="d-blo", slot="top", confidence=0.90, attributes=blouse.attributes, embedding=blouse.embedding),
    ]
    _, opts_sar = match_detected_garments(det_sar, [saree, blouse])
    opt_a_sar = next(o for o in opts_sar if o.option == "A")
    assert {i.wardrobe_item_id for i in opt_a_sar.items} == {"sar-1", "sar-blouse-1"}
    assert opt_a_sar.outfit_score is not None
    assert "slot:set_template_exception:saree_set" in opt_a_sar.outfit_score.fired_rules

    # 3. Sherwani set (outer + top + bottom sharing set_id beats standalone bottom)
    sherwani = _item("shw-1", "outer", "indian", "sherwani", "#FAF6EB", "ivory", pattern="embroidered", formality=4, occasion_tags=["wedding"], set_id="set-shw-1", seed=b"shw-1")
    kurta = _item("shw-kurta", "top", "indian", "kurta", "#FAF6EB", "ivory", pattern="solid", formality=3, occasion_tags=["wedding"], set_id="set-shw-1", seed=b"shw-k")
    set_pyjama = _item("shw-pyjama-set", "bottom", "indian", "pyjama", "#FAF6EB", "ivory", pattern="solid", formality=3, occasion_tags=["wedding"], set_id="set-shw-1", seed=b"shw-p")
    solo_pyjama = _item("solo-pyjama", "bottom", "indian", "pyjama", "#FAF6EB", "ivory", pattern="solid", formality=3, occasion_tags=["wedding"], set_id=None, seed=b"shw-p")
    det_shw = [
        DetectedGarment(id="d-shw", slot="outer", confidence=0.93, attributes=sherwani.attributes, embedding=sherwani.embedding),
        DetectedGarment(id="d-krt", slot="top", confidence=0.88, attributes=kurta.attributes, embedding=kurta.embedding),
        DetectedGarment(id="d-pyj", slot="bottom", confidence=0.87, attributes=set_pyjama.attributes, embedding=set_pyjama.embedding),
    ]
    res_shw, opts_shw = match_detected_garments(det_shw, [solo_pyjama, sherwani, kurta, set_pyjama])
    bottom_res = next(r for r in res_shw if r.slot == "bottom")
    assert bottom_res.best_match.wardrobe_item_id == "shw-pyjama-set"
    opt_a_shw = next(o for o in opts_shw if o.option == "A")
    assert {i.wardrobe_item_id for i in opt_a_shw.items} == {"shw-1", "shw-kurta", "shw-pyjama-set"}
    assert opt_a_shw.outfit_score is not None


def test_matching_edge_case_duplicate_items() -> None:
    seed = b"dup-white-shirt"
    dup_a = _item("dup-shirt-1", "top", "western", "shirt", "#FFFFFF", "white", seed=seed)
    dup_b = _item("dup-shirt-2", "top", "western", "shirt", "#FFFFFF", "white", seed=seed)
    acc = _item("acc-watch-1", "accessory", "universal", "watch", "#C0C0C0", "silver", seed=b"silver-watch")

    det_shirt = DetectedGarment(
        id="det-dup",
        slot="top",
        confidence=0.94,
        attributes=dup_a.attributes,
        embedding=deterministic_vector(seed),
    )
    det_acc_1 = DetectedGarment(id="det-acc-1", slot="accessory", confidence=0.85, attributes=acc.attributes, embedding=acc.embedding)
    det_acc_2 = DetectedGarment(id="det-acc-2", slot="accessory", confidence=0.80, attributes=acc.attributes, embedding=acc.embedding)

    results, options = match_detected_garments([det_shirt, det_acc_1, det_acc_2], [dup_b, dup_a, acc])
    assert results[0].best_match.wardrobe_item_id == "dup-shirt-1"
    assert results[0].alternatives[0].wardrobe_item_id == "dup-shirt-2"

    opt_a = next(o for o in options if o.option == "A")
    opt_b = next(o for o in options if o.option == "B")
    # Single accessory must never be duplicated inside the same option
    a_ids = [i.wardrobe_item_id for i in opt_a.items]
    b_ids = [i.wardrobe_item_id for i in opt_b.items]
    assert len(a_ids) == len(set(a_ids))
    assert len(b_ids) == len(set(b_ids))
    assert "dup-shirt-1" in a_ids
    assert "dup-shirt-2" in b_ids


def test_matching_edge_case_empty_wardrobe() -> None:
    top = _item("q-top", "top", "western", "shirt", "#FFFFFF", "white")
    bot = _item("q-bot", "bottom", "western", "trousers", "#D8C3A5", "beige")
    shoes = _item("q-shoes", "footwear", "universal", "sneakers", "#FFFFFF", "white")
    detected = [
        DetectedGarment(id="d1", slot="top", confidence=0.9, attributes=top.attributes, embedding=top.embedding),
        DetectedGarment(id="d2", slot="bottom", confidence=0.9, attributes=bot.attributes, embedding=bot.embedding),
        DetectedGarment(id="d3", slot="footwear", confidence=0.9, attributes=shoes.attributes, embedding=shoes.embedding),
    ]

    results, options = match_detected_garments(detected, [])
    assert len(results) == 3
    assert all(r.best_match.label == "missing" and r.best_match.wardrobe_item_id is None for r in results)

    opt_a = next(o for o in options if o.option == "A")
    opt_b = next(o for o in options if o.option == "B")
    opt_c = next(o for o in options if o.option == "C")
    assert opt_a.items == [] and opt_a.outfit_score is None
    assert opt_b.items == [] and opt_b.outfit_score is None
    assert len(opt_c.missing_pieces) == 3

    empty_det_res, empty_det_opts = match_detected_garments([], [])
    assert empty_det_res == []
    assert [o.option for o in empty_det_opts] == ["A", "B", "C"]


def test_matching_edge_case_no_match_for_any_detected_garment() -> None:
    # Sub-case A: incompatible slots/families (detected Western top+bottom+shoes, wardrobe has only Indian saree + bag)
    top_q = _item("q-top", "top", "western", "shirt", "#FFFFFF", "white", seed=b"q-top")
    bot_q = _item("q-bot", "bottom", "western", "jeans", "#1D3557", "navy", seed=b"q-bot")
    saree_owned = _item("own-saree", "one_piece", "indian", "saree", "#8B0000", "maroon", seed=b"own-saree")
    bag_owned = _item("own-bag", "bag", "universal", "tote", "#D8C3A5", "beige", seed=b"own-bag")

    det_pair = [
        DetectedGarment(id="dq1", slot="top", confidence=0.91, attributes=top_q.attributes, embedding=top_q.embedding),
        DetectedGarment(id="dq2", slot="bottom", confidence=0.89, attributes=bot_q.attributes, embedding=bot_q.embedding),
    ]
    res_slot_miss, opts_slot_miss = match_detected_garments(det_pair, [saree_owned, bag_owned])
    assert all(r.best_match.label == "missing" for r in res_slot_miss)
    assert next(o for o in opts_slot_miss if o.option == "A").items == []
    assert next(o for o in opts_slot_miss if o.option == "B").items == []
    assert len(next(o for o in opts_slot_miss if o.option == "C").missing_pieces) == 2

    # Sub-case B: same slots exist in wardrobe, but all scores fall below 0.55 threshold
    opp_emb = [-v for v in top_q.embedding]  # cosine mapped to 0.0
    bad_top = WardrobeItem(
        id="bad-top",
        user_id="u1",
        embedding=opp_emb,
        attributes=GarmentAttributes(
            slot="top",
            family="western",
            category="hoodie",
            primary_color=ColorValue(name="crimson", hex="#FF0000"),
            pattern="floral",
            fit="oversized",
            formality=0,
            style_tags=["streetwear"],
            occasion_tags=["casual"],
        ),
    )
    res_low, opts_low = match_detected_garments(
        [DetectedGarment(id="dq-top", slot="top", confidence=0.95, attributes=top_q.attributes, embedding=top_q.embedding)],
        [bad_top],
    )
    assert res_low[0].best_match.label == "missing"
    assert res_low[0].best_match.score < 0.55
    assert next(o for o in opts_low if o.option == "A").items == []
    assert next(o for o in opts_low if o.option == "B").items == []
    assert len(next(o for o in opts_low if o.option == "C").missing_pieces) == 1


