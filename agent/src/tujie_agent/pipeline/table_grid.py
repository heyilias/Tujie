"""Snaps a table tour's boxes onto the table's real grid.

A table screenshot is toured as a figure: the model boxes the row labels, each column and each
graded cell in pixels of the crop. Models guess those pixels badly (Dec 11, GPT-4.1 on the
Transformer's Table 1: every row about 45 px too high), so the boxes sat beside the cells they
meant. The OCR knows where the words are: the header words give the columns, the first words of
each line below give the rows. Each box is moved onto that grid:

- a column callout (tall, or with `marks`): the columns its label names (a group header such as
  "BLEU", or one column's header), else the columns it covers, header to last row;
- a row callout (wide and short): the row its label names, else the row at its relative height;
- the row labels' callout: the first column;
- each mark (a graded cell): its column and the n-th row (marks are listed top to bottom).

Without a usable grid (no header line with two or more columns, or no rows) nothing changes.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from itertools import pairwise
from typing import Any

from tujie_agent.contracts import BoxAnchor, Source, Spec
from tujie_agent.ports.ocr import OcrLine

PAD = 3
CAPTION_WORDS = ("table", "tab.", "表")


@dataclass(frozen=True)
class Grid:
    columns: list[tuple[int, int]]  # x ranges, left to right
    header: tuple[int, int]  # the header rows' y range (all of them, when headers are grouped)
    titles: list[str]  # each column's header words ("BLEU EN-DE" under a group header)
    rows: list[tuple[int, int, str]]  # y range and the row's first words, top to bottom
    names: list[str] = field(default_factory=list)  # each column's own header words ("EN-DE")
    groups: dict[str, tuple[int, int]] = field(default_factory=dict)
    """A header over several columns ("BLEU" over EN-DE and EN-FR): first and last column."""

    @property
    def left(self) -> int:
        return self.columns[0][0]

    @property
    def right(self) -> int:
        return self.columns[-1][1]

    @property
    def bottom(self) -> int:
        return self.rows[-1][1]


Band = list[tuple[int, int, int, int, str]]


def _bands(lines: list[tuple[int, int, int, int, str]]) -> list[Band]:
    """Lines grouped into rows of text: a line joins a band when its middle is inside it."""
    bands: list[Band] = []
    for line in sorted(lines, key=lambda b: (b[1] + b[3]) / 2):
        middle = (line[1] + line[3]) / 2
        if bands and min(b[1] for b in bands[-1]) <= middle <= max(b[3] for b in bands[-1]):
            bands[-1].append(line)
        else:
            bands.append([line])
    return [sorted(band, key=lambda b: b[0]) for band in bands]


def _height(band: Band) -> int:
    return max(b[3] for b in band) - min(b[1] for b in band)


def _superscripts(band: Band, typical: float) -> bool:
    """A band of exponents only (the 20 of 1.0 · 10^20, read as its own line)."""
    return _height(band) < 0.75 * typical and all(
        len(b[4].strip()) <= 3 and b[4].strip().isdigit() for b in band
    )


def _label_x(bands: list[Band]) -> int:
    """Where the row labels start: the left edge most bands begin at."""
    counts = Counter(round(band[0][0] / 8) for band in bands)
    bucket = counts.most_common(1)[0][0]
    return min(band[0][0] for band in bands if round(band[0][0] / 8) == bucket)


def _stacked(band: Band) -> Band:
    """One header cell per column: words stacked in a column ("PPL" over "(dev)", "train" over
    "steps") are read into one band when the header's words sit at uneven heights; they overlap
    left to right, so they are one column, its words read top to bottom."""
    merged: list[list[tuple[int, int, int, int, str]]] = []
    for cell in sorted(band, key=lambda c: c[0]):
        if merged and cell[0] < max(c[2] for c in merged[-1]) - 2:
            merged[-1].append(cell)
        else:
            merged.append([cell])
    return [
        (
            min(c[0] for c in group),
            min(c[1] for c in group),
            max(c[2] for c in group),
            max(c[3] for c in group),
            " ".join(c[4] for c in sorted(group, key=lambda c: c[1])),
        )
        for group in merged
    ]


def _unheaded(leaf: Band, body: list[Band], at_labels: Callable[[int], bool]) -> Band:
    """`leaf` with a nameless cell for each column of values whose header OCR did not read (an
    italic N or d_model): single values in two or more rows, left to right of no header cell."""
    taken = [(c[0], c[2]) for c in leaf]
    found: list[tuple[int, int, int]] = []  # x range and how many rows
    for band in body:
        for word in band:
            if " " in word[4].strip() or at_labels(word[0]):
                continue  # a run of several values, or a row label
            span = (word[0], word[2])
            if any(_overlap(span, t) > 0 for t in taken):
                continue
            near = next((i for i, f in enumerate(found) if _overlap(span, f[:2]) > 0), None)
            if near is None:
                found.append((span[0], span[1], 1))
            else:
                x0, x1, n = found[near]
                found[near] = (min(x0, span[0]), max(x1, span[1]), n + 1)
    top, bottom = min(c[1] for c in leaf), max(c[3] for c in leaf)
    extra = [(x0, top, x1, bottom, "") for x0, x1, n in found if n >= 2]
    return sorted([*leaf, *extra], key=lambda c: c[0]) if extra else leaf


def build_grid(lines: Sequence[tuple[int, int, int, int, str]]) -> Grid | None:
    """The table's columns and rows from OCR line boxes (image pixels), or None.

    The header may be several rows: "BLEU" over "EN-DE  EN-FR". The header row with the most
    words gives the columns; a word in a row above it heads the columns under it (a group); a
    first column of row labels ("Model") is added when that header row does not start there."""
    bands = _bands(list(lines))
    if not bands:
        return None
    heights = sorted(_height(band) for band in bands)
    typical = heights[len(heights) // 2]
    bands = [band for band in bands if not _superscripts(band, typical)]
    start = next((i for i, band in enumerate(bands) if len(band) >= 2), None)
    if start is None or start >= len(bands) - 1:
        return None  # before the header: a caption or a title
    label_x = _label_x(bands[start:])

    def at_labels(x: int) -> bool:
        return abs(x - label_x) <= 12

    first_body = next(
        (
            i
            for i in range(start + 1, len(bands))
            if len(bands[i]) >= 2 and at_labels(bands[i][0][0])
        ),
        start + 1,
    )
    heads, body = bands[start:first_body], bands[first_body:]
    widest = max(reversed(heads), key=len)  # the lowest of the widest header rows
    leaf = _unheaded(_stacked(widest), body, at_labels)
    cells = [(c[0], c[2], c[4]) for c in leaf]
    if not at_labels(leaf[0][0]):  # the row labels' column has its header elsewhere, or none
        label_head = next((c[4] for band in heads for c in band if at_labels(c[0])), "")
        labels_right = max(band[0][2] for band in body if at_labels(band[0][0]))
        cells.insert(0, (label_x, min(labels_right, leaf[0][0] - 2 * PAD), label_head))
    width = max(b[2] for band in bands for b in band)
    left = min(label_x, min(b[0] for band in body for b in band), cells[0][0])
    edges = [left - PAD]
    for here, there in pairwise(cells):
        middle = (here[1] + there[0]) // 2
        edges.append(middle if here[1] < middle < there[0] else there[0] - PAD)
    edges.append(max(width, cells[-1][1]) + PAD)
    columns = [(edges[i], edges[i + 1]) for i in range(len(cells))]
    names = [c[2] for c in cells]

    # Group headers: each word of a header row above `leaf` heads the columns nearest to it.
    groups: dict[str, tuple[int, int]] = {}
    spans = [c for band in heads if band is not widest for c in band if not at_labels(c[0])]
    first_leaf = len(cells) - len(leaf)
    owner: dict[int, str] = {}
    for i in range(first_leaf, len(cells)):
        centre = (cells[i][0] + cells[i][1]) / 2
        if spans:
            span = min(spans, key=lambda c: abs((c[0] + c[2]) / 2 - centre))
            owner[i] = span[4]
    for i, title in owner.items():
        low, high = groups.get(title, (i, i))
        groups[title] = (min(low, i), max(high, i))
    titles = [f"{owner[i]} {name}" if i in owner else name for i, name in enumerate(names)]

    # A row's height is its label's (an exponent read with its number stands taller and would
    # reach into the row above); a row without a label at the left takes all its words.
    rows = [
        (band[0][1] - PAD, band[0][3] + PAD, band[0][4])
        if at_labels(band[0][0])
        else (min(b[1] for b in band) - PAD, max(b[3] for b in band) + PAD, band[0][4])
        for band in body
    ]
    head = (min(b[1] for band in heads for b in band) - PAD, max(b[3] for b in leaf) + PAD)
    return Grid(columns=columns, header=head, titles=titles, rows=rows, names=names, groups=groups)


def _overlap(a: tuple[int, int], b: tuple[int, int]) -> int:
    return max(0, min(a[1], b[1]) - max(a[0], b[0]))


def _column(grid: Grid, box: list[int], among: tuple[int, int] | None = None) -> int:
    low, high = among or (0, len(grid.columns) - 1)
    return max(range(low, high + 1), key=lambda i: _overlap(grid.columns[i], (box[0], box[2])))


def _bare(title: str) -> str:
    """A header's words without its unit: "Training Cost (FLOPs)" -> "training cost"."""
    return _norm(re.sub(r"\(.*?\)", "", title))


