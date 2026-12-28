"""One text description per garment, shared by the closet and the inspiration pipelines.

Both sides embed this text, so a closet piece and a piece spotted in a screenshot land in the
same embedding space and their similarity means something. (Embedding a closet photo against a
text label from a screenshot would compare two different kinds of vector.)
"""

from __future__ import annotations

from app.schemas import GarmentAttributes


def garment_descriptor(attrs: GarmentAttributes) -> str:
    def words(value: str | None) -> str:
        return (value or "").replace("_", " ").strip()

    colours = ", ".join(
        f"{words(c.name)} {c.hex}".strip() for c in [attrs.primary_color, *attrs.secondary_colors] if c
    )
    parts = [
        f"{words(attrs.subcategory) or words(attrs.category)} ({words(attrs.family)} {words(attrs.slot)})",
        f"colour: {colours}" if colours else "",
        f"pattern: {words(attrs.pattern)}",
        f"fabric: {words(attrs.material_guess)}" if attrs.material_guess else "",
        f"fit: {words(attrs.fit)}" if attrs.fit and attrs.fit != "unknown" else "",
        f"sleeve: {words(attrs.sleeve)}" if attrs.sleeve else "",
        f"length: {words(attrs.length)}" if attrs.length else "",
        f"style: {', '.join(words(t) for t in attrs.style_tags)}" if attrs.style_tags else "",
        f"formality {attrs.formality} of 4",
    ]
    return "; ".join(p for p in parts if p)
