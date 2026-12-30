"""Engine-first AI Stylist (Decisions D-008, WO-B.8)."""

from __future__ import annotations

import itertools
import re

from app.engines.compatibility import InvalidSlotCombinationError, score_outfit, validate_slot_combination
from app.providers.interfaces import Explainer, ProviderUsage, sanitize_untrusted_text
from app.schemas import OutfitScoreContext, OutfitScoreResponse, StylistOutfitCard, WardrobeItem


SCORE_PATTERN = re.compile(r"\b(\d{1,3})\s*/\s*100\b")


# Words that name an occasion, checked in this order (a "wedding interview" is an interview).
# English, romanised Hindi (Hinglish) and Devanagari. Values are taxonomy occasion_tags.
_OCCASION_WORDS: list[tuple[str, tuple[str, ...]]] = [
    ("interview", ("interview", "इंटरव्यू", "साक्षात्कार")),
    ("wedding", ("wedding", "shaadi", "shadi", "mehndi", "mehendi", "sangeet", "haldi", "reception",
                 "baraat", "engagement", "roka", "nikah", "vidaai", "vivah", "byaah", "sagai",
                 "शादी", "विवाह", "मेहंदी", "मेहँदी", "संगीत", "हल्दी", "बारात", "सगाई", "रिसेप्शन", "निकाह")),
    ("festive", ("diwali", "deepavali", "eid", "puja", "pooja", "navratri", "garba", "dandiya", "holi",
                 "rakhi", "raksha bandhan", "karva chauth", "onam", "pongal", "lohri", "festival", "festive",
                 "tyohar", "tyohaar", "tehwar",
                 "दिवाली", "दीवाली", "होली", "ईद", "पूजा", "नवरात्रि", "गरबा", "राखी", "त्योहार", "लोहड़ी", "करवा चौथ")),
    ("workout", ("gym", "workout", "work out", "yoga", "run", "running", "jog", "hike", "trek",
                 "जिम", "योगा", "योग", "दौड़")),
    ("office", ("office", "work", "meeting", "presentation", "client", "conference", "daftar", "dafter",
                "ऑफिस", "ऑफ़िस", "दफ्तर", "दफ़्तर", "मीटिंग")),
    ("date", ("date", "dinner", "brunch", "anniversary", "डेट", "डिनर")),
    ("party", ("party", "club", "birthday", "cocktail", "night out", "concert", "bachelorette", "janamdin",
               "पार्टी", "जन्मदिन", "बर्थडे")),
    ("travel", ("travel", "trip", "flight", "airport", "vacation", "holiday", "road trip", "goa",
                "safar", "yatra", "ghumne", "ghoomne", "सफर", "सफ़र", "यात्रा", "घूमने", "ट्रिप")),
    ("college", ("college", "class", "lecture", "campus", "university", "uni", "school",
                 "कॉलेज", "क्लास", "स्कूल")),
    ("casual", ("casual", "errand", "weekend", "hangout", "hang out", "chill", "ghar pe", "घर पर", "घर पे")),
]
_RAIN_WORDS = ("rain", "raining", "rainy", "monsoon", "drizzle", "baarish", "barish", "barsaat", "barsat",
               "बारिश", "बरसात", "मानसून")

# \b treats Devanagari vowel signs as non-letters, so word edges are defined explicitly
_EDGE = r"[\w\u0900-\u097F]"

# Common romanised-Hindi words: two or more of them means the prompt is in Hinglish
_HINGLISH_WORDS = (
    "kya", "hai", "hain", "mujhe", "mera", "meri", "mere", "pehnu", "pehnoon", "pehnun", "pehen", "pehnna",
    "kaise", "kaun", "kaunsa", "konsa", "liye", "aaj", "kal", "raat", "chahiye", "accha", "acha",
    "batao", "bata", "yaar", "rahi", "raha", "karu", "jaana", "jana", "hoon", "hun", "kuch", "koi", "ke", "ki",
)


def _has_word(text: str, word: str) -> bool:
    return re.search(rf"(?<!{_EDGE}){re.escape(word)}(?!{_EDGE})", text) is not None


def detect_language(prompt: str) -> str:
    """'hi' for Devanagari, 'hinglish' for romanised Hindi, otherwise 'en'."""
    if re.search(r"[\u0900-\u097F]", prompt):
        return "hi"
    words = re.findall(r"[a-z]+", prompt.lower())
    hits = sum(1 for w in words if w in _HINGLISH_WORDS)
    # "ke"/"ki" alone are weak signals, so a single hit is never enough
    return "hinglish" if hits >= 2 else "en"


# How each occasion tag reads in a reply
_OCCASION_NAMES = {
    "hinglish": {"wedding": "shaadi", "festive": "tyohar", "office": "office", "college": "college",
                 "date": "date", "party": "party", "travel": "travel", "workout": "gym", "interview": "interview",
                 "casual": "casual din"},
    "hi": {"wedding": "शादी", "festive": "त्योहार", "office": "ऑफिस", "college": "कॉलेज", "date": "डेट",
           "party": "पार्टी", "travel": "सफ़र", "workout": "जिम", "interview": "इंटरव्यू", "casual": "रोज़"},
}
_ANY_OCCASION = {"en": "your request", "hinglish": "aapke plan", "hi": "आपके प्लान"}


def _occasion_name(occasion: str | None, language: str) -> str:
    if not occasion:
        return _ANY_OCCASION[language]
    return _OCCASION_NAMES.get(language, {}).get(occasion, occasion.replace("_", " "))


_REPLIES = {
    "en": (
        "Here are {n} outfit option(s) built from your wardrobe for {occasion}.",
        "Add at least a top and bottom (or a one-piece) to your wardrobe so I can build outfits for you.",
    ),
    "hinglish": (
        "Aapke wardrobe se {occasion} ke liye {n} outfit option(s) ready hain.",
        "Pehle wardrobe mein kam se kam ek top aur bottom (ya ek one-piece) add karo, phir main outfits bana dungi.",
    ),
    "hi": (
        "आपके वॉर्डरोब से {occasion} के लिए {n} आउटफ़िट विकल्प तैयार हैं।",
        "पहले वॉर्डरोब में कम से कम एक टॉप और बॉटम (या एक वन-पीस) जोड़ें, फिर मैं आउटफ़िट बना दूँगी।",
    ),
}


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
    language = detect_language(prompt)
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
        exp_result = await explainer.explain_outfit(summary, s, user_prompt=clean_prompt, language=language)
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

    found, empty = _REPLIES[language]
    occasion = _occasion_name(context.occasion, language)
    reply = found.format(n=len(cards), occasion=occasion) if cards else empty
    return reply, cards, usages