def _columns_named(grid: Grid, label: str) -> tuple[int, int] | None:
    """The columns a label names: a group ("BLEU columns") or one column ("Models compared")."""
    text = _norm(label)
    names = [_bare(name) for name in grid.names]
    for title, span in grid.groups.items():
        if len(_bare(title)) >= 3 and _bare(title) in text:
            # "BLEU EN-DE column": the one column of the group it also names
            inside = [i for i in range(span[0], span[1] + 1) if names[i] and names[i] in text]
            return (inside[0], inside[0]) if len(inside) == 1 else span
    for i, name in enumerate(names):
        stem = name.rstrip("s")
        if len(stem) >= 3 and names.count(name) == 1 and stem in text:
            return (i, i)
    return None


def _columns_under(grid: Grid, box: list[int]) -> tuple[int, int]:
    """The columns a tall box covers (at least half of each), else the one it overlaps most."""
    covered = [
        i
        for i, column in enumerate(grid.columns)
        if _overlap(column, (box[0], box[2])) >= 0.5 * (column[1] - column[0])
    ]
    if covered:
        return (covered[0], covered[-1])
    best = _column(grid, box)
    return (best, best)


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


def _column_box(grid: Grid, col: int, last: int | None = None) -> list[int]:
    return [grid.columns[col][0], grid.header[0], grid.columns[last or col][1], grid.bottom]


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


