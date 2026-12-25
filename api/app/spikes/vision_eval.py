"""Garment recognition evaluation on real, hand-labelled photos.

Usage (from api/):
  python -m app.spikes.vision_eval --dataset ../eval/vision/labels.json --mode gemini \
      --max-spend-usd 0.50 --yes --out ../docs/vision-eval-report.md

Dataset: a JSON list next to the photos, one entry per photo:
  {"image_file": "photos/001.jpg", "source": "pinterest",
   "garments": [{"slot": "top", "category": "kurta", "family": "indian",
                 "color_hex": "#F2EADB", "color_name": "ivory", "pattern": "embroidered"}]}

Scoring (fixes the R0 harness, which paired garments by list order and compared colour names
as exact strings):
- each labelled garment is paired with the best unused detection of the same slot, preferring
  the same category; anything left over counts as an extra detection
- colour is correct when the CIEDE2000 distance to the labelled hex is <= COLOUR_DELTA_E
- spend is capped (--max-spend-usd) and needs --yes, like the R0 harness (D-015)
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from app.engines.color import delta_e_2000
from app.providers.interfaces import ProviderError
from app.providers.registry import get_providers
from app.schemas import DetectedGarment

COLOUR_DELTA_E = 15.0  # roughly "the same colour name" for fabric under ordinary lighting
BARS = {"found": 0.85, "category": 0.75, "colour": 0.80, "pattern": 0.70}


@dataclass
class Tally:
    labelled: int = 0
    found: int = 0
    category: int = 0
    family: int = 0
    colour: int = 0
    pattern: int = 0
    extra: int = 0
    images: int = 0
    failed_images: int = 0
    cost_usd: float = 0.0
    latency_ms: list[float] = field(default_factory=list)
    misses: list[str] = field(default_factory=list)
    per_category: dict[str, list[int]] = field(default_factory=dict)  # id -> [labelled, right]

    def rate(self, hits: int) -> float:
        return hits / self.labelled if self.labelled else 0.0


def pair_garments(expected: list[dict[str, Any]], detected: list[DetectedGarment]) -> list[tuple[dict[str, Any], DetectedGarment | None]]:
    """Pair each labelled garment with a detection: same slot first, same category preferred."""
    unused = list(detected)
    pairs: list[tuple[dict[str, Any], DetectedGarment | None]] = []
    # Most specific labels first so a kurta claims the kurta detection before a generic top does
    for exp in sorted(expected, key=lambda e: 0 if e.get("category") else 1):
        same_slot = [d for d in unused if d.slot == exp["slot"]]
        best = next(
            (d for d in same_slot if d.attributes and d.attributes.category == exp.get("category")),
            same_slot[0] if same_slot else None,
        )
        if best is not None:
            unused.remove(best)
        pairs.append((exp, best))
    return pairs


def score_image(row: dict[str, Any], detected: list[DetectedGarment], tally: Tally) -> None:
    expected = row.get("garments", [])
    pairs = pair_garments(expected, detected)
    tally.extra += max(0, len(detected) - sum(1 for _, d in pairs if d is not None))
    for exp, det in pairs:
        tally.labelled += 1
        cat_stats = tally.per_category.setdefault(exp.get("category", "?"), [0, 0])
        cat_stats[0] += 1
        if det is None or det.attributes is None:
            tally.misses.append(f"{row['image_file']}: missed {exp.get('category', exp['slot'])}")
            continue
        a = det.attributes
        tally.found += 1
        if a.category == exp.get("category"):
            tally.category += 1
            cat_stats[1] += 1
        else:
            tally.misses.append(f"{row['image_file']}: {exp.get('category')} read as {a.category}")
        if a.family == exp.get("family", a.family):
            tally.family += 1
        if exp.get("color_hex") and delta_e_2000(a.primary_color.hex, exp["color_hex"]) <= COLOUR_DELTA_E:
            tally.colour += 1
        elif exp.get("color_hex"):
            tally.misses.append(
                f"{row['image_file']}: colour {a.primary_color.name} {a.primary_color.hex} vs "
                f"{exp.get('color_name', '')} {exp['color_hex']}"
            )
        if a.pattern == exp.get("pattern"):
            tally.pattern += 1


async def evaluate(dataset: Path, mode: str, max_spend_usd: float) -> tuple[Tally, bool]:
    rows: list[dict[str, Any]] = json.loads(dataset.read_text(encoding="utf-8"))
    detector = get_providers(mode).detector
    tally = Tally()
    halted = False
    for row in rows:
        if tally.cost_usd >= max_spend_usd:
            halted = True
            break
        image = (dataset.parent / row["image_file"]).read_bytes()
        tally.images += 1
        t0 = time.perf_counter()
        try:
            res = await detector.detect(image, hint=row.get("source", "other"))
        except ProviderError as exc:
            tally.failed_images += 1
            tally.misses.append(f"{row['image_file']}: provider error {exc.code}")
            tally.labelled += len(row.get("garments", []))
            continue
        tally.latency_ms.append((time.perf_counter() - t0) * 1000)
        tally.cost_usd += res.usage.estimated_cost_usd
        score_image(row, res.value, tally)
    return tally, halted


def render_report(t: Tally, mode: str, model: str, halted: bool) -> str:
    rates = {
        "found": t.rate(t.found),
        "category": t.rate(t.category),
        "colour": t.rate(t.colour),
        "pattern": t.rate(t.pattern),
    }
    verdict = "HALTED_MAX_SPEND" if halted else (
        "PASS" if all(rates[k] >= bar for k, bar in BARS.items()) else "BELOW_BAR"
    )
    lat = sorted(t.latency_ms)
    p50 = lat[len(lat) // 2] if lat else 0.0
    lines = [
        "# Garment recognition evaluation",
        "",
        f"- Provider: `{mode}` · model `{model}`",
        f"- Photos: {t.images} ({t.failed_images} failed) · labelled garments: {t.labelled}",
        f"- Cost: ${t.cost_usd:.4f} total, ${t.cost_usd / max(t.images, 1):.5f} per photo · median latency {p50:.0f} ms",
        f"- Verdict: **{verdict}**",
        "",
        "| Metric | Result | Bar |",
        "|---|---:|---:|",
        f"| Garments found (right slot) | {rates['found']:.0%} | {BARS['found']:.0%} |",
        f"| Category correct | {rates['category']:.0%} | {BARS['category']:.0%} |",
        f"| Family correct (Indian/Western) | {t.rate(t.family):.0%} | – |",
        f"| Colour correct (ΔE2000 ≤ {COLOUR_DELTA_E:.0f}) | {rates['colour']:.0%} | {BARS['colour']:.0%} |",
        f"| Pattern correct | {rates['pattern']:.0%} | {BARS['pattern']:.0%} |",
        f"| Extra detections | {t.extra} | – |",
        "",
        "## By category",
        "",
        "| Category | Labelled | Correct |",
        "|---|---:|---:|",
    ]
    for cat, (n, ok) in sorted(t.per_category.items(), key=lambda kv: -kv[1][0]):
        lines.append(f"| {cat} | {n} | {ok / n:.0%} |")
    if t.misses:
        lines += ["", "## Misses", ""] + [f"- {m}" for m in t.misses[:80]]
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--dataset", type=Path, required=True)
    p.add_argument("--mode", default="gemini")
    p.add_argument("--max-spend-usd", type=float, default=0.50)
    p.add_argument("--yes", action="store_true", help="Confirm a live, paid run")
    p.add_argument("--out", type=Path)
    args = p.parse_args(argv)
    if args.mode != "fake" and not args.yes:
        print("A live run costs money: re-run with --yes (spend is capped by --max-spend-usd).", file=sys.stderr)
        return 2
    tally, halted = asyncio.run(evaluate(args.dataset, args.mode, args.max_spend_usd))
    model = getattr(get_providers(args.mode).detector, "model", args.mode)
    report = render_report(tally, args.mode, model, halted)
    if args.out:
        args.out.write_text(report, encoding="utf-8")
    print(report)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
