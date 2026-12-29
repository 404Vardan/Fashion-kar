"""Background removal for closet photos.

OnnxBackgroundRemover runs a salient-object segmentation model (default: ISNet
"isnet-general-use", Apache-2.0, the same weights rembg ships) with ONNX Runtime on the CPU, so
cut-outs cost nothing per image and the photo never leaves our own infrastructure. It needs the
optional dependencies (pip install "fashion-twin-api[bg]") and the model file; the worker's
Docker image bakes both in.

PassthroughBackgroundRemover is the honest fallback where the model isn't installed (for example
the Vercel API, which never runs closet analysis for signed-in users): it returns the original
photo unchanged, so recognition still sees the real garment.
"""

from __future__ import annotations

import asyncio
import hashlib
import io
import os
import threading
import urllib.request
from pathlib import Path
from typing import Any

from app.providers.interfaces import BackgroundRemover, ProviderError, ProviderResult, ProviderUsage

DEFAULT_MODEL_URL = "https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx"
DEFAULT_MODEL_SHA256 = "60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a"
MAX_SIDE = 1024  # cut-outs are stored and shown at most this big
INPUT_SIZE = 1024  # ISNet's input resolution


def bg_dependencies_available() -> bool:
    try:
        import numpy  # noqa: F401
        import onnxruntime  # noqa: F401
        from PIL import Image  # noqa: F401
    except ImportError:
        return False
    return True


def default_model_path() -> Path:
    env = os.getenv("FASHION_TWIN_BG_MODEL_PATH")
    if env:
        return Path(env)
    cache = Path(os.getenv("XDG_CACHE_HOME", Path.home() / ".cache")) / "fashion-twin"
    return cache / "isnet-general-use.onnx"


def _as_png(image_bytes: bytes) -> bytes:
    """Re-encode as PNG (cut-outs are stored as PNG) when Pillow is there; otherwise unchanged."""
    if image_bytes.startswith(b"\x89PNG"):
        return image_bytes
    try:
        from PIL import Image, ImageOps
    except ImportError:
        return image_bytes
    try:
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(image_bytes)))
        img.thumbnail((MAX_SIDE, MAX_SIDE))
        out = io.BytesIO()
        img.save(out, format="PNG", optimize=True)
        return out.getvalue()
    except OSError:
        return image_bytes


class PassthroughBackgroundRemover(BackgroundRemover):
    async def remove_background(self, image_bytes: bytes) -> ProviderResult[bytes]:
        return ProviderResult(
            value=await asyncio.to_thread(_as_png, image_bytes),
            usage=ProviderUsage(
                provider="local", model="passthrough", unit_type="image", units=1.0, estimated_cost_usd=0.0
            ),
        )


class OnnxBackgroundRemover(BackgroundRemover):
    def __init__(
        self,
        model_path: Path | None = None,
        model_url: str | None = None,
        model_sha256: str | None = None,
        session: Any = None,
    ) -> None:
        self.model_path = model_path or default_model_path()
        self.model_url = model_url or os.getenv("FASHION_TWIN_BG_MODEL_URL") or DEFAULT_MODEL_URL
        self.model_sha256 = model_sha256 if model_sha256 is not None else (
            os.getenv("FASHION_TWIN_BG_MODEL_SHA256") or (DEFAULT_MODEL_SHA256 if self.model_url == DEFAULT_MODEL_URL else "")
        )
        self._session = session
        self._lock = threading.Lock()

    # -- model -------------------------------------------------------------------------------
    def _download(self) -> None:
        self.model_path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.model_path.with_suffix(".part")
        digest = hashlib.sha256()
        with urllib.request.urlopen(self.model_url, timeout=120) as resp, open(tmp, "wb") as out:
            while chunk := resp.read(1 << 20):
                digest.update(chunk)
                out.write(chunk)
        if self.model_sha256 and digest.hexdigest() != self.model_sha256:
            tmp.unlink(missing_ok=True)
            raise ProviderError("BG_MODEL_CHECKSUM", "Background model download failed its checksum", retryable=False)
        tmp.replace(self.model_path)

    def _get_session(self) -> Any:
        if self._session is not None:
            return self._session
        with self._lock:
            if self._session is None:
                import onnxruntime as ort

                if not self.model_path.exists():
                    self._download()
                opts = ort.SessionOptions()
                opts.intra_op_num_threads = int(os.getenv("FASHION_TWIN_BG_THREADS", "0") or 0)
                self._session = ort.InferenceSession(
                    str(self.model_path), sess_options=opts, providers=["CPUExecutionProvider"]
                )
        return self._session

    # -- inference ---------------------------------------------------------------------------
    def _cutout(self, image_bytes: bytes) -> bytes:
        import numpy as np
        from PIL import Image, ImageOps, UnidentifiedImageError

        try:
            img = Image.open(io.BytesIO(image_bytes))
            img = ImageOps.exif_transpose(img).convert("RGB")
        except (UnidentifiedImageError, OSError) as exc:
            raise ProviderError("UNSUPPORTED_IMAGE", "This photo format can't be read. Use JPG, PNG or WebP.", retryable=False) from exc
        if max(img.size) > MAX_SIDE:
            img.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)

        # ISNet preprocessing (as in rembg): scale to 0..1 by the max, subtract 0.5, NCHW float32
        x = np.asarray(img.resize((INPUT_SIZE, INPUT_SIZE), Image.Resampling.LANCZOS), dtype=np.float32)
        x = x / max(float(x.max()), 1e-6) - 0.5
        x = x.transpose(2, 0, 1)[None, ...]
        session = self._get_session()
        pred = session.run(None, {session.get_inputs()[0].name: x})[0][0, 0]
        lo, hi = float(pred.min()), float(pred.max())
        pred = (pred - lo) / (hi - lo) if hi > lo else np.zeros_like(pred)
        mask = Image.fromarray((pred * 255).astype(np.uint8)).resize(img.size, Image.Resampling.LANCZOS)

        cut = img.convert("RGBA")
        cut.putalpha(mask)
        # Crop to the garment with a little air around it
        bbox = mask.point(lambda v: 255 if v > 24 else 0).getbbox()
        if bbox is None:
            raise ProviderError("NO_GARMENT_FOUND", "We couldn't find a garment in this photo.", retryable=False)
        pad = int(0.04 * max(img.size))
        l, t, r, b = bbox
        cut = cut.crop((max(0, l - pad), max(0, t - pad), min(img.width, r + pad), min(img.height, b + pad)))
        out = io.BytesIO()
        cut.save(out, format="PNG", optimize=True)
        return out.getvalue()

    async def remove_background(self, image_bytes: bytes) -> ProviderResult[bytes]:
        png = await asyncio.to_thread(self._cutout, image_bytes)
        return ProviderResult(
            value=png,
            usage=ProviderUsage(
                provider="local",
                model=self.model_path.stem,
                unit_type="image",
                units=1.0,
                estimated_cost_usd=0.0,
            ),
        )


def build_background_remover() -> BackgroundRemover:
    """The real remover where its dependencies are installed (worker image), else passthrough.

    FASHION_TWIN_BG_REMOVER=onnx|passthrough overrides the choice.
    """
    choice = os.getenv("FASHION_TWIN_BG_REMOVER", "auto").lower()
    if choice == "passthrough":
        return PassthroughBackgroundRemover()
    if choice == "onnx" or (choice == "auto" and bg_dependencies_available()):
        return OnnxBackgroundRemover()
    return PassthroughBackgroundRemover()