def _row_nearest(grid: Grid, y: float) -> int:
    return min(
        range(len(grid.rows)), key=lambda i: abs((grid.rows[i][0] + grid.rows[i][1]) / 2 - y)
    )


def _filled_rows(grid: Grid, lines: Sequence[Line], among: tuple[int, int]) -> list[int]:
    """The rows with something written in the columns `among` (marks grade those cells)."""
    low, high = grid.columns[among[0]][0], grid.columns[among[1]][1]
    filled: set[int] = set()
    for x1, y1, x2, y2, _ in lines:
        if low <= (x1 + x2) / 2 <= high:
            middle = (y1 + y2) / 2
            filled.update(i for i, row in enumerate(grid.rows) if row[0] <= middle <= row[1])
    return sorted(filled)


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
    if marked or tall:
        named_columns = _columns_named(grid, label)
        if named_columns is not None:
            return _column_box(grid, *named_columns)
    if wide and tall:
        return [grid.left, grid.header[0], grid.right, grid.bottom]
    if marked or tall:
        return _column_box(grid, *_columns_under(grid, box))
    named = _row_named(grid, label)
    if wide:
        return _row_box(grid, named if named is not None else _row_at(grid, box, span))
    col = _column(grid, box)
    quoted = _row_of_text(grid, lines, col, label)
    row = quoted if quoted is not None else named
    return _cell(grid, col, row if row is not None else _row_at(grid, box, span))


WIDE_GAP = 1.0
"""A gap between two words of one OCR line this many line heights wide parts two cells: OCR reads
a header row as one line ("Complexity per Layer   Sequential   Maximum Path Length")."""


