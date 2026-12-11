"""Snaps a table tour's boxes onto the table's real grid.

A table screenshot is toured as a figure: the model boxes the row labels, each column and each
graded cell in pixels of the crop. Models guess those pixels badly (Dec 11, GPT-4.1 on the
Transformer's Table 1: every row about 45 px too high), so the boxes sat beside the cells they
meant. The OCR knows where the words are: the header words give the columns, the first words of
each line below give the rows. Each box is moved onto that grid:

- a column callout (tall, or with `marks`): the header column it overlaps most, header to last row;
- a row callout (wide and short): the row its label names, else the row at its relative height;
- the row labels' callout: the first column;
- each mark (a graded cell): its column and the n-th row (marks are listed top to bottom).

Without a usable grid (no header line with two or more columns, or no rows) nothing changes.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from tujie_agent.contracts import BoxAnchor, Source, Spec
from tujie_agent.ports.ocr import OcrLine

PAD = 3
CAPTION_WORDS = ("table", "tab.", "表")


@dataclass(frozen=True)
class Grid:
    columns: list[tuple[int, int]]  # x ranges, left to right
    header: tuple[int, int]  # the header row's y range
    titles: list[str]  # the header words of each column
    rows: list[tuple[int, int, str]]  # y range and the row's first words, top to bottom

    @property
    def left(self) -> int:
        return self.columns[0][0]

    @property
    def right(self) -> int:
        return self.columns[-1][1]

    @property
    def bottom(self) -> int:
        return self.rows[-1][1]


def _bands(
    lines: list[tuple[int, int, int, int, str]],
) -> list[list[tuple[int, int, int, int, str]]]:
    """Lines grouped into rows of text: a line joins a band when its middle is inside it."""
    bands: list[list[tuple[int, int, int, int, str]]] = []
    for line in sorted(lines, key=lambda b: (b[1] + b[3]) / 2):
        middle = (line[1] + line[3]) / 2
        if bands and min(b[1] for b in bands[-1]) <= middle <= max(b[3] for b in bands[-1]):
            bands[-1].append(line)
        else:
            bands.append([line])
    return [sorted(band, key=lambda b: b[0]) for band in bands]


def build_grid(lines: Sequence[tuple[int, int, int, int, str]]) -> Grid | None:
    """The table's columns and rows from OCR line boxes (image pixels), or None."""
    bands = _bands(list(lines))
    start = 0
    while start < len(bands) and len(bands[start]) == 1:
        start += 1  # a caption or a title above the header
    if start >= len(bands) - 1:
        return None
    header = bands[start]
    body = bands[start + 1 :]
    width = max(b[2] for band in bands for b in band)
    columns: list[tuple[int, int]] = []
    for i, cell in enumerate(header):
        x1 = cell[0] if i else min(cell[0], min(b[0] for band in body for b in band))
        x2 = header[i + 1][0] - 2 * PAD if i + 1 < len(header) else width
        columns.append((x1 - PAD, max(x2, cell[2]) + PAD))
    rows = [
        (min(b[1] for b in band) - PAD, max(b[3] for b in band) + PAD, band[0][4]) for band in body
    ]
    head = (min(b[1] for b in header) - PAD, max(b[3] for b in header) + PAD)
    return Grid(columns=columns, header=head, titles=[c[4] for c in header], rows=rows)


def _overlap(a: tuple[int, int], b: tuple[int, int]) -> int:
    return max(0, min(a[1], b[1]) - max(a[0], b[0]))


def _column(grid: Grid, box: list[int]) -> int:
    return max(range(len(grid.columns)), key=lambda i: _overlap(grid.columns[i], (box[0], box[2])))


def _row_named(grid: Grid, label: str) -> int | None:
    text = label.casefold()
    named = [i for i, row in enumerate(grid.rows) if row[2].strip() and row[2].casefold() in text]
    return max(named, key=lambda i: len(grid.rows[i][2])) if named else None


def _row_at(grid: Grid, box: list[int], span: tuple[int, int]) -> int:
    """The row at the box's relative height inside the model's own idea of the table (`span`)."""
    middle = (box[1] + box[3]) / 2
    share = (middle - span[0]) / max(1, span[1] - span[0])
    return min(len(grid.rows) - 1, max(0, int(share * len(grid.rows))))


def _norm(text: str) -> str:
    return " ".join(text.casefold().split())


def _cell(grid: Grid, col: int, row: int) -> list[int]:
    c, r = grid.columns[col], grid.rows[row]
    return [c[0], r[0], c[1], r[1]]


def _column_box(grid: Grid, col: int) -> list[int]:
    c = grid.columns[col]
    return [c[0], grid.header[0], c[1], grid.bottom]


def _row_box(grid: Grid, row: int) -> list[int]:
    r = grid.rows[row]
    return [grid.left, r[0], grid.right, r[1]]


