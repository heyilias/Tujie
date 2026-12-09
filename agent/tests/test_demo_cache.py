"""Demo pre-cache (scripts/warm_demo_cache.py): the same crop sent again is a cache hit, with no
filler call, wherever on screen it is selected; a different picture of a figure is not."""

from __future__ import annotations

import base64
import importlib.util
import struct
import zlib
from pathlib import Path

from tests.conftest import FIXTURES, offline_container, role_model
from tujie_agent.adapters.ocr import FakeOcrEngine
from tujie_agent.config import Settings
from tujie_agent.container import Adapters, Container
from tujie_agent.contracts import ExplainRequest
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.events import EventBus
from tujie_agent.ports.ocr import OcrLine

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "warm_demo_cache.py"
FIGURE_SPEC = (FIXTURES / "specs" / "figure_loss_curve.json").read_text(encoding="utf-8")
# The labels of the figure fixture's chart, as OCR reads them: short pieces over a large crop.
LABELS = [
    OcrLine(text, (x, y, x + 8 * len(text), y + 12))
    for text, x, y in (
        ("Validation loss", 10, 10),
        ("0.5", 10, 100),
        ("1.0", 10, 200),
        ("Transformer", 400, 40),
        ("LSTM", 400, 60),
        ("Training steps (k)", 250, 430),
        ("reaches a lower loss than the", 20, 450),
        ("LSTM baseline in fewer steps", 260, 450),
    )
]


def _png(width: int, height: int, colour: int = 0) -> bytes:
    def chunk(kind: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
        )

    rows = b"".join(b"\0" + bytes([colour]) * width for _ in range(height))
    header = struct.pack(">IIBBBBB", width, height, 8, 0, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows))


async def _select(container: Container, image: bytes, at: tuple[int, int]) -> RequestContext:
    x, y = at
    rect = [x, y, x + 640, y + 480]
    request = ExplainRequest(screen_rect=rect, crop_png_base64=base64.b64encode(image).decode())
    ctx = RequestContext(request_id=f"r{x}", request=request)
    await container.orchestrator.run(ctx, EventBus())
    return ctx


async def test_the_same_crop_is_a_cache_hit_wherever_it_is_selected(
    claude_settings: Settings,
) -> None:
    claude = role_model(claude_settings, "filler")
    replies = {claude: [FIGURE_SPEC, "{}", "{}", FIGURE_SPEC, "{}"]}
    adapters = Adapters(ocr=FakeOcrEngine(LABELS))
    container, clients = offline_container(claude_settings, replies, adapters)
    chart = _png(640, 480)

    first = await _select(container, chart, (0, 0))
    assert not first.cache_hit and first.spec is not None and first.spec.type == "figure"
    fills = len(clients[claude].calls)
    again = await _select(container, chart, (500, 200))  # the same crop, elsewhere on screen
    assert again.cache_hit and again.cache_key == first.cache_key
    assert again.spec is not None and again.spec.type == "figure"
    assert len(clients[claude].calls) == fills + 1  # the narration only: no filler call

    other = await _select(container, _png(640, 480, colour=255), (0, 0))  # same labels
    assert not other.cache_hit and other.cache_key != first.cache_key


def test_the_script_reads_the_crop_size_from_the_png() -> None:
    spec = importlib.util.spec_from_file_location("warm_demo_cache", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert module.png_rect(_png(640, 460)) == [0, 0, 640, 460]
