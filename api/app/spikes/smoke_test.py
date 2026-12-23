"""1-Image Live Provider Smoke-Test CLI for R0 S1/S2 Candidates (Day 1 [B.2], D-015).

Checks vendor API key environment variables, prints projected 1-image cost,
enforces `--max-spend-usd` and `--yes`, and logs ONLY status code, latency, and cost.
Never commits or prints API keys or image payloads.
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys
import time
from dataclasses import dataclass
from typing import Any

from app.providers.adapters import estimate_image_cost, estimate_token_cost
from app.providers.registry import build_s1_candidate, build_s2_embedder
from app.spikes.harness import CANDIDATE_MODEL_MAP

TINY_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x06\x00\x00\x00\x1f\x15c4\x00\x00\x00\rIDATx\x9cc`\x00\x00\x00"
    b"\x02\x00\x01H\xaf\xa4q\x00\x00\x00\x00IEND\xaeB`\x82"
)

CANDIDATE_ENV_KEYS: dict[str, tuple[str, ...]] = {
    "gemini_vlm": ("GEMINI_API_KEY", "GOOGLE_API_KEY"),
    "openai_vlm": ("OPENAI_API_KEY",),
    "anthropic_vlm": ("ANTHROPIC_API_KEY",),
    "open_seg_hf": ("HF_API_KEY", "OPEN_SEG_API_KEY"),
    "jina_clip_v2": ("JINA_API_KEY",),
    "fashion_siglip_hf": ("HF_API_KEY",),
}


@dataclass
class SmokeResult:
    candidate: str
    status: str
    http_status: int | None
    latency_ms: float
    cost_usd: float


def projected_one_image_cost(candidate: str) -> float:
    model = CANDIDATE_MODEL_MAP.get(candidate, "")
    if candidate in ("gemini_vlm", "openai_vlm", "anthropic_vlm"):
        return round(estimate_token_cost(model, 1200, 350), 6)
    return round(estimate_image_cost(model, 1), 6)


def _has_env_key(candidate: str) -> bool:
    for var in CANDIDATE_ENV_KEYS.get(candidate, ()):
        val = os.getenv(var, "").strip()
        if val and not val.startswith("<"):
            return True
    return False


async def run_smoke_for_candidate(candidate: str) -> SmokeResult:
    if not _has_env_key(candidate):
        return SmokeResult(
            candidate=candidate,
            status="BLOCKED_MISSING_ENV_KEY",
            http_status=None,
            latency_ms=0.0,
            cost_usd=0.0,
        )

    t0 = time.perf_counter()
    try:
        if candidate in ("jina_clip_v2", "fashion_siglip_hf"):
            embedder = build_s2_embedder(candidate)
            res = await embedder.embed(TINY_PNG)
            cost = res.usage.estimated_cost_usd
        else:
            detector, _ = build_s1_candidate(candidate)
            res = await detector.detect(TINY_PNG)
            cost = res.usage.estimated_cost_usd
        ms = round((time.perf_counter() - t0) * 1000.0, 1)
        return SmokeResult(candidate=candidate, status="OK", http_status=200, latency_ms=ms, cost_usd=cost)
    except Exception as exc:
        ms = round((time.perf_counter() - t0) * 1000.0, 1)
        resp: Any = getattr(exc, "response", None)
        code = int(resp.status_code) if resp is not None and hasattr(resp, "status_code") else None
        return SmokeResult(
            candidate=candidate,
            status=f"ERROR_{type(exc).__name__}",
            http_status=code,
            latency_ms=ms,
            cost_usd=0.0,
        )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="R0 1-Image Live Provider Smoke Test (D-015)")
    parser.add_argument(
        "--candidates",
        type=str,
        default="gemini_vlm,openai_vlm,anthropic_vlm,open_seg_hf,jina_clip_v2,fashion_siglip_hf",
    )
    parser.add_argument("--max-spend-usd", type=float, default=0.05)
    parser.add_argument("--yes", action="store_true", help="Confirm projected 1-image smoke-test spend")
    args = parser.parse_args(argv)

    if args.max_spend_usd <= 0:
        print("ERROR: --max-spend-usd must be > 0", file=sys.stderr)
        return 2

    cands = [c.strip() for c in args.candidates.split(",") if c.strip()]
    projected = {c: projected_one_image_cost(c) for c in cands}
    total_proj = sum(projected.values())
    print(f"Projected 1-image smoke-test cost: ${total_proj:.5f} (cap: ${args.max_spend_usd:.4f})")
    if total_proj > args.max_spend_usd:
        print("ABORT: Projected smoke-test cost exceeds --max-spend-usd.", file=sys.stderr)
        return 2

    if not args.yes:
        print("Smoke test requires --yes to invoke live vendor APIs.", file=sys.stderr)
        return 2

    results = [asyncio.run(run_smoke_for_candidate(c)) for c in cands]
    for r in results:
        print(
            f"  {r.candidate}: status={r.status} | http={r.http_status} | latency={r.latency_ms}ms | cost=${r.cost_usd:.5f}"
        )
    return 0 if any(r.status == "OK" for r in results) else 3


if __name__ == "__main__":
    raise SystemExit(main())
