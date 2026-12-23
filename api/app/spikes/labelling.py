"""D-016 Human Labelling Templates & Taxonomy-Validating CSV-to-JSON Converter.

Usage:
  python -m app.spikes.labelling generate-templates --out-dir ../docs/spike-templates
  python -m app.spikes.labelling convert-s1 --csv s1_labels.csv --out s1.json
  python -m app.spikes.labelling convert-s2 --wardrobe-csv s2_wardrobe.csv --queries-csv s2_queries.csv --out s2.json
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Font
from openpyxl.worksheet.datavalidation import DataValidation

from app.taxonomy import load_taxonomy

COLOR_FAMILIES: dict[str, str] = {
    "black": "#111111",
    "white": "#FAFAFA",
    "ivory": "#FAF6EB",
    "grey": "#808080",
    "beige": "#D8C3A5",
    "tan": "#C19A6B",
    "brown": "#6F4E37",
    "navy": "#1D3557",
    "blue": "#2563EB",
    "sky_blue": "#7DD3FC",
    "teal": "#0D9488",
    "green": "#15803D",
    "olive": "#556B2F",
    "yellow": "#EAB308",
    "mustard": "#CA8A04",
    "orange": "#EA580C",
    "red": "#DC2626",
    "maroon": "#800020",
    "pink": "#EC4899",
    "purple": "#7E22CE",
    "gold": "#D4AF37",
    "silver": "#C0C0C0",
    "multi": "#888888",
}

S1_HEADERS = ["image_file", "slot", "colour_family", "pattern"]
S2_WARDROBE_HEADERS = ["item_id", "image_file", "slot", "colour_family", "pattern", "family", "category", "fit"]
S2_QUERIES_HEADERS = ["query_id", "image_file", "slot", "colour_family", "pattern", "acceptable_item_ids", "family", "category", "fit"]


def generate_templates(out_dir: Path) -> list[Path]:
    """Generate 100% blank CSV & XLSX templates with dropdowns from taxonomy.json (D-016)."""
    tax = load_taxonomy()
    out_dir.mkdir(parents=True, exist_ok=True)
    created: list[Path] = []

    # 1. Blank CSVs (header row only — zero pre-filled rows)
    csv_specs = [
        ("s1_labels_template.csv", S1_HEADERS),
        ("s2_wardrobe_template.csv", S2_WARDROBE_HEADERS),
        ("s2_queries_template.csv", S2_QUERIES_HEADERS),
    ]
    for filename, headers in csv_specs:
        p = out_dir / filename
        with p.open("w", encoding="utf-8", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(headers)
        created.append(p)

    # 2. XLSX workbook with clickable dropdowns drawn from taxonomy.json
    wb = Workbook()
    ws_s1 = wb.active
    assert ws_s1 is not None
    ws_s1.title = "S1_Screenshots"
    ws_s2w = wb.create_sheet("S2_Wardrobe")
    ws_s2q = wb.create_sheet("S2_Queries")
    ws_lists = wb.create_sheet("Taxonomy_Lists")

    bold = Font(bold=True)
    for ws, headers in ((ws_s1, S1_HEADERS), (ws_s2w, S2_WARDROBE_HEADERS), (ws_s2q, S2_QUERIES_HEADERS)):
        ws.append(headers)
        for cell in ws[1]:
            cell.font = bold

    slots = list(tax["slots"])
    colors = list(COLOR_FAMILIES.keys())
    patterns = list(tax["patterns"])
    families = list(tax["families"])
    categories = [c["id"] for c in tax["categories"]]
    fits = list(tax["fits"])

    list_columns = [
        ("slots", slots),
        ("colour_families", colors),
        ("patterns", patterns),
        ("families", families),
        ("categories", categories),
        ("fits", fits),
    ]
    for col_idx, (title, values) in enumerate(list_columns, start=1):
        ws_lists.cell(row=1, column=col_idx, value=title).font = bold
        for r_idx, val in enumerate(values, start=2):
            ws_lists.cell(row=r_idx, column=col_idx, value=val)
    ws_lists.sheet_state = "hidden"

    def _add_dv(ws: Any, col_letter: str, list_col_letter: str, count: int) -> None:
        dv = DataValidation(
            type="list",
            formula1=f"=Taxonomy_Lists!${list_col_letter}$2:${list_col_letter}${count + 1}",
            allow_blank=False,
        )
        dv.error = "Select a valid value from taxonomy.json."
        dv.errorTitle = "Invalid Taxonomy Value"
        ws.add_data_validation(dv)
        dv.add(f"{col_letter}2:{col_letter}500")

    # S1 dropdowns: slot (B), colour_family (C), pattern (D)
    _add_dv(ws_s1, "B", "A", len(slots))
    _add_dv(ws_s1, "C", "B", len(colors))
    _add_dv(ws_s1, "D", "C", len(patterns))

    # S2_Wardrobe dropdowns: slot (C), colour_family (D), pattern (E), family (F), category (G), fit (H)
    _add_dv(ws_s2w, "C", "A", len(slots))
    _add_dv(ws_s2w, "D", "B", len(colors))
    _add_dv(ws_s2w, "E", "C", len(patterns))
    _add_dv(ws_s2w, "F", "D", len(families))
    _add_dv(ws_s2w, "G", "E", len(categories))
    _add_dv(ws_s2w, "H", "F", len(fits))

    # S2_Queries dropdowns: slot (C), colour_family (D), pattern (E), family (G), category (H), fit (I)
    _add_dv(ws_s2q, "C", "A", len(slots))
    _add_dv(ws_s2q, "D", "B", len(colors))
    _add_dv(ws_s2q, "E", "C", len(patterns))
    _add_dv(ws_s2q, "G", "D", len(families))
    _add_dv(ws_s2q, "H", "E", len(categories))
    _add_dv(ws_s2q, "I", "F", len(fits))

    xlsx_path = out_dir / "fashion_twin_labelling_template.xlsx"
    wb.save(xlsx_path)
    created.append(xlsx_path)
    return created


def convert_s1_csv(csv_path: Path, out_path: Path) -> list[dict[str, Any]]:
    """Validate S1 CSV rows against taxonomy.json and write s1.json."""
    tax = load_taxonomy()
    valid_slots = set(tax["slots"])
    valid_patterns = set(tax["patterns"])
    errors: list[str] = []
    grouped: dict[str, list[dict[str, str]]] = defaultdict(list)

    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        for row_num, row in enumerate(reader, start=2):
            img = (row.get("image_file") or "").strip()
            slot = (row.get("slot") or "").strip()
            color = (row.get("colour_family") or "").strip().lower()
            pattern = (row.get("pattern") or "").strip()

            if not any([img, slot, color, pattern]):
                continue
            if not img:
                errors.append(f"Row {row_num}: missing image_file")
            if slot not in valid_slots:
                errors.append(f"Row {row_num}: invalid slot {slot!r} (allowed: {sorted(valid_slots)})")
            if color not in COLOR_FAMILIES:
                errors.append(f"Row {row_num}: invalid colour_family {color!r} (allowed: {sorted(COLOR_FAMILIES)})")
            if pattern not in valid_patterns:
                errors.append(f"Row {row_num}: invalid pattern {pattern!r} (allowed: {sorted(valid_patterns)})")

            if img and slot in valid_slots and color in COLOR_FAMILIES and pattern in valid_patterns:
                grouped[img].append({"slot": slot, "primary_color": color, "pattern": pattern})

    if errors:
        raise ValueError("S1 CSV validation failed:\n" + "\n".join(errors))
    if not grouped:
        raise ValueError("S1 CSV validation failed: no data rows found.")

    payload = [
        {"image_file": img, "image_hint": img, "expected_garments": garments}
        for img, garments in grouped.items()
    ]
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return payload


def convert_s2_csvs(wardrobe_csv: Path, queries_csv: Path, out_path: Path) -> dict[str, Any]:
    """Validate S2 wardrobe & queries CSVs against taxonomy.json and write s2.json."""
    tax = load_taxonomy()
    valid_slots = set(tax["slots"])
    valid_patterns = set(tax["patterns"])
    valid_families = set(tax["families"])
    valid_fits = set(tax["fits"])
    cat_by_id = {c["id"]: c for c in tax["categories"]}
    default_cat_for_slot = {
        "top": "shirt",
        "bottom": "trousers",
        "one_piece": "dress",
        "outer": "jacket",
        "footwear": "sneakers",
        "bag": "handbag",
        "accessory": "watch",
    }

    errors: list[str] = []
    wardrobe_items: list[dict[str, Any]] = []
    wardrobe_slot_by_id: dict[str, str] = {}

    with wardrobe_csv.open("r", encoding="utf-8-sig", newline="") as f:
        for row_num, row in enumerate(csv.DictReader(f), start=2):
            iid = (row.get("item_id") or "").strip()
            img = (row.get("image_file") or "").strip()
            slot = (row.get("slot") or "").strip()
            color = (row.get("colour_family") or "").strip().lower()
            pattern = (row.get("pattern") or "").strip()
            family = (row.get("family") or "universal").strip()
            category = (row.get("category") or "").strip()
            fit = (row.get("fit") or "regular").strip()

            if not any([iid, img, slot, color, pattern]):
                continue
            if not iid:
                errors.append(f"Wardrobe row {row_num}: missing item_id")
            if slot not in valid_slots:
                errors.append(f"Wardrobe row {row_num}: invalid slot {slot!r}")
            if color not in COLOR_FAMILIES:
                errors.append(f"Wardrobe row {row_num}: invalid colour_family {color!r}")
            if pattern not in valid_patterns:
                errors.append(f"Wardrobe row {row_num}: invalid pattern {pattern!r}")
            if family not in valid_families:
                errors.append(f"Wardrobe row {row_num}: invalid family {family!r}")
            if fit not in valid_fits:
                errors.append(f"Wardrobe row {row_num}: invalid fit {fit!r}")
            if category:
                if category not in cat_by_id:
                    errors.append(f"Wardrobe row {row_num}: unknown category {category!r}")
                elif slot in valid_slots and cat_by_id[category]["slot"] != slot:
                    errors.append(
                        f"Wardrobe row {row_num}: category {category!r} belongs to slot {cat_by_id[category]['slot']!r}, not {slot!r}"
                    )

            if iid and slot in valid_slots and color in COLOR_FAMILIES and pattern in valid_patterns:
                wardrobe_slot_by_id[iid] = slot
                wardrobe_items.append(
                    {
                        "id": iid,
                        "user_id": "spike-s2",
                        "image_file": img or None,
                        "attributes": {
                            "slot": slot,
                            "family": family if family in valid_families else "universal",
                            "category": category or default_cat_for_slot[slot],
                            "primary_color": {"name": color, "hex": COLOR_FAMILIES[color]},
                            "pattern": pattern,
                            "fit": fit if fit in valid_fits else "regular",
                            "formality": 2,
                        },
                    }
                )

    queries: list[dict[str, Any]] = []
    with queries_csv.open("r", encoding="utf-8-sig", newline="") as f:
        for row_num, row in enumerate(csv.DictReader(f), start=2):
            qid = (row.get("query_id") or "").strip()
            img = (row.get("image_file") or "").strip()
            slot = (row.get("slot") or "").strip()
            color = (row.get("colour_family") or "").strip().lower()
            pattern = (row.get("pattern") or "").strip()
            acc_raw = (row.get("acceptable_item_ids") or "").strip()
            family = (row.get("family") or "universal").strip()
            category = (row.get("category") or "").strip()
            fit = (row.get("fit") or "regular").strip()

            if not any([qid, img, slot, color, pattern, acc_raw]):
                continue
            if not qid:
                errors.append(f"Query row {row_num}: missing query_id")
            if slot not in valid_slots:
                errors.append(f"Query row {row_num}: invalid slot {slot!r}")
            if color not in COLOR_FAMILIES:
                errors.append(f"Query row {row_num}: invalid colour_family {color!r}")
            if pattern not in valid_patterns:
                errors.append(f"Query row {row_num}: invalid pattern {pattern!r}")
            if family not in valid_families:
                errors.append(f"Query row {row_num}: invalid family {family!r}")
            if fit not in valid_fits:
                errors.append(f"Query row {row_num}: invalid fit {fit!r}")
            if category:
                if category not in cat_by_id:
                    errors.append(f"Query row {row_num}: unknown category {category!r}")
                elif slot in valid_slots and cat_by_id[category]["slot"] != slot:
                    errors.append(
                        f"Query row {row_num}: category {category!r} belongs to slot {cat_by_id[category]['slot']!r}, not {slot!r}"
                    )

            acc_ids = [x.strip() for x in acc_raw.split(";") if x.strip()]
            if not acc_ids:
                errors.append(f"Query row {row_num}: acceptable_item_ids cannot be empty")
            for aid in acc_ids:
                if aid not in wardrobe_slot_by_id:
                    errors.append(f"Query row {row_num}: unknown acceptable_item_id {aid!r}")
                elif slot in valid_slots and wardrobe_slot_by_id[aid] != slot:
                    errors.append(
                        f"Query row {row_num}: acceptable_item_id {aid!r} has slot {wardrobe_slot_by_id[aid]!r}, expected {slot!r}"
                    )

            if qid and slot in valid_slots and color in COLOR_FAMILIES and pattern in valid_patterns and acc_ids:
                queries.append(
                    {
                        "id": qid,
                        "image_file": img or None,
                        "slot": slot,
                        "acceptable_ids": acc_ids,
                        "attributes": {
                            "slot": slot,
                            "family": family if family in valid_families else "universal",
                            "category": category or default_cat_for_slot[slot],
                            "primary_color": {"name": color, "hex": COLOR_FAMILIES[color]},
                            "pattern": pattern,
                            "fit": fit if fit in valid_fits else "regular",
                            "formality": 2,
                        },
                    }
                )

    if errors:
        raise ValueError("S2 CSV validation failed:\n" + "\n".join(errors))
    if not wardrobe_items or not queries:
        raise ValueError("S2 CSV validation failed: wardrobe and queries must each have at least 1 row.")

    payload = {"wardrobe": wardrobe_items, "queries": queries}
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return payload


def verify_five_fake_rows_roundtrip(tmp_dir: Path) -> tuple[Path, Path]:
    """Build 5 synthetic CSV rows using taxonomy v1.1.0 categories and convert to s1.json & s2.json."""
    tmp_dir.mkdir(parents=True, exist_ok=True)
    s1_csv = tmp_dir / "dryrun_s1.csv"
    s1_csv.write_text(
        "image_file,slot,colour_family,pattern\n"
        "look_kurta.jpg,top,ivory,embroidered\n"
        "look_kurta.jpg,bottom,white,solid\n"
        "look_saree.jpg,one_piece,maroon,embroidered\n"
        "look_casual.jpg,bottom,grey,solid\n"
        "look_formal.jpg,accessory,navy,stripe\n",
        encoding="utf-8",
    )
    s1_json = tmp_dir / "s1.json"
    convert_s1_csv(s1_csv, s1_json)

    w_csv = tmp_dir / "dryrun_s2_wardrobe.csv"
    w_csv.write_text(
        "item_id,image_file,slot,colour_family,pattern,family,category,fit\n"
        "w1,w1.jpg,top,ivory,embroidered,indian,kurta,regular\n"
        "w2,w2.jpg,bottom,white,solid,indian,pyjama,relaxed\n"
        "w3,w3.jpg,one_piece,maroon,embroidered,indian,saree,regular\n"
        "w4,w4.jpg,bottom,grey,solid,western,joggers,relaxed\n"
        "w5,w5.jpg,accessory,navy,stripe,universal,tie,regular\n",
        encoding="utf-8",
    )
    q_csv = tmp_dir / "dryrun_s2_queries.csv"
    q_csv.write_text(
        "query_id,image_file,slot,colour_family,pattern,acceptable_item_ids,family,category,fit\n"
        "q1,q1.jpg,top,ivory,embroidered,w1,indian,kurta,regular\n"
        "q2,q2.jpg,bottom,white,solid,w2,indian,pyjama,relaxed\n"
        "q3,q3.jpg,one_piece,maroon,embroidered,w3,indian,saree,regular\n"
        "q4,q4.jpg,bottom,grey,solid,w4,western,joggers,relaxed\n"
        "q5,q5.jpg,accessory,navy,stripe,w5,universal,tie,regular\n",
        encoding="utf-8",
    )
    s2_json = tmp_dir / "s2.json"
    convert_s2_csvs(w_csv, q_csv, s2_json)
    return s1_json, s2_json


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="D-016 Spike Labelling Tool")
    sub = parser.add_subparsers(dest="cmd", required=True)

    gen = sub.add_parser("generate-templates")
    gen.add_argument("--out-dir", type=Path, required=True)

    c1 = sub.add_parser("convert-s1")
    c1.add_argument("--csv", type=Path, required=True)
    c1.add_argument("--out", type=Path, required=True)

    c2 = sub.add_parser("convert-s2")
    c2.add_argument("--wardrobe-csv", type=Path, required=True)
    c2.add_argument("--queries-csv", type=Path, required=True)
    c2.add_argument("--out", type=Path, required=True)

    args = parser.parse_args(argv)
    try:
        if args.cmd == "generate-templates":
            files = generate_templates(args.out_dir)
            for p in files:
                print(f"Generated blank template: {p}")
        elif args.cmd == "convert-s1":
            res = convert_s1_csv(args.csv, args.out)
            print(f"Converted {len(res)} S1 screenshots -> {args.out}")
        elif args.cmd == "convert-s2":
            res2 = convert_s2_csvs(args.wardrobe_csv, args.queries_csv, args.out)
            print(f"Converted {len(res2['wardrobe'])} wardrobe + {len(res2['queries'])} queries -> {args.out}")
        return 0
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
