"""Tests for SupabaseUserBridge RLS-forwarded FastAPI integration (Day 2 [C])."""

from __future__ import annotations

import json
from typing import Any
from urllib.parse import parse_qs, urlparse

import httpx
from fastapi.testclient import TestClient

from app.main import create_app
from app.supabase_repo import SupabaseUserBridge


def _make_mock_supabase() -> tuple[httpx.MockTransport, dict[str, Any]]:
    state: dict[str, Any] = {
        "tokens": {
            "tok-user-a": "user-a-uuid",
            "tok-user-b": "user-b-uuid",
        },
        "wardrobe_items": [
            {
                "id": "item-a-1",
                "user_id": "user-a-uuid",
                "set_id": None,
                "slot": "top",
                "family": "western",
                "category": "shirt",
                "subcategory": None,
                "primary_color": {"name": "white", "hex": "#FFFFFF"},
                "secondary_colors": [],
                "pattern": "solid",
                "fit": "unknown",
                "formality": 2,
                "style_tags": [],
                "occasion_tags": [],
                "season_tags": ["all"],
                "source": "ai",
                "field_sources": {},
                "confidence": {},
                "status": "pending",
            },
            {
                "id": "item-a-2",
                "user_id": "user-a-uuid",
                "set_id": None,
                "slot": "bottom",
                "family": "western",
                "category": "trousers",
                "subcategory": "relaxed_trousers",
                "primary_color": {"name": "beige", "hex": "#D8C3A5"},
                "secondary_colors": [],
                "pattern": "solid",
                "fit": "relaxed",
                "formality": 2,
                "style_tags": ["minimalist"],
                "occasion_tags": ["casual"],
                "season_tags": ["all"],
                "source": "ai",
                "field_sources": {},
                "confidence": {},
                "status": "ready",
            },
        ],
        "garment_images": [
            {
                "id": "img-a-1",
                "user_id": "user-a-uuid",
                "wardrobe_item_id": "item-a-1",
                "kind": "original",
                "storage_bucket": "originals",
                "storage_path": "user-a-uuid/item-a-1.png",
                "mime_type": "image/png",
            }
        ],
        "garment_embeddings": [],
        "storage": {
            "originals/user-a-uuid/item-a-1.png": b"\x89PNG\r\n\x1a\nwhite-shirt-demo",
        },
    }

    def handler(request: httpx.Request) -> httpx.Response:
        auth_hdr = request.headers.get("authorization", "")
        token = auth_hdr.split(" ", 1)[1].strip() if auth_hdr.lower().startswith("bearer ") else ""
        uid = state["tokens"].get(token)
        if not uid:
            return httpx.Response(401, json={"error": "invalid_token"})

        parsed = urlparse(str(request.url))
        path = parsed.path
        qs = parse_qs(parsed.query)

        if path == "/auth/v1/user":
            return httpx.Response(200, json={"id": uid})

        if path == "/rest/v1/wardrobe_items":
            if request.method == "GET":
                rows = [r for r in state["wardrobe_items"] if r["user_id"] == uid]
                if "id" in qs and qs["id"][0].startswith("in.("):
                    wanted = set(qs["id"][0][4:-1].split(","))
                    rows = [r for r in rows if r["id"] in wanted]
                return httpx.Response(200, json=rows)
            if request.method == "PATCH":
                item_id = qs["id"][0].removeprefix("eq.")
                payload = json.loads(request.content)
                updated = []
                for row in state["wardrobe_items"]:
                    if row["id"] == item_id and row["user_id"] == uid:
                        row.update(payload)
                        updated.append(row)
                return httpx.Response(200, json=updated)

        if path == "/rest/v1/garment_images":
            if request.method == "GET":
                rows = [r for r in state["garment_images"] if r["user_id"] == uid]
                if "wardrobe_item_id" in qs:
                    wid = qs["wardrobe_item_id"][0].removeprefix("eq.")
                    rows = [r for r in rows if r["wardrobe_item_id"] == wid]
                if "kind" in qs:
                    kind = qs["kind"][0].removeprefix("eq.")
                    rows = [r for r in rows if r["kind"] == kind]
                return httpx.Response(200, json=rows)
            if request.method == "DELETE":
                wid = qs["wardrobe_item_id"][0].removeprefix("eq.")
                kind = qs["kind"][0].removeprefix("eq.")
                state["garment_images"] = [
                    r
                    for r in state["garment_images"]
                    if not (r["user_id"] == uid and r["wardrobe_item_id"] == wid and r["kind"] == kind)
                ]
                return httpx.Response(204)
            if request.method == "POST":
                payload = json.loads(request.content)
                payload["id"] = f"img-{len(state['garment_images']) + 1}"
                state["garment_images"].append(payload)
                return httpx.Response(201, json=[payload])

        if path == "/rest/v1/garment_embeddings":
            if request.method == "GET":
                rows = [r for r in state["garment_embeddings"] if r["user_id"] == uid]
                return httpx.Response(200, json=rows)
            if request.method == "POST":
                payload = json.loads(request.content)
                state["garment_embeddings"] = [
                    r
                    for r in state["garment_embeddings"]
                    if r["wardrobe_item_id"] != payload["wardrobe_item_id"]
                ]
                state["garment_embeddings"].append(payload)
                return httpx.Response(201, json=[payload])

        if path.startswith("/storage/v1/object/authenticated/"):
            obj_key = path.removeprefix("/storage/v1/object/authenticated/")
            owner = obj_key.split("/", 2)[1]
            if owner != uid:
                return httpx.Response(403, json={"error": "forbidden"})
            if obj_key not in state["storage"]:
                return httpx.Response(404, json={"error": "not_found"})
            return httpx.Response(200, content=state["storage"][obj_key])

        if path.startswith("/storage/v1/object/cutouts/"):
            obj_key = "cutouts/" + path.removeprefix("/storage/v1/object/cutouts/")
            owner = obj_key.split("/", 2)[1]
            if owner != uid:
                return httpx.Response(403, json={"error": "forbidden"})
            state["storage"][obj_key] = request.content
            return httpx.Response(200, json={"Key": obj_key})

        return httpx.Response(404, json={"path": path})

    return httpx.MockTransport(handler), state


