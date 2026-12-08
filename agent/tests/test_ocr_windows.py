"""Windows' built-in OCR through the ingest step, on four screen captures in tests/data.

The real-OCR tests are skipped off Windows or without an OCR language installed. The helpers
below them run everywhere.
"""

from __future__ import annotations

import base64
from pathlib import Path
from types import SimpleNamespace

import pytest

from tujie_agent.adapters.ocr.windows import _chinese_ratio, _lines, windows_ocr_available
from tujie_agent.contracts import ExplainRequest, Source
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.events import EventBus
from tujie_agent.pipeline.steps.ingest import IngestStep
from tujie_agent.readers import build_reader_registry

DATA = Path(__file__).parent / "data"
real_ocr = pytest.mark.skipif(not windows_ocr_available(), reason="Windows OCR is not available")


async def _read(name: str) -> tuple[Source, RequestContext]:
    from tujie_agent.adapters.ocr import WindowsOcrEngine

    step = IngestStep(build_reader_registry(1500), WindowsOcrEngine(), None, 1500)
    image = (DATA / name).read_bytes()
    request = ExplainRequest(
        screen_rect=[1000, 500, 2000, 800], crop_png_base64=base64.b64encode(image).decode()
    )
    ctx = RequestContext(request_id="ocr", request=request)
    await step.run(ctx, EventBus())
    assert ctx.source is not None
    return ctx.source, ctx


@real_ocr
async def test_paragraph() -> None:
    source, ctx = await _read("ocr_paragraph.png")
    assert [r.kind for r in source.regions] == ["text"]
    assert "chlorophyll absorbs light and splits water" in source.text
    assert ctx.ocr_lines[0].box[0] >= 1000  # line boxes are moved to screen pixels


@real_ocr
async def test_table_without_a_layout_model() -> None:
    source, _ = await _read("ocr_table.png")
    assert [r.kind for r in source.regions] == ["table"]
    cells = source.regions[0].cells
    assert cells is not None
    assert [c.text for c in cells[0]] == ["Model", "Params", "Accuracy", "Latency"]
    assert [c.text for c in cells[3]] == ["Large", "307M", "88.9%", "35 ms"]


@real_ocr
async def test_code_keeps_its_rows_and_indentation() -> None:
    source, _ = await _read("ocr_code.png")
    assert [r.kind for r in source.regions] == ["code"]
    lines = source.regions[0].lines or []
    assert lines[0].startswith("def binary_search(items, target)")
    assert any(line.startswith("        mid = (") for line in lines)
    assert lines[-1].strip() == "return -1"


@real_ocr
async def test_chinese_paragraph() -> None:
    source, _ = await _read("ocr_chinese.png")
    assert [r.kind for r in source.regions] == ["text"]
    assert "叶绿素吸收光能并分解水" in source.text
    assert "把二氧化碳固定成糖" in source.text


def _word(text: str, x: float, y: float, w: float, h: float) -> SimpleNamespace:
    rect = SimpleNamespace(x=x, y=y, width=w, height=h)
    return SimpleNamespace(text=text, bounding_rect=rect)


def test_lines_join_chinese_characters_and_scale_boxes_back() -> None:
    words = [_word("光合作用", 20, 40, 60, 30), _word("uses", 100, 40, 40, 30)]
    words.append(_word("ATP", 150, 40, 30, 30))
    result = SimpleNamespace(
        lines=[
            SimpleNamespace(text="光 合 作 用 uses ATP", words=words),
            SimpleNamespace(text="   ", words=[_word(" ", 0, 0, 1, 1)]),
        ]
    )
    (line,) = _lines(result, 2.0)
    assert line.text == "光合作用 uses ATP"
    assert line.box == (10, 20, 90, 35)
    assert [(w.text, w.box) for w in line.words] == [
        ("光合作用", (10, 20, 40, 35)),
        ("uses", (50, 20, 70, 35)),
        ("ATP", (75, 20, 90, 35)),
    ]


@real_ocr
async def test_words_have_screen_boxes_inside_their_line() -> None:
    _, ctx = await _read("ocr_paragraph.png")
    line = ctx.ocr_lines[0]
    assert [w.text for w in line.words][:3] == ["Photosynthesis", "happens", "in"]
    for word in line.words:
        assert line.box[0] <= word.box[0] < word.box[2] <= line.box[2]
        assert line.box[1] <= word.box[1] < word.box[3] <= line.box[3]
    xs = [w.box[0] for w in line.words]
    assert xs == sorted(xs)  # reading order, left to right


def test_chinese_ratio() -> None:
    assert _chinese_ratio("光合作用") == 1.0
    assert _chinese_ratio("Photosynthesis happens") == 0.0
    assert _chinese_ratio("") == 0.0


@real_ocr
def test_concurrent_reads_share_one_engine() -> None:
    """Selections read at the same moment must not fail with "Another RecognizeAsync operation
    is already running": one engine serialises its reads. (Without the lock, 15 of 16 fail.)"""
    import threading
    from concurrent.futures import ThreadPoolExecutor

    from tujie_agent.adapters.ocr import WindowsOcrEngine

    names = ("ocr_paragraph.png", "ocr_code.png", "ocr_table.png", "ocr_chinese.png")
    images = [(DATA / name).read_bytes() for name in names] * 4
    engine = WindowsOcrEngine()
    engine.read_lines(images[0])
    barrier = threading.Barrier(len(images))

    def read(image: bytes) -> int:
        barrier.wait()
        return len(engine.read_lines(image))

    with ThreadPoolExecutor(len(images)) as pool:
        counts = list(pool.map(read, images))
    assert all(counts)
    assert counts[:4] == counts[4:8]
