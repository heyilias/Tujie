"""OCR adapters: Windows OCR (default), PaddleOCR (optional extra) and scripted test fakes."""

from tujie_agent.adapters.ocr.fake import FakeLayoutDetector, FakeOcrEngine
from tujie_agent.adapters.ocr.paddle import PaddleLayoutDetector, PaddleOcrEngine, ocr_available
from tujie_agent.adapters.ocr.windows import WindowsOcrEngine, windows_ocr_available

__all__ = [
    "FakeLayoutDetector",
    "FakeOcrEngine",
    "PaddleLayoutDetector",
    "PaddleOcrEngine",
    "WindowsOcrEngine",
    "ocr_available",
    "windows_ocr_available",
]
