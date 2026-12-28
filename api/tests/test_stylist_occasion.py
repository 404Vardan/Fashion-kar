import pytest

from app.engines.stylist import infer_occasion, infer_raining


@pytest.mark.parametrize(
    ("prompt", "occasion"),
    [
        ("What should I wear to a friend's mehndi?", "wedding"),
        ("Sangeet night outfit ideas", "wedding"),
        ("Something for Diwali puja at home", "festive"),
        ("Eid lunch with family", "festive"),
        ("job interview at a bank", "interview"),
        ("outfit for the office tomorrow", "office"),
        ("first date, dinner at 8", "date"),
        ("birthday party on Saturday", "party"),
        ("airport look for a Goa trip", "travel"),
        ("college lecture day", "college"),
        ("gym then errands", "workout"),
        ("make me look good", None),
        ("rundown of my best tops", None),
    ],
)
def test_infer_occasion(prompt, occasion):
    assert infer_occasion(prompt) == occasion


def test_infer_raining():
    assert infer_raining("it's raining, what do I wear to college?")
    assert infer_raining("monsoon office look")
    assert not infer_raining("training day at the gym")


def test_stylist_reads_occasion_from_prompt():
    from fastapi.testclient import TestClient

    from app.main import app

    res = TestClient(app).post("/v1/stylist/suggest", json={"prompt": "what do I wear to a mehndi?"})
    assert res.status_code == 200
    assert "college" not in res.json()["reply"].lower()
