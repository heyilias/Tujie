from __future__ import annotations

from tujie_agent.contracts import Cell, Region, RegionKind
from tujie_agent.ports.ocr import RawRegion
from tujie_agent.readers.geometry import join_paragraph, table_cells

MAX_ROWS = 15
MAX_COLS = 8


def parse_delimited(text: str) -> list[list[str]]:
    """Tab-separated rows (what PDF viewers and spreadsheets copy), or a Markdown pipe table."""
    rows: list[list[str]] = []
    for line in text.splitlines():
        if not line.strip():
            continue
        if "\t" in line:
            rows.append([cell.strip() for cell in line.split("\t")])
        elif line.strip().startswith("|"):
            cells = [cell.strip() for cell in line.strip().strip("|").split("|")]
            if all(set(cell) <= set("-: ") for cell in cells):
                continue  # the |---|---| separator line
            rows.append(cells)
        else:
            rows.append([line.strip()])
    return rows


class TableReader:
    """Reads table cells locally: from tab-separated clipboard text, or from OCR line positions.

    Cell text always comes from here, never from a model. A table larger than 15 rows x 8 columns
    is trimmed. If no table structure is found, the region is read as text instead.
    """

    kind: RegionKind = "table"

    def __init__(self, max_chars: int) -> None:
        self._max_chars = max_chars

    async def read(self, raw: RawRegion, region_id: str) -> Region:
        cells: list[list[Cell]]
        if raw.text is not None:
            rows = parse_delimited(raw.text)
            cells = [[Cell(text=text) for text in row[:MAX_COLS]] for row in rows[:MAX_ROWS]]
        else:
            found = table_cells(raw.lines)
            if found is None:
                cells = []
            else:
                cells = [
                    [
                        Cell(text=text, box=list(box) if text else None)
                        for text, box in row[:MAX_COLS]
                    ]
                    for row in found[:MAX_ROWS]
                ]

        if len(cells) < 2 or max((len(row) for row in cells), default=0) < 2:
            text = raw.text if raw.text is not None else join_paragraph(raw.lines)
            return Region(
                id=region_id, kind="text", box=list(raw.box), text=text.strip()[: self._max_chars]
            )
        text = "\n".join("\t".join(cell.text for cell in row) for row in cells)
        return Region(id=region_id, kind="table", box=list(raw.box), cells=cells, text=text)
