"""Tests for D-016 blank human labelling templates and CSV-to-JSON validator/converter."""

from __future__ import annotations

from pathlib import Path

import pytest
from openpyxl import load_workbook

from app.spikes.harness import run_s1, run_s2
from app.spikes.labelling import (
    COLOR_FAMILIES,
    convert_s1_csv,
    convert_s2_csvs,
    generate_templates,
)


def test_generated_templates_are_blank_with_taxonomy_dropdowns(tmp_path: Path) -> None:
    files = generate_templates(tmp_path)
    names = {p.name for p in files}
    assert names == {
        "s1_labels_template.csv",
        "s2_wardrobe_template.csv",
        "s2_queries_template.csv",
        "fashion_twin_labelling_template.xlsx",
    }

    # Every CSV must have ONLY the header row (zero pre-filled rows per D-016)
    for csv_name in ("s1_labels_template.csv", "s2_wardrobe_template.csv", "s2_queries_template.csv"):
        lines = (tmp_path / csv_name).read_text(encoding="utf-8").splitlines()
        assert len(lines) == 1

    wb = load_workbook(tmp_path / "fashion_twin_labelling_template.xlsx")
    assert set(wb.sheetnames) == {"S1_Screenshots", "S2_Wardrobe", "S2_Queries", "Taxonomy_Lists"}
    assert wb["S1_Screenshots"].max_row == 1
    assert wb["S2_Wardrobe"].max_row == 1
    assert wb["S2_Queries"].max_row == 1
    assert len(wb["S1_Screenshots"].data_validations.dataValidation) == 3
    assert wb["Taxonomy_Lists"].cell(row=2, column=2).value in COLOR_FAMILIES


async def test_convert_s1_and_s2_valid_and_rejects_bad_rows(tmp_path: Path) -> None:
    s1_csv = tmp_path / "s1.csv"
    s1_csv.write_text(
        "image_file,slot,colour_family,pattern\n"
        "look1.jpg,top,white,solid\n"
        "look1.jpg,bottom,beige,solid\n"
        "look1.jpg,footwear,white,solid\n",
        encoding="utf-8",
    )
    s1_out = tmp_path / "s1.json"
    s1_data = convert_s1_csv(s1_csv, s1_out)
    assert len(s1_data) == 1
    assert len(s1_data[0]["expected_garments"]) == 3
    r1 = await run_s1(s1_out)
    assert "100.0%" in r1

    w_csv = tmp_path / "w.csv"
    w_csv.write_text(
        "item_id,image_file,slot,colour_family,pattern,family,category,fit\n"
        "w1,w1.jpg,top,ivory,embroidered,indian,kurta,regular\n",
        encoding="utf-8",
    )
    q_csv = tmp_path / "q.csv"
    q_csv.write_text(
        "query_id,image_file,slot,colour_family,pattern,acceptable_item_ids,family,category,fit\n"
        "q1,q1.jpg,top,ivory,embroidered,w1,indian,kurta,regular\n",
        encoding="utf-8",
    )
    s2_out = tmp_path / "s2.json"
    s2_data = convert_s2_csvs(w_csv, q_csv, s2_out)
    assert len(s2_data["wardrobe"]) == 1
    r2 = await run_s2(s2_out)
    assert "100.0%" in r2

    # Bad S1 row must fail and report exact row number
    bad_s1 = tmp_path / "bad_s1.csv"
    bad_s1.write_text(
        "image_file,slot,colour_family,pattern\n"
        "look1.jpg,shoe,neon_green,polka\n",
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="Row 2"):
        convert_s1_csv(bad_s1, tmp_path / "nope.json")

    # Bad S2 row (category slot mismatch + unknown acceptable_item_id)
    bad_q = tmp_path / "bad_q.csv"
    bad_q.write_text(
        "query_id,image_file,slot,colour_family,pattern,acceptable_item_ids,family,category,fit\n"
        "q1,q1.jpg,top,ivory,solid,missing_id,indian,saree,regular\n",
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="Query row 2"):
        convert_s2_csvs(w_csv, bad_q, tmp_path / "nope2.json")


def test_five_fake_rows_roundtrip_matches_v110_dropdowns(tmp_path: Path) -> None:
    from app.spikes.labelling import verify_five_fake_rows_roundtrip

    s1_json, s2_json = verify_five_fake_rows_roundtrip(tmp_path)
    assert s1_json.is_file() and s2_json.is_file()
    import json

    s1_data = json.loads(s1_json.read_text(encoding="utf-8"))
    s2_data = json.loads(s2_json.read_text(encoding="utf-8"))
    assert sum(len(x["expected_garments"]) for x in s1_data) == 5
    assert len(s2_data["wardrobe"]) == 5
    assert len(s2_data["queries"]) == 5
    cats = {w["attributes"]["category"] for w in s2_data["wardrobe"]}
    assert {"kurta", "pyjama", "saree", "joggers", "tie"} == cats
