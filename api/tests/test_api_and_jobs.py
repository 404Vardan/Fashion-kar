"""API, job lifecycle, quota, failure handling, and acceptance tests (A-02 to A-11)."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import create_app
from app.providers.fakes import (
    FakeAttributeExtractor,
    FakeBackgroundRemover,
    FakeEmbedder,
    FakeExplainer,
    FakeGarmentDetector,
    FakeTryOnProvider,
)
from app.providers.registry import ProviderBundle
from app.store import InMemoryStore


def test_health_and_end_to_end_recreate_a02_to_a07() -> None:
    app = create_app()
    client = TestClient(app)

    h = client.get("/v1/health")
    assert h.status_code == 200
    assert h.json()["status"] == "ok"

    # A-02: Analyze garment
    r_job = client.post(
        "/v1/garments/analyze",
        json={"image_ids": ["my-shirt-1"], "idempotency_key": "idem-1"},
    )
    assert r_job.status_code == 200
    job_id = r_job.json()["job_id"]
    assert r_job.json()["status"] == "succeeded"

    status_res = client.get(f"/v1/jobs/{job_id}")
    assert status_res.status_code == 200
    assert status_res.json()["progress"] == 100

    # A-03: Simulate user editing category -> re-analysis must NOT overwrite user edit
    store: InMemoryStore = app.state.store
    item = store.wardrobe["item-my-shirt-1"]
    item.attributes.category = "kurta"
    item.attributes.source = "user"
    item.field_sources["category"] = "user"

    r_re = client.post(
        "/v1/garments/analyze",
        json={"image_ids": ["my-shirt-1"], "idempotency_key": "idem-2"},
    )
    assert r_re.status_code == 200
    assert store.wardrobe["item-my-shirt-1"].attributes.category == "kurta"
    assert store.wardrobe["item-my-shirt-1"].field_sources["category"] == "user"

    # A-04: Score outfit
    score_res = client.post(
        "/v1/outfits/score",
        json={"item_ids": ["demo-top-1", "demo-bottom-1", "demo-shoes-1"]},
    )
    assert score_res.status_code == 200
    assert score_res.json()["qualitative_label"] in {"Great match", "Works well", "Needs a tweak", "Clashes"}

    # A-05, A-06, A-07: Inspiration recreate
    insp_res = client.post(
        "/v1/inspirations",
        json={"image_id": "pinterest-look-1", "source_hint": "pinterest"},
    )
    assert insp_res.status_code == 200
    insp_job = client.get(f"/v1/jobs/{insp_res.json()['job_id']}").json()
    insp_id = insp_job["result"]["inspiration_id"]

    res_detail = client.get(f"/v1/inspirations/{insp_id}/result")
    assert res_detail.status_code == 200
    body = res_detail.json()
    assert len(body["detected_garments"]) >= 1
    assert [o["option"] for o in body["options"]] == ["A", "B", "C"]

    # Stylist suggestion
    sty = client.post("/v1/stylist/suggest", json={"prompt": "College outfit tomorrow", "occasion": "college"})
    assert sty.status_code == 200
    assert len(sty.json()["outfits"]) >= 1


def test_cross_user_isolation_and_delete_data_a08_a09() -> None:
    app = create_app()
    client = TestClient(app)

    r_job = client.post(
        "/v1/garments/analyze",
        headers={"x-demo-user-id": "user-a"},
        json={"image_ids": ["a-photo-1"]},
    )
    job_id = r_job.json()["job_id"]

    # User B cannot read User A's job
    forbidden = client.get(f"/v1/jobs/{job_id}", headers={"x-demo-user-id": "user-b"})
    assert forbidden.status_code == 404

    # A-09: Delete User A data
    del_res = client.post(
        "/v1/me/delete-data",
        headers={"x-demo-user-id": "user-a"},
        json={"scope": "account"},
    )
    assert del_res.status_code == 200
    store: InMemoryStore = app.state.store
    assert store.list_wardrobe("user-a") == []
    assert len(store.list_wardrobe("user-b")) > 0


def test_malformed_model_output_retries_once_then_fails_without_quota_charge_a10() -> None:
    failing_extractor = FakeAttributeExtractor(malformed_times=5)
    bundle = ProviderBundle(
        detector=FakeGarmentDetector(),
        extractor=failing_extractor,
        bg_remover=FakeBackgroundRemover(),
        embedder=FakeEmbedder(),
        tryon=FakeTryOnProvider(),
        explainer=FakeExplainer(),
    )
    app = create_app(providers=bundle)
    client = TestClient(app)

    res = client.post(
        "/v1/garments/analyze",
        headers={"x-demo-user-id": "user-fail"},
        json={"image_ids": ["bad-img"]},
    )
    assert res.status_code == 200
    assert res.json()["status"] == "failed"

    job = client.get(f"/v1/jobs/{res.json()['job_id']}", headers={"x-demo-user-id": "user-fail"}).json()
    assert job["status"] == "failed"
    assert job["error_code"] == "MALFORMED_MODEL_OUTPUT"
    assert job["retry_count"] == 1  # Retried once per WO-B.10
    assert failing_extractor.calls == 2

    # Failed calls must not consume quota
    assert app.state.quota_guard.used_today("user-fail", "garment_analyze") == 0


def test_quota_blocks_before_provider_call_a11() -> None:
    extractor = FakeAttributeExtractor()
    bundle = ProviderBundle(
        detector=FakeGarmentDetector(),
        extractor=extractor,
        bg_remover=FakeBackgroundRemover(),
        embedder=FakeEmbedder(),
        tryon=FakeTryOnProvider(),
        explainer=FakeExplainer(),
    )
    app = create_app(providers=bundle)
    client = TestClient(app)

    # Pre-fill daily limit for user-cap (50 successful garment_analyze records)
    from app.providers.interfaces import ProviderUsage

    for _ in range(50):
        app.state.ledger.record(
            "user-cap",
            "garment_analyze",
            ProviderUsage("fake", "fake-attr-v1", "image", 1.0, 0.0),
            succeeded=True,
        )

    res = client.post(
        "/v1/garments/analyze",
        headers={"x-demo-user-id": "user-cap"},
        json={"image_ids": ["blocked-img"]},
    )
    assert res.status_code == 429
    assert extractor.calls == 0  # Provider was never invoked


def test_global_spend_circuit_breaker_d013(monkeypatch) -> None:
    monkeypatch.setenv("FASHION_TWIN_MONTHLY_SPEND_CAP_USD", "10.0")
    extractor = FakeAttributeExtractor()
    bundle = ProviderBundle(
        detector=FakeGarmentDetector(),
        extractor=extractor,
        bg_remover=FakeBackgroundRemover(),
        embedder=FakeEmbedder(),
        tryon=FakeTryOnProvider(),
        explainer=FakeExplainer(),
    )
    app = create_app(providers=bundle)
    client = TestClient(app)

    from app.providers.interfaces import ProviderUsage

    # Daily limit = (10 / 30) * 1.5 = $0.50; record $0.60 spend from another user
    app.state.ledger.record(
        "other-user",
        "garment_analyze",
        ProviderUsage("gemini", "gemini-2.5-flash", "token", 1000, 0.60),
        succeeded=True,
    )

    res = client.post(
        "/v1/garments/analyze",
        headers={"x-demo-user-id": "fresh-user"},
        json={"image_ids": ["img-1"]},
    )
    assert res.status_code == 503
    assert "try again later" in res.json()["detail"].lower()
    assert extractor.calls == 0


def test_spike_spend_excluded_from_daily_product_breaker_d015(monkeypatch) -> None:
    monkeypatch.setenv("FASHION_TWIN_MONTHLY_SPEND_CAP_USD", "10.0")
    app = create_app()
    client = TestClient(app)

    from app.providers.interfaces import ProviderUsage

    # $0.80 spike spend exceeds $0.50 daily product breaker, but MUST NOT trip product calls (D-015)
    app.state.ledger.record(
        "spike-runner",
        "spike",
        ProviderUsage("gemini", "gemini-2.5-flash", "token", 1000, 0.80),
        succeeded=True,
    )

    ok = client.post(
        "/v1/garments/analyze",
        headers={"x-demo-user-id": "product-user"},
        json={"image_ids": ["img-ok"]},
    )
    assert ok.status_code == 200
    assert app.state.quota_guard.global_spend_this_month_usd() == 0.80


def test_outfits_score_rejects_invalid_slot_combination_422() -> None:
    from app.schemas import ColorValue, GarmentAttributes, WardrobeItem

    app = create_app()
    store: InMemoryStore = app.state.store
    store.upsert_wardrobe_item(
        WardrobeItem(
            id="u-dress",
            user_id="demo-user",
            attributes=GarmentAttributes(
                slot="one_piece",
                family="western",
                category="dress",
                primary_color=ColorValue(name="black", hex="#111111"),
            ),
        )
    )
    store.upsert_wardrobe_item(
        WardrobeItem(
            id="u-jeans",
            user_id="demo-user",
            attributes=GarmentAttributes(
                slot="bottom",
                family="western",
                category="jeans",
                primary_color=ColorValue(name="navy", hex="#1D3557"),
            ),
        )
    )
    client = TestClient(app)
    res = client.post("/v1/outfits/score", json={"item_ids": ["u-dress", "u-jeans"]})
    assert res.status_code == 422
    assert "one_piece" in res.json()["detail"]


