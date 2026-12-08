from __future__ import annotations

from tujie_agent.contracts import Region, RegionKind
from tujie_agent.ports.ocr import RawRegion
from tujie_agent.readers.classify import is_formula
from tujie_agent.readers.geometry import join_paragraph


def needs_vision(region: Region) -> bool:
    """A formula read by OCR (not the clipboard) is not trusted: the vision model reads its crop."""
    return region.kind == "formula" and region.latex is None


class FormulaReader:
    """Clipboard text is kept as it is (it is exact). OCR text is kept as a rough reading; the
    `read_formula` step replaces it with the vision model's LaTeX of the crop."""

    kind: RegionKind = "formula"

    async def read(self, raw: RawRegion, region_id: str) -> Region:
        if raw.text is not None:
            text = raw.text.strip()
            latex = text if "\\" in text or is_formula(text) else None
            return Region(id=region_id, kind="formula", box=list(raw.box), text=text, latex=latex)
        return Region(
            id=region_id, kind="formula", box=list(raw.box), text=join_paragraph(raw.lines).strip()
        )


class FigureReader:
    """Figures, charts and diagrams are not explained yet: the region is kept, marked unsupported,
    so the router can explain the text around it."""

    kind: RegionKind = "figure"

    async def read(self, raw: RawRegion, region_id: str) -> Region:
        return Region(id=region_id, kind="figure", box=list(raw.box), supported=False)
