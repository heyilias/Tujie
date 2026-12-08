"""PaddleOCR 3.x adapters (local, free): text lines (PP-OCRv5) and layout blocks (PP-DocLayout).

Installed with the `ocr` extra: `uv sync --extra ocr`. The models download on first use, so the
first OCR request is slow. Images stay in memory.
"""

from __future__ import annotations

import importlib
import os
import threading
from typing import Any

from tujie_agent.contracts import RegionKind
from tujie_agent.ports.ocr import BoxT, LayoutBlock, OcrLine

# PP-DocLayout labels → TuJie region kinds. Unlisted labels (titles, abstract, headers, ...) are
# text; page furniture is dropped.
LABEL_KINDS: dict[str, RegionKind | None] = {
    "formula": "formula",
    "table": "table",
    "algorithm": "code",
    "image": "figure",
    "chart": "figure",
    "seal": "figure",
    "header_image": "figure",
    "footer_image": "figure",
    "formula_number": None,
    "number": None,
    "header": None,
    "footer": None,
}


# Paddle 3.3's oneDNN (MKL-DNN) CPU path fails on PP-OCRv5 / PP-DocLayout with
# "ConvertPirAttribute2RuntimeAttribute not support"; the plain CPU kernels work.
PREDICTOR_OPTIONS: dict[str, Any] = {"device": "cpu", "enable_mkldnn": False}


def _import_paddleocr() -> Any:
    # Skip PaddleX's network check of model hosts on import: models already downloaded load
    # from ~/.paddlex, and the check costs seconds on a slow network.
    os.environ.setdefault("PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK", "True")
    return importlib.import_module("paddleocr")


def ocr_available() -> bool:
    try:
        importlib.import_module("paddleocr")
    except ImportError:
        return False
    return True


def _decode(image_png: bytes) -> Any:
    np = importlib.import_module("numpy")
    cv2 = importlib.import_module("cv2")
    image = cv2.imdecode(np.frombuffer(image_png, dtype=np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("not an image")
    return image


def _box(values: Any) -> BoxT:
    x1, y1, x2, y2 = (round(float(v)) for v in list(values)[:4])
    return (x1, y1, x2, y2)


class PaddleOcrEngine:
    def __init__(self, lang: str = "ch") -> None:
        self._lang = lang
        self._engine: Any = None
        self._lock = threading.Lock()

    def _get(self) -> Any:
        with self._lock:
            if self._engine is None:
                paddleocr = _import_paddleocr()
                self._engine = paddleocr.PaddleOCR(
                    lang=self._lang,
                    use_doc_orientation_classify=False,
                    use_doc_unwarping=False,
                    use_textline_orientation=False,
                    **PREDICTOR_OPTIONS,
                )
            return self._engine

    def read_lines(self, image_png: bytes) -> list[OcrLine]:
        image = _decode(image_png)
        engine = self._get()
        with self._lock:  # Paddle predictors are not safe to call from two threads at once
            results = engine.predict(image)
        lines: list[OcrLine] = []
        for result in results:
            texts = result["rec_texts"]
            boxes = result["rec_boxes"]
            for text, box in zip(texts, boxes, strict=False):
                if str(text).strip():
                    lines.append(OcrLine(str(text), _box(box)))
        return sorted(lines, key=lambda line: (line.box[1], line.box[0]))


class PaddleLayoutDetector:
    def __init__(self, model_name: str = "PP-DocLayout-L", min_score: float = 0.5) -> None:
        self._model_name = model_name
        self._min_score = min_score
        self._model: Any = None
        self._lock = threading.Lock()

    def _get(self) -> Any:
        with self._lock:
            if self._model is None:
                paddleocr = _import_paddleocr()
                self._model = paddleocr.LayoutDetection(
                    model_name=self._model_name, **PREDICTOR_OPTIONS
                )
            return self._model

    def detect(self, image_png: bytes) -> list[LayoutBlock]:
        image = _decode(image_png)
        model = self._get()
        with self._lock:
            results = model.predict(image, batch_size=1)
        blocks: list[LayoutBlock] = []
        for result in results:
            for found in result["boxes"]:
                score = float(found.get("score", 1.0))
                label = str(found.get("label", "text"))
                kind = LABEL_KINDS.get(label, "text")
                if kind is None or score < self._min_score:
                    continue
                blocks.append(LayoutBlock(kind=kind, box=_box(found["coordinate"]), score=score))
        return blocks

    def crop(self, image_png: bytes, box: BoxT) -> bytes:
        cv2 = importlib.import_module("cv2")
        image = _decode(image_png)
        x1, y1, x2, y2 = box
        ok, encoded = cv2.imencode(".png", image[max(y1, 0) : y2, max(x1, 0) : x2])
        if not ok:
            raise ValueError("could not encode the crop")
        return bytes(encoded.tobytes())