Line = tuple[int, int, int, int, str]


def _row_of_text(grid: Grid, lines: Sequence[Line], col: int, label: str) -> int | None:
    """The row of a cell in column `col` whose OCR text the label quotes (e.g. "O(log_k n)")."""
    text = _norm(label)
    c = grid.columns[col]
    for x1, y1, x2, y2, words in lines:
        middle_x, middle_y = (x1 + x2) / 2, (y1 + y2) / 2
        if not (c[0] <= middle_x <= c[1]) or len(_norm(words)) < 3 or _norm(words) not in text:
            continue
        for i, row in enumerate(grid.rows):
            if row[0] <= middle_y <= row[1]:
                return i
    return None


def _snapped(
    grid: Grid,
    box: list[int],
    label: str,
    marked: bool,
    span: tuple[int, int],
    lines: Sequence[Line] = (),
) -> list[int]:
    """Where a model's box on the table belongs: a column, a row, the whole table or a cell."""
    wide = box[2] - box[0] > 0.6 * (grid.right - grid.left)
    tall = box[3] - box[1] > 0.5 * max(1, span[1] - span[0])
    if wide and tall:
        return [grid.left, grid.header[0], grid.right, grid.bottom]
    if marked or tall:
        return _column_box(grid, _column(grid, box))
    named = _row_named(grid, label)
    if wide:
        return _row_box(grid, named if named is not None else _row_at(grid, box, span))
    col = _column(grid, box)
    quoted = _row_of_text(grid, lines, col, label)
    row = quoted if quoted is not None else named
    return _cell(grid, col, row if row is not None else _row_at(grid, box, span))


def snap_table_boxes(spec: Spec, source: Source, ocr_lines: Sequence[OcrLine]) -> Spec:
    """The spec with its table tour's boxes on the table's real grid (unchanged if not a table
    tour, or if the OCR gives no usable grid). A callout quoting a column's header word, or
    graded with `marks`, gets the whole column."""
    body = spec.body
    if spec.type != "figure" or body.get("figure_kind") != "table" or not ocr_lines:
        return spec
    left, top = source.screen_rect[0], source.screen_rect[1]
    lines = [
        (int(b[0]) - left, int(b[1]) - top, int(b[2]) - left, int(b[3]) - top, line.text)
        for line in ocr_lines
        for b in [line.box]
        if line.text.strip()
    ]
    lines = [b for b in lines if not b[4].strip().casefold().startswith(CAPTION_WORDS)]
    grid = build_grid(lines)
    if grid is None or len(grid.columns) < 2 or not grid.rows:
        return spec

    callouts = [c for c in body.get("callouts", []) if isinstance(c, dict)]
    marked = {c.get("element_id") for c in callouts if c.get("marks")}
    titles = [_norm(t) for t in grid.titles]
    boxes: dict[str, list[int]] = {}
    for e in spec.elements:
        anchor = e.anchor
        if anchor is not None and hasattr(anchor, "box"):
            boxes[e.id] = list(anchor.box)
        elif anchor is not None and hasattr(anchor, "quote"):
            quote = _norm(str(anchor.quote))
            if quote in titles and (
                e.id in marked or e.id in {c.get("element_id") for c in callouts}
            ):
                boxes[e.id] = _column_box(grid, titles.index(quote))
    # The model's own idea of where the table is, for rows it names by position only.
    span = (
        (min(b[1] for b in boxes.values()), max(b[3] for b in boxes.values()))
        if boxes
        else (grid.header[0], grid.bottom)
    )
    labels = {e.id: e.label for e in spec.elements}
    new_boxes = {
        element_id: _snapped(
            grid, box, labels.get(element_id, ""), element_id in marked, span, lines
        )
        for element_id, box in boxes.items()
    }

    new_callouts: list[Any] = []
    for callout in body.get("callouts", []):
        element_id = callout.get("element_id") if isinstance(callout, dict) else None
        if isinstance(callout, dict) and callout.get("marks") and element_id in new_boxes:
            col = _column(grid, new_boxes[element_id])
            marks = [m for m in callout["marks"] if isinstance(m, dict) and "box" in m]
            snapped = []
            for i, mark in enumerate(marks):
                row = i if len(marks) == len(grid.rows) else _row_at(grid, list(mark["box"]), span)
                snapped.append({**mark, "box": _cell(grid, col, row)})
            callout = {**callout, "marks": snapped}
        new_callouts.append(callout)

    elements = [
        e.model_copy(update={"anchor": BoxAnchor(box=new_boxes[e.id])}) if e.id in new_boxes else e
        for e in spec.elements
    ]
    return spec.model_copy(
        update={"elements": elements, "body": {**body, "callouts": new_callouts}}
    )
