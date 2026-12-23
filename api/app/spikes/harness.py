"""R0 Spike Harness CLI (WO-B.4, Decisions section 4, D-013, D-014, D-015).

Usage:
  python -m app.spikes.harness --spike s1 --dataset path/to/s1.json --candidates fake,gemini_vlm --max-spend-usd 1.00 --yes --out report.md
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

from app.engines.matching import match_detected_garments
from app.ledger import UsageLedger
from app.providers.adapters import estimate_image_cost, estimate_token_cost
from app.providers.registry import build_s1_candidate, build_s2_embedder, get_providers
from app.schemas import DetectedGarment, GarmentAttributes, WardrobeItem
from app.spikes.labelling import verify_five_fake_rows_roundtrip
from app.store import InMemoryStore
from app.taxonomy import load_quotas_config

CANDIDATE_MODEL_MAP: dict[str, str] = {
    "gemini_vlm": "gemini-2.5-flash",
    "openai_vlm": "gpt-4.1-mini",
    "anthropic_vlm": "claude-sonnet-4-5",
    "open_seg_hf": "segformer_b2_clothes",
    "jina_clip_v2": "jina-clip-v2",
    "fashion_siglip_hf": "Marqo/marqo-fashionSigLIP",
}


def _color_family(hex_or_name: str) -> str:
    return hex_or_name.strip().lower()


def monthly_spend_cap_usd() -> float:
    cfg = load_quotas_config()
    raw = os.getenv("FASHION_TWIN_MONTHLY_SPEND_CAP_USD")
    if raw is not None and raw.strip() != "":
        return float(raw)
    return float(cfg.get("default_monthly_spend_cap_usd", 10.0))


def estimate_spike_run_cost(
    spike: str,
    dataset_path: Path,
    candidates: list[str],
) -> dict[str, float]:
    """Estimate projected USD cost per candidate before any live API call (D-015)."""
    data = json.loads(dataset_path.read_text(encoding="utf-8"))
    per_candidate: dict[str, float] = {}

    if spike == "s1":
        n_images = len(data)
        for cand in candidates:
            if cand == "fake":
                per_candidate[cand] = 0.0
            elif cand == "open_seg_hf":
                per_candidate[cand] = round(estimate_image_cost(CANDIDATE_MODEL_MAP[cand], n_images), 6)
            else:
                model = CANDIDATE_MODEL_MAP.get(cand, "")
                per_call = estimate_token_cost(model, 1600, 400)
                per_candidate[cand] = round(per_call * n_images, 6)
    elif spike == "s2":
        n_wardrobe = len(data.get("wardrobe", []))
        n_queries = len(data.get("queries", []))
        total_images = n_wardrobe + n_queries
        for cand in candidates:
            if cand == "fake":
                per_candidate[cand] = 0.0
            else:
                model = CANDIDATE_MODEL_MAP.get(cand, "")
                per_candidate[cand] = round(estimate_image_cost(model, total_images), 6)
    else:
        per_candidate["s3"] = 0.0

    return per_candidate


def _read_image_bytes(dataset_path: Path, image_file: str | None, fallback: str) -> bytes:
    if image_file:
        p = dataset_path.parent / image_file
        if p.is_file():
            return p.read_bytes()
    return fallback.encode("utf-8")


async def run_s1(
    dataset_path: Path,
    candidates: list[str] | None = None,
    max_spend_usd: float = 1.00,
    ledger: UsageLedger | None = None,
) -> str:
    candidate_list = candidates or ["fake"]
    records: list[dict[str, Any]] = json.loads(dataset_path.read_text(encoding="utf-8"))
    cumulative_spend = 0.0

    rows_md: list[str] = [
        "# Spike S1 Report — Detection & Attributes\n",
        f"- **Dataset screenshots:** {len(records)}",
        f"- **Run max spend budget (`--max-spend-usd`):** ${max_spend_usd:.4f}\n",
        "| Candidate | Slot Acc | Colour Acc | Pattern Acc | Mean Latency (ms) | Total Cost (USD) | Status |",
        "|---|---:|---:|---:|---:|---:|---|",
    ]

    for cand in candidate_list:
        detector, extractor = build_s1_candidate(cand)
        total_garments = 0
        slot_hits = 0
        color_hits = 0
        pattern_hits = 0
        cand_cost = 0.0
        halted = False
        t0 = time.perf_counter()

        for row in records:
            if cumulative_spend >= max_spend_usd:
                halted = True
                break
            payload = _read_image_bytes(
                dataset_path,
                row.get("image_file"),
                str(row.get("image_hint", "western")),
            )
            det_res = await detector.detect(payload)
            if ledger:
                ledger.record("spike-runner", "spike", det_res.usage, succeeded=True)
            cand_cost += det_res.usage.estimated_cost_usd
            cumulative_spend += det_res.usage.estimated_cost_usd
            expected = row.get("expected_garments", [])
            for idx, exp in enumerate(expected):
                total_garments += 1
                if idx < len(det_res.value):
                    det = det_res.value[idx]
                    attrs = det.attributes
                    if attrs is None:
                        if cumulative_spend >= max_spend_usd:
                            halted = True
                            break
                        ext_res = await extractor.extract(payload, slot_hint=det.slot)
                        if ledger:
                            ledger.record("spike-runner", "spike", ext_res.usage, succeeded=True)
                        cand_cost += ext_res.usage.estimated_cost_usd
                        cumulative_spend += ext_res.usage.estimated_cost_usd
                        attrs = ext_res.value
                    if attrs.slot == exp["slot"]:
                        slot_hits += 1
                    if _color_family(attrs.primary_color.name) == _color_family(exp["primary_color"]):
                        color_hits += 1
                    if attrs.pattern == exp["pattern"]:
                        pattern_hits += 1
            if halted:
                break

        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        denom = max(total_garments, 1)
        slot_acc = slot_hits / denom
        col_acc = color_hits / denom
        pat_acc = pattern_hits / denom
        mean_ms = elapsed_ms / max(len(records), 1)
        status = (
            "HALTED_MAX_SPEND"
            if halted
            else ("PASS" if slot_acc >= 0.85 and col_acc >= 0.80 and pat_acc >= 0.70 else "BELOW_BAR")
        )
        rows_md.append(
            f"| `{cand}` | {slot_acc:.1%} | {col_acc:.1%} | {pat_acc:.1%} | {mean_ms:.1f} | ${cand_cost:.4f} | {status} |"
        )

    return "\n".join(rows_md) + "\n"


async def run_s2(
    dataset_path: Path,
    candidates: list[str] | None = None,
    max_spend_usd: float = 1.00,
    ledger: UsageLedger | None = None,
) -> str:
    candidate_list = candidates or ["fake"]
    data = json.loads(dataset_path.read_text(encoding="utf-8"))
    raw_wardrobe = data["wardrobe"]
    wardrobe = [WardrobeItem(**w) for w in raw_wardrobe]
    queries = data["queries"]
    cumulative_spend = 0.0

    attr_only_weights = {"embedding": 0.0, "color": 0.60, "pattern": 0.20, "fit_style": 0.20}

    rows_md: list[str] = [
        "# Spike S2 Report — Wardrobe Matching Quality\n",
        f"- **Queries evaluated:** {len(queries)} (wardrobe size: {len(wardrobe)})",
        f"- **Run max spend budget (`--max-spend-usd`):** ${max_spend_usd:.4f}\n",
        "| Candidate | Mode | Top-3 Recall | Mean Latency (ms) | Total Cost (USD) | Status (bar >= 75%) |",
        "|---|---|---:|---:|---:|---|",
    ]

    # 1. Attribute-only baseline
    t0 = time.perf_counter()
    attr_hits = 0
    for q in queries:
        det = DetectedGarment(
            id=q["id"],
            slot=q["slot"],
            confidence=0.95,
            attributes=GarmentAttributes(**q["attributes"]),
            embedding=None,
        )
        results, _ = match_detected_garments([det], wardrobe, weights_override=attr_only_weights)
        top3_ids = []
        if results:
            if results[0].best_match.wardrobe_item_id:
                top3_ids.append(results[0].best_match.wardrobe_item_id)
            top3_ids.extend(a.wardrobe_item_id for a in results[0].alternatives[:2] if a.wardrobe_item_id)
        if any(wid in set(q["acceptable_ids"]) for wid in top3_ids):
            attr_hits += 1
    attr_ms = ((time.perf_counter() - t0) * 1000.0) / max(len(queries), 1)
    attr_recall = attr_hits / max(len(queries), 1)
    rows_md.append(
        f"| `baseline` | `attribute_only` | {attr_recall:.1%} | {attr_ms:.1f} | $0.0000 | {'PASS' if attr_recall >= 0.75 else 'BELOW_BAR'} |"
    )

    # 2. Hybrid scoring per embedding candidate
    for cand in candidate_list:
        embedder = build_s2_embedder(cand)
        hits = 0
        cand_cost = 0.0
        halted = False
        t1 = time.perf_counter()

        cand_wardrobe: list[WardrobeItem] = []
        for idx, item in enumerate(wardrobe):
            if item.embedding is not None:
                cand_wardrobe.append(item)
                continue
            if cumulative_spend >= max_spend_usd:
                halted = True
                break
            img_bytes = _read_image_bytes(
                dataset_path,
                raw_wardrobe[idx].get("image_file"),
                item.id,
            )
            emb_res = await embedder.embed(img_bytes)
            if ledger:
                ledger.record("spike-runner", "spike", emb_res.usage, succeeded=True)
            cand_cost += emb_res.usage.estimated_cost_usd
            cumulative_spend += emb_res.usage.estimated_cost_usd
            cand_wardrobe.append(item.model_copy(update={"embedding": emb_res.value}))

        for q in queries:
            if halted or cumulative_spend >= max_spend_usd:
                halted = True
                break
            q_emb = q.get("embedding")
            if q_emb is None:
                q_bytes = _read_image_bytes(dataset_path, q.get("image_file"), q["id"])
                emb_res = await embedder.embed(q_bytes)
                if ledger:
                    ledger.record("spike-runner", "spike", emb_res.usage, succeeded=True)
                q_emb = emb_res.value
                cand_cost += emb_res.usage.estimated_cost_usd
                cumulative_spend += emb_res.usage.estimated_cost_usd

            det = DetectedGarment(
                id=q["id"],
                slot=q["slot"],
                confidence=0.95,
                attributes=GarmentAttributes(**q["attributes"]),
                embedding=q_emb,
            )
            results, _ = match_detected_garments([det], cand_wardrobe)
            top3_ids = []
            if results:
                if results[0].best_match.wardrobe_item_id:
                    top3_ids.append(results[0].best_match.wardrobe_item_id)
                top3_ids.extend(
                    a.wardrobe_item_id for a in results[0].alternatives[:2] if a.wardrobe_item_id
                )
            if any(wid in set(q["acceptable_ids"]) for wid in top3_ids):
                hits += 1

        elapsed_ms = ((time.perf_counter() - t1) * 1000.0) / max(len(queries), 1)
        recall_at_3 = hits / max(len(queries), 1)
        status = (
            "HALTED_MAX_SPEND"
            if halted
            else ("PASS" if recall_at_3 >= 0.75 else "BELOW_BAR")
        )
        rows_md.append(
            f"| `{cand}` | `hybrid` | {recall_at_3:.1%} | {elapsed_ms:.1f} | ${cand_cost:.4f} | {status} |"
        )

    return "\n".join(rows_md) + "\n"


async def run_s3(dataset_path: Path) -> str:
    cap = monthly_spend_cap_usd()
    if cap <= 10.0:
        raise RuntimeError(
            f"S3 (try-on) is blocked by D-015 while monthly cap is ${cap:.2f} (<= $10.00). "
            "Tiger must raise FASHION_TWIN_MONTHLY_SPEND_CAP_USD explicitly before running S3."
        )

    bundle = get_providers("fake")
    data = json.loads(dataset_path.read_text(encoding="utf-8"))
    trains_by_default = getattr(bundle.tryon, "trains_on_user_photos_by_default", True)
    if trains_by_default:
        return (
            "# Spike S3 Report — Try-On Bake-Off\n\n"
            "- **DISQUALIFIED:** Candidate trains on user photos by default (Decisions section 4).\n"
        )

    total_cost = 0.0
    t0 = time.perf_counter()
    for row in data:
        res = await bundle.tryon.generate_tryon(
            row.get("person_hint", "p").encode(),
            [g.encode() for g in row.get("garments", ["g1"])],
        )
        total_cost += res.usage.estimated_cost_usd
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    return (
        "# Spike S3 Report — Try-On Bake-Off\n\n"
        f"- **Combinations run:** {len(data)}\n"
        "- **Data-retention & training gate:** PASS (no default training on user photos)\n"
        f"- **Total latency:** {elapsed_ms:.1f} ms\n"
        f"- **Estimated cost:** ${total_cost:.4f}\n"
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Fashion Twin R0 Spike Harness")
    parser.add_argument("--spike", choices=["s1", "s2", "s3"], required=True)
    parser.add_argument("--dataset", type=Path, required=False, help="Path to s1.json / s2.json / s3.json (optional with --dry-run)")
    parser.add_argument("--candidates", type=str, default="fake", help="Comma-separated candidate IDs")
    parser.add_argument("--max-spend-usd", type=float, default=1.00, help="Hard spend cap per spike run (D-015)")
    parser.add_argument("--yes", action="store_true", help="Confirm projected live spike spend")
    parser.add_argument("--dry-run", action="store_true", help="Run full spike pipeline on 5 synthetic rows from CSV -> JSON -> fake evaluation")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(argv)

    if args.max_spend_usd <= 0:
        print("ERROR: --max-spend-usd must be > 0", file=sys.stderr)
        return 2

    if not args.dry_run and not args.dataset:
        print("ERROR: --dataset is required unless --dry-run is specified", file=sys.stderr)
        return 2

    cand_list = [c.strip() for c in args.candidates.split(",") if c.strip()]

    if args.dry_run and args.spike in ("s1", "s2"):
        with tempfile.TemporaryDirectory() as tmp_str:
            tmp_dir = Path(tmp_str)
            s1_json, s2_json = verify_five_fake_rows_roundtrip(tmp_dir)
            ds_path = s1_json if args.spike == "s1" else s2_json
            store = InMemoryStore()
            ledger = UsageLedger(store)
            if args.spike == "s1":
                body = asyncio.run(run_s1(ds_path, ["fake"], args.max_spend_usd, ledger))
                live_cands = ["gemini_vlm", "openai_vlm", "anthropic_vlm", "open_seg_hf"]
                full_scale = 100
                scale_label = "100 screenshots"
            else:
                body = asyncio.run(run_s2(ds_path, ["fake"], args.max_spend_usd, ledger))
                live_cands = ["jina_clip_v2", "fashion_siglip_hf"]
                full_scale = 100  # 60 wardrobe + 40 queries
                scale_label = "60 wardrobe + 40 queries"

            proj_5 = estimate_spike_run_cost(args.spike, ds_path, live_cands)
            proj_lines = [
                "",
                "> **DRY-RUN SAMPLE REPORT (5 FAKE ITEMS — FORMAT PREVIEW ONLY)**",
                "> Generated end-to-end from 5 synthetic `taxonomy.json` v1.1.0 CSV rows (`kurta`, `pyjama`, `saree`, `joggers`, `tie`).",
                "",
                f"## Projected Vendor Cost Preview (`D-015`, full R0 scale = {scale_label})",
                "",
                "| Candidate | Model | Projected 5-Item Cost (USD) | Projected Full R0 Cost (USD) |",
                "|---|---|---:|---:|",
            ]
            for c in live_cands:
                c5 = proj_5.get(c, 0.0)
                n_ds = len(json.loads(ds_path.read_text(encoding="utf-8"))) if args.spike == "s1" else 10
                c_full = (c5 / max(n_ds, 1)) * full_scale
                proj_lines.append(
                    f"| `{c}` | `{CANDIDATE_MODEL_MAP.get(c, c)}` | ${c5:.4f} | ${c_full:.4f} |"
                )
            report = body + "\n".join(proj_lines) + "\n"
    elif args.spike == "s3":
        assert args.dataset is not None
        try:
            report = asyncio.run(run_s3(args.dataset))
        except RuntimeError as exc:
            print(f"BLOCKED: {exc}", file=sys.stderr)
            return 2
    else:
        assert args.dataset is not None
        has_live = any(c != "fake" for c in cand_list)
        if has_live:
            proj = estimate_spike_run_cost(args.spike, args.dataset, cand_list)
            total_proj = sum(proj.values())
            print("Projected spike run cost (D-015):")
            for k, v in proj.items():
                print(f"  - {k}: ${v:.4f}")
            print(f"  Total projected: ${total_proj:.4f} | --max-spend-usd: ${args.max_spend_usd:.4f} | Monthly cap: ${monthly_spend_cap_usd():.2f}")
            if not args.yes:
                print("Live spike run requires --yes after reviewing projected cost.", file=sys.stderr)
                return 2

        store = InMemoryStore()
        ledger = UsageLedger(store)
        if args.spike == "s1":
            report = asyncio.run(run_s1(args.dataset, cand_list, args.max_spend_usd, ledger))
        else:
            report = asyncio.run(run_s2(args.dataset, cand_list, args.max_spend_usd, ledger))

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(report, encoding="utf-8")
    print(report)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
