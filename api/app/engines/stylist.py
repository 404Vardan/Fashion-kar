"""Engine-first AI Stylist (Decisions D-008, WO-B.8)."""

from __future__ import annotations

import itertools
import re

from app.engines.compatibility import InvalidSlotCombinationError, score_outfit, validate_slot_combination
from app.providers.interfaces import Explainer, ProviderUsage, sanitize_untrusted_text
from app.schemas import OutfitScoreContext, OutfitScoreResponse, StylistOutfitCard, WardrobeItem


SCORE_PATTERN = re.compile(r"\b(\d{1,3})\s*/\s*100\b")


# Words that name an occasion, checked in this order (a "wedding interview" is an interview).
# Values are taxonomy occasion_tags.
_OCCASION_WORDS: list[tuple[str, tuple[str, ...]]] = [
    ("interview", ("interview",)),
    ("wedding", ("wedding", "shaadi", "shadi", "mehndi", "mehendi", "sangeet", "haldi", "reception",
                 "baraat", "engagement", "roka", "nikah", "vidaai")),
    ("festive", ("diwali", "deepavali", "eid", "puja", "pooja", "navratri", "garba", "dandiya", "holi",
                 "rakhi", "raksha bandhan", "karva chauth", "onam", "pongal", "lohri", "festival", "festive")),
    ("workout", ("gym", "workout", "work out", "yoga", "run", "running", "jog", "hike", "trek")),
    ("office", ("office", "work", "meeting", "presentation", "client", "conference")),
    ("date", ("date", "dinner", "brunch", "anniversary")),
    ("party", ("party", "club", "birthday", "cocktail", "night out", "concert", "bachelorette")),
    ("travel", ("travel", "trip", "flight", "airport", "vacation", "holiday", "road trip", "goa")),
    ("college", ("college", "class", "lecture", "campus", "university", "uni", "school")),
    ("casual", ("casual", "errand", "weekend", "hangout", "hang out", "chill")),
]
_RAIN_WORDS = ("rain", "raining", "rainy", "monsoon", "drizzle")


def _has_word(text: str, word: str) -> bool:
    return re.search(rf"\b{re.escape(word)}\b", text) is not None


def infer_occasion(prompt: str) -> str | None:
    """The occasion a stylist prompt names ("what do I wear to a mehndi?" -> wedding), if any."""
    text = prompt.lower()
    for occasion, words in _OCCASION_WORDS:
        if any(_has_word(text, w) for w in words):
            return occasion
    return None


def infer_raining(prompt: str) -> bool:
    text = prompt.lower()
    return any(_has_word(text, w) for w in _RAIN_WORDS)


def assert_no_contradictory_score(explanation: str, engine_score: OutfitScoreResponse) -> None:
    """WO-B.8: Fail if LLM output states a numeric score differing from the engine's."""
    for match in SCORE_PATTERN.finditer(explanation):
        found = int(match.group(1))
        if abs(found - round(engine_score.total_score)) > 1:
            raise ValueError(
                f"LLM explanation cited score {found}/100, contradicting engine score {engine_score.total_score}/100"
            )


async def suggest_outfits(
    wardrobe: list[WardrobeItem],
    prompt: str,
    explainer: Explainer,
    context: OutfitScoreContext,
    max_outfits: int = 3,
) -> tuple[str, list[StylistOutfitCard], list[ProviderUsage]]:
    """Build outfits deterministically first, then ask Explainer only to explain."""
    clean_prompt = sanitize_untrusted_text(prompt)
    ready = [w for w in wardrobe if w.status == "ready"]

    tops = [w for w in ready if w.attributes.slot == "top"]
    bottoms = [w for w in ready if w.attributes.slot == "bottom"]
    one_pieces = [w for w in ready if w.attributes.slot == "one_piece"]
    footwear = [w for w in ready if w.attributes.slot == "footwear"]

    candidates: list[list[WardrobeItem]] = []
    for top, bottom in itertools.product(tops[:4], bottoms[:4]):
        combo = [top, bottom]
        if footwear:
            combo.append(footwear[0])
        candidates.append(combo)

    for op in one_pieces[:3]:
        combo = [op]
        if op.attributes.category == "saree":
            blouses = [t for t in tops if t.attributes.category == "choli" and t.attributes.subcategory in (None, "saree_blouse")]
            if blouses:
                combo.append(blouses[0])
        if footwear:
            combo.append(footwear[0])
        candidates.append(combo)

    if not candidates and ready:
        candidates = [ready[: min(3, len(ready))]]

    scored_candidates: list[tuple[OutfitScoreResponse, list[WardrobeItem]]] = []
    for combo in candidates:
        try:
            validate_slot_combination(combo)
            s = score_outfit(combo, context)
            scored_candidates.append((s, combo))
        except InvalidSlotCombinationError:
            continue

    scored_candidates.sort(key=lambda pair: pair[0].total_score, reverse=True)
    top_picks = scored_candidates[:max_outfits]

    cards: list[StylistOutfitCard] = []
    usages: list[ProviderUsage] = []
    for idx, (s, combo) in enumerate(top_picks, start=1):
        summary = [f"{c.attributes.primary_color.name} {c.attributes.category}" for c in combo]
        exp_result = await explainer.explain_outfit(summary, s, user_prompt=clean_prompt)
        usages.append(exp_result.usage)
        assert_no_contradictory_score(exp_result.value, s)

        cards.append(
            StylistOutfitCard(
                title=f"Option {idx}: {s.qualitative_label}",
                item_ids=[c.id for c in combo],
                items_summary=summary,
                score=s,
                explanation=exp_result.value,
            )
        )

    reply = (
        f"Here are {len(cards)} outfit option(s) built from your wardrobe for {context.occasion or 'your request'}."
        if cards
        else "Add at least a top and bottom (or a one-piece) to your wardrobe so I can build outfits for you."
    )
    return reply, cards, usages
