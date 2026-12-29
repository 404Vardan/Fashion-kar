from __future__ import annotations

import io

import pytest

from app.providers.adapters.background import (
    OnnxBackgroundRemover,
    PassthroughBackgroundRemover,
    build_background_remover,
)
from app.providers.interfaces import ProviderError
from app.providers.registry import get_providers


async def test_passthrough_keeps_the_photo() -> None:
    png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 20
    res = await PassthroughBackgroundRemover().remove_background(png)
    assert res.value == png and res.usage.estimated_cost_usd == 0.0


def test_env_choice(monkeypatch) -> None:
    monkeypatch.setenv("FASHION_TWIN_BG_REMOVER", "passthrough")
    assert isinstance(build_background_remover(), PassthroughBackgroundRemover)
    assert isinstance(get_providers("gemini").bg_remover, PassthroughBackgroundRemover)
    monkeypatch.setenv("FASHION_TWIN_BG_REMOVER", "onnx")
    assert isinstance(build_background_remover(), OnnxBackgroundRemover)


class _FakeSession:
    """Stands in for ONNX Runtime: 'finds' a centred square as the garment."""

    def __init__(self, empty: bool = False) -> None:
        self.empty = empty

    def get_inputs(self):
        return [type("I", (), {"name": "input"})()]

    def run(self, _outputs, feeds):
        np = pytest.importorskip("numpy")
        x = feeds["input"]
        assert x.shape == (1, 3, 1024, 1024) and x.dtype == np.float32
        pred = np.zeros((1, 1, 1024, 1024), dtype=np.float32)
        if not self.empty:
            pred[0, 0, 256:768, 384:640] = 1.0
        return [pred]


async def test_cutout_is_transparent_png_cropped_to_the_garment() -> None:
    image_mod = pytest.importorskip("PIL.Image")
    src = io.BytesIO()
    image_mod.new("RGB", (800, 1000), (180, 60, 40)).save(src, format="JPEG")
    res = await OnnxBackgroundRemover(session=_FakeSession()).remove_background(src.getvalue())
    out = image_mod.open(io.BytesIO(res.value))
    assert out.format == "PNG" and out.mode == "RGBA"
    # 1024 cap keeps 800x1000; the garment is the middle quarter-width, half-height, plus padding
    assert 200 < out.width < 330 and 500 < out.height < 620
    assert out.getpixel((0, 0))[3] < 30 and out.getpixel((out.width // 2, out.height // 2))[3] > 230
    assert res.usage.provider == "local" and res.usage.estimated_cost_usd == 0.0


async def test_bad_photo_and_empty_mask_are_clear_errors() -> None:
    image_mod = pytest.importorskip("PIL.Image")
    with pytest.raises(ProviderError) as e:
        await OnnxBackgroundRemover(session=_FakeSession()).remove_background(b"not an image")
    assert e.value.code == "UNSUPPORTED_IMAGE" and not e.value.retryable
    src = io.BytesIO()
    image_mod.new("RGB", (300, 300), "white").save(src, format="PNG")
    with pytest.raises(ProviderError) as e:
        await OnnxBackgroundRemover(session=_FakeSession(empty=True)).remove_background(src.getvalue())
    assert e.value.code == "NO_GARMENT_FOUND"