def test_supabase_bridge_analyze_preserves_user_edits_and_enforces_rls() -> None:
    transport, state = _make_mock_supabase()
    bridge = SupabaseUserBridge(
        supabase_url="https://mock.supabase.co",
        publishable_key="sb_publishable_test",
        transport=transport,
    )
    app = create_app(supabase_bridge=bridge)
    client = TestClient(app)

    # 1. Invalid token must be rejected (401), never falling back to demo-user
    bad = client.post(
        "/v1/garments/analyze",
        json={"image_ids": ["item-a-1"]},
        headers={"Authorization": "Bearer invalid-jwt"},
    )
    assert bad.status_code == 401

    # 2. User A analyzes uploaded item-a-1 -> writes cutout, attributes, embedding via RLS
    res = client.post(
        "/v1/garments/analyze",
        json={"image_ids": ["item-a-1"], "idempotency_key": "sb-job-1"},
        headers={"Authorization": "Bearer tok-user-a"},
    )
    assert res.status_code == 200
    job = client.get(
        f"/v1/jobs/{res.json()['job_id']}",
        headers={"Authorization": "Bearer tok-user-a"},
    )
    assert job.status_code == 200
    assert job.json()["status"] == "succeeded"

    item_a1 = next(r for r in state["wardrobe_items"] if r["id"] == "item-a-1")
    assert item_a1["status"] == "ready"
    assert "cutouts/user-a-uuid/item-a-1-cutout.png" in state["storage"]
    assert len(state["garment_embeddings"]) == 1

    # 3. User A manually edits 'fit' and 'category' -> re-analysis must preserve them (A-03)
    item_a1["fit"] = "slim"
    item_a1["category"] = "kurta"
    item_a1["family"] = "indian"
    item_a1["source"] = "user"
    item_a1["field_sources"] = {"fit": "user", "category": "user", "family": "user"}

    res2 = client.post(
        "/v1/garments/analyze",
        json={"image_ids": ["item-a-1"], "idempotency_key": "sb-job-2"},
        headers={"Authorization": "Bearer tok-user-a"},
    )
    assert res2.status_code == 200
    assert item_a1["fit"] == "slim"
    assert item_a1["category"] == "kurta"
    assert item_a1["source"] == "user"

    # 4. Outfit scoring loads User A's real Supabase items
    score_res = client.post(
        "/v1/outfits/score",
        json={"item_ids": ["item-a-1", "item-a-2"], "context": {"occasion": "casual"}},
        headers={"Authorization": "Bearer tok-user-a"},
    )
    assert score_res.status_code == 200
    assert score_res.json()["qualitative_label"]

    # 5. User B cannot score User A's items (RLS returns empty -> 404)
    rls_block = client.post(
        "/v1/outfits/score",
        json={"item_ids": ["item-a-1", "item-a-2"], "context": {"occasion": "casual"}},
        headers={"Authorization": "Bearer tok-user-b"},
    )
    assert rls_block.status_code == 404
