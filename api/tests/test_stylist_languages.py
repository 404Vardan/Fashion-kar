"""The stylist understands Hindi (Devanagari) and Hinglish, and answers in the same language."""

import pytest
from fastapi.testclient import TestClient

from app.engines.stylist import detect_language, infer_occasion, infer_raining
from app.main import app


@pytest.mark.parametrize(
    ("prompt", "language"),
    [
        ("what should I wear to the office?", "en"),
        ("aaj office ke liye kya pehnu?", "hinglish"),
        ("yaar mehndi hai kal, kuch batao", "hinglish"),
        ("मेहंदी के लिए क्या पहनूं?", "hi"),
        ("Diwali party look, ke?", "en"),  # one weak word is not Hinglish
        ("my bata shoes for college", "en"),
    ],
)
def test_detect_language(prompt, language):
    assert detect_language(prompt) == language


@pytest.mark.parametrize(
    ("prompt", "occasion"),
    [
        ("मेहंदी के लिए क्या पहनूं?", "wedding"),
        ("दिवाली पूजा के लिए कुछ बताओ", "festive"),
        ("कल ऑफिस में मीटिंग है", "office"),
        ("इंटरव्यू के लिए क्या पहनूं", "interview"),
        ("kal daftar jaana hai", "office"),
        ("tyohar ke liye kuch accha", "festive"),
        ("Goa safar ke liye outfit", "travel"),
        ("दोस्त की शादी में क्या पहनूं", "wedding"),
        ("बस कुछ अच्छा", None),
    ],
)
def test_infer_occasion_hindi_and_hinglish(prompt, occasion):
    assert infer_occasion(prompt) == occasion


def test_infer_rain_hindi_and_hinglish():
    assert infer_raining("baarish ho rahi hai, college ke liye kya pehnu")
    assert infer_raining("आज बारिश है, ऑफिस के लिए क्या पहनूं")
    assert not infer_raining("बारिशों")  # a longer word is not the word


@pytest.mark.parametrize(
    ("prompt", "marker"),
    [
        ("मेहंदी के लिए क्या पहनूं?", "शादी के लिए"),
        ("aaj college ke liye kya pehnu?", "college ke liye"),
        ("yaar mehndi hai kal, kuch batao", "shaadi ke liye"),
        ("what do I wear to college?", "Here are"),
    ],
)
def test_stylist_replies_in_the_users_language(prompt, marker):
    res = TestClient(app).post("/v1/stylist/suggest", json={"prompt": prompt})
    assert res.status_code == 200
    body = res.json()
    assert marker in body["reply"]
    if body["outfits"] and marker != "Here are":
        # the fake explainer follows the language too, like the Gemini prompt asks
        assert "pair well" not in body["outfits"][0]["explanation"]
