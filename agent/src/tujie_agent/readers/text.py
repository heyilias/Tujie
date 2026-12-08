from __future__ import annotations

from tujie_agent.contracts import Region, RegionKind
from tujie_agent.pipeline.errors import OcrEmptyError
from tujie_agent.ports.ocr import RawRegion
from tujie_agent.readers.geometry import join_paragraph


class TextReader:
    """Reads a paragraph: the clipboard text if there is one, else the OCR lines joined."""

    kind: RegionKind = "text"

    def __init__(self, max_chars: int) -> None:
        self._max_chars = max_chars

    async def read(self, raw: RawRegion, region_id: str) -> Region:
        text = (raw.text if raw.text is not None else join_paragraph(raw.lines)).strip()
        if not text:
            raise OcrEmptyError("no text in the selection")
        return Region(id=region_id, kind="text", box=list(raw.box), text=text[: self._max_chars])
