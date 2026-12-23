"""Tests for the R0 Spike Harness (S1, S2, S3) using synthetic fixtures."""

from __future__ import annotations

import json
from pathlib import Path

from app.providers.fakes import deterministic_vector
from app.spikes.harness import run_s1, run_s2, run_s3


async def test_spike_harness_s1_s2_s3(tmp_path: Path) -> None:
    s1_file = tmp_path / "s1.json"
    s1_file.write_text(
        json.dumps(
            [
                {
                    "image_hint": "western_casual",
                    "expected_garments": [
                        {"slot": "top", "primary_color": "white", "pattern": "solid"},
                        {"slot": "bottom", "primary_color": "beige", "pattern": "solid"},
                        {"slot": "footwear", "primary_color": "white", "pattern": "solid"},
                    ],
                }
            ]
        ),
        encoding="utf-8",
    )
    r1 = await run_s1(s1_file)
    assert "100.0%" in r1
    assert "`fake`" in r1

    s2_file = tmp_path / "s2.json"
    vec = deterministic_vector(b"white-shirt")
    s2_file.write_text(
        json.dumps(
            {
                "wardrobe": [
                    {
                        "id": "w1",
                        "user_id": "u1",
                        "embedding": vec,
                        "attributes": {
                            "slot": "top",
                            "family": "western",
                            "category": "shirt",
                            "primary_color": {"name": "white", "hex": "#FFFFFF"},
                            "pattern": "solid",
                            "fit": "regular",
                            "formality": 2,
                        },
                    }
                ],
                "queries": [
                    {
                        "id": "q1",
                        "slot": "top",
                        "embedding": vec,
                        "acceptable_ids": ["w1"],
                        "attributes": {
                            "slot": "top",
                            "family": "western",
                            "category": "shirt",
                            "primary_color": {"name": "white", "hex": "#FFFFFF"},
                            "pattern": "solid",
                            "fit": "regular",
                            "formality": 2,
                        },
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    r2 = await run_s2(s2_file)
    assert "`attribute_only`" in r2
    assert "`hybrid`" in r2
    assert "100.0%" in r2

    s3_file = tmp_path / "s3.json"
    s3_file.write_text(json.dumps([{"person_hint": "p1", "garments": ["g1", "g2"]}]), encoding="utf-8")

    import pytest
    from app.spikes.harness import main as harness_main

    # D-015: S3 blocked while monthly cap <= $10.00
    with pytest.raises(RuntimeError, match="blocked by D-015"):
        await run_s3(s3_file)

    # D-015: Live spike run requires --yes after printing projected cost
    rc = harness_main([
        "--spike", "s1",
        "--dataset", str(s1_file),
        "--candidates", "gemini_vlm",
        "--max-spend-usd", "0.50",
        "--out", str(tmp_path / "out.md"),
    ])
    assert rc == 2


def test_dry_run_s1_and_s2_from_sync_cli(tmp_path: Path) -> None:
    from app.spikes.harness import main as harness_main

    # Day 1 [B.3]: --dry-run generates S1 & S2 sample reports from 5 fake CSV rows
    dry_s1 = tmp_path / "dry-s1.md"
    dry_s2 = tmp_path / "dry-s2.md"
    assert harness_main(["--spike", "s1", "--dry-run", "--out", str(dry_s1)]) == 0
    assert harness_main(["--spike", "s2", "--dry-run", "--out", str(dry_s2)]) == 0
    assert "DRY-RUN SAMPLE REPORT" in dry_s1.read_text(encoding="utf-8")
    assert "DRY-RUN SAMPLE REPORT" in dry_s2.read_text(encoding="utf-8")


async def test_smoke_test_enforces_yes_cap_and_logs_metrics(monkeypatch, tmp_path: Path) -> None:
    import httpx
    from app.providers.adapters.vlm_candidates import GeminiVLMAdapter
    from app.spikes.smoke_test import main as smoke_main, run_smoke_for_candidate

    # Without --yes, must abort with code 2
    assert smoke_main(["--candidates", "gemini_vlm", "--max-spend-usd", "0.05"]) == 2
    # Over max-spend-usd, must abort with code 2
    assert smoke_main(["--candidates", "gemini_vlm", "--max-spend-usd", "0.00001", "--yes"]) == 2

    # Missing key returns BLOCKED_MISSING_ENV_KEY
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    blocked = await run_smoke_for_candidate("gemini_vlm")
    assert blocked.status == "BLOCKED_MISSING_ENV_KEY"

    # Mocked live vendor call records status 200, latency, and cost
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "text": json.dumps(
                                        {
                                            "garments": [
                                                {
                                                    "slot": "top",
                                                    "bbox": [0.1, 0.1, 0.9, 0.9],
                                                    "confidence": 0.95,
                                                }
                                            ]
                                        }
                                    )
                                }
                            ]
                        }
                    }
                ],
                "usageMetadata": {"promptTokenCount": 1000, "candidatesTokenCount": 200},
            },
        )

    monkeypatch.setenv("GEMINI_API_KEY", "fake-test-key-for-mock")
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
        monkeypatch.setattr(
            "app.spikes.smoke_test.build_s1_candidate",
            lambda _c: (GeminiVLMAdapter(api_key="fake-test-key-for-mock", client=http), None),
        )
        ok = await run_smoke_for_candidate("gemini_vlm")
    assert ok.status == "OK"
    assert ok.http_status == 200
    assert ok.cost_usd > 0