def _pieces(line: OcrLine) -> list[tuple[str, tuple[int, int, int, int]]]:
    """The line's text and box, or one piece per run of words where its words sit far apart."""
    words = sorted(line.words, key=lambda w: w.box[0])
    height = max(1, line.box[3] - line.box[1])
    runs: list[list[Any]] = []
    for word in words:
        if runs and word.box[0] - runs[-1][-1].box[2] < WIDE_GAP * height:
            runs[-1].append(word)
        else:
            runs.append([word])
    if len(runs) < 2:
        return [(line.text, line.box)]
    return [
        (
            " ".join(w.text for w in run),
            (
                min(w.box[0] for w in run),
                min(w.box[1] for w in run),
                max(w.box[2] for w in run),
                max(w.box[3] for w in run),
            ),
        )
        for run in runs
    ]


def snap_table_boxes(spec: Spec, source: Source, ocr_lines: Sequence[OcrLine]) -> Spec:
    """The spec with its table tour's boxes on the table's real grid (unchanged if not a table
    tour, or if the OCR gives no usable grid). A callout quoting a column's header word, or
    graded with `marks`, gets the whole column."""
    body = spec.body
    if spec.type != "figure" or body.get("figure_kind") != "table" or not ocr_lines:
        return spec
    left, top = source.screen_rect[0], source.screen_rect[1]
    lines = [
        (int(b[0]) - left, int(b[1]) - top, int(b[2]) - left, int(b[3]) - top, text)
        for line in ocr_lines
        for text, b in _pieces(line)
        if text.strip()
    ]
    lines = [b for b in lines if not b[4].strip().casefold().startswith(CAPTION_WORDS)]
    grid = build_grid(lines)
    if grid is None or len(grid.columns) < 2 or not grid.rows:
        return spec

    callouts = [c for c in body.get("callouts", []) if isinstance(c, dict)]
    marked = {c.get("element_id") for c in callouts if c.get("marks")}
    titles = [_norm(t) for t in grid.titles]
    names = [_norm(n) for n in grid.names]
    groups = {_norm(t): span for t, span in grid.groups.items()}
    boxes: dict[str, list[int]] = {}
    for e in spec.elements:
        anchor = e.anchor
        if anchor is not None and hasattr(anchor, "box"):
            boxes[e.id] = list(anchor.box)
        elif anchor is not None and hasattr(anchor, "quote"):
            quote = _norm(str(anchor.quote))
            if e.id in marked or e.id in {c.get("element_id") for c in callouts}:
                is_header = quote in groups or quote in titles or quote in names
                by_label = _columns_named(grid, e.label) if is_header else None
                if by_label is not None:  # "Training Cost EN-DE column" quoting "EN-DE"
                    boxes[e.id] = _column_box(grid, *by_label)
                elif quote in groups:
                    boxes[e.id] = _column_box(grid, *groups[quote])
                elif quote in titles:
                    boxes[e.id] = _column_box(grid, titles.index(quote))
                elif quote in names and names.count(quote) == 1:
                    boxes[e.id] = _column_box(grid, names.index(quote))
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
        marks = (
            [m for m in callout.get("marks") or [] if isinstance(m, dict) and "box" in m]
            if isinstance(callout, dict)
            else []
        )
        across = len({_column(grid, list(m["box"])) for m in marks}) >= 2
        if isinstance(callout, dict) and marks and across:
            # A row graded across its columns (Full fine-tuning vs LoRA): each mark in its own
            # column, all in the row the callout names, else the row nearest the marks.
            row = _row_named(grid, labels.get(str(element_id), ""))
            if row is None:
                middle = sorted((m["box"][1] + m["box"][3]) / 2 for m in marks)[len(marks) // 2]
                row = _row_nearest(grid, middle)
            callout = {
                **callout,
                "marks": [
                    {**m, "box": _cell(grid, _column(grid, list(m["box"])), row)} for m in marks
                ],
            }
        elif isinstance(callout, dict) and marks and element_id in new_boxes:
            among = _columns_under(grid, new_boxes[element_id])
            filled = _filled_rows(grid, lines, among)
            snapped = []
            for i, mark in enumerate(marks):
                col = _column(grid, list(mark["box"]), among)
                if len(marks) == len(grid.rows):
                    row = i
                elif len(marks) == len(filled):  # one mark per cell that has a value
                    row = filled[i]
                else:
                    row = _row_at(grid, list(mark["box"]), span)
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
