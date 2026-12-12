"""Rebuilds text, table cells and code indentation from OCR line boxes (no model, no cost)."""

from __future__ import annotations

import re
from statistics import median

from tujie_agent.ports.ocr import BoxT, OcrLine

_CAPTION = re.compile(
    r"^(table|tab\.|figure|fig\.|表|图)\s*[0-9一二三四五六七八九十]", re.IGNORECASE
)


def _cjk(ch: str) -> bool:
    return "一" <= ch <= "鿿" or "　" <= ch <= "〿" or "＀" <= ch <= "￯"


def reading_order(lines: list[OcrLine]) -> list[OcrLine]:
    return [line for row in group_rows(lines) for line in sorted(row, key=lambda x: x.box[0])]


def join_paragraph(lines: list[OcrLine]) -> str:
    """Joins OCR lines into running text: CJK lines join directly, Latin ones with a space, and a
    word hyphenated across a line break is rejoined."""
    text = ""
    for line in reading_order(lines):
        piece = line.text.strip()
        if not piece:
            continue
        if not text:
            text = piece
        elif text.endswith("-") and piece[:1].islower():
            text = text[:-1] + piece
        elif _cjk(text[-1]) or _cjk(piece[0]):
            text += piece
        else:
            text += " " + piece
    return text


def group_rows(lines: list[OcrLine]) -> list[list[OcrLine]]:
    """Groups lines whose vertical centres are within half a line height of each other."""
    if not lines:
        return []
    height = median(max(1, line.box[3] - line.box[1]) for line in lines)
    rows: list[list[OcrLine]] = []
    for line in sorted(lines, key=lambda x: (x.box[1] + x.box[3]) / 2):
        centre = (line.box[1] + line.box[3]) / 2
        if rows:
            row_centre = median((x.box[1] + x.box[3]) / 2 for x in rows[-1])
            if abs(centre - row_centre) <= height / 2:
                rows[-1].append(line)
                continue
        rows.append([line])
    return rows


def table_cells(lines: list[OcrLine]) -> list[list[tuple[str, BoxT]]] | None:
    """Rows of (text, box). Columns are the merged x-ranges of all lines; None if the lines do
    not form at least 2 rows and 2 columns."""
    rows = group_rows(lines)
    columns = _columns(lines)
    # One wide line (a header read as one: "Complexity per Layer Sequential Maximum Path
    # Length") bridges the gaps and merges the columns: the rows with the most cells say better.
    if len(rows) >= 3:
        counts = sorted(len(row) for row in rows)
        dense = [
            line for row in rows if len(row) >= max(3, counts[len(counts) // 2]) for line in row
        ]
        by_rows = _columns(dense) if dense else []
        if len(by_rows) > len(columns):
            columns = by_rows
    if len(rows) < 2 or len(columns) < 2:
        return None

    table: list[list[tuple[str, BoxT]]] = []
    for row in rows:
        cells: list[list[OcrLine]] = [[] for _ in columns]
        for line in row:
            centre = (line.box[0] + line.box[2]) / 2
            index = next(
                (i for i, (a, b) in enumerate(columns) if a <= centre <= b),
                min(range(len(columns)), key=lambda i: abs(columns[i][0] - centre)),
            )
            cells[index].append(line)
        table.append([_merge(cell) for cell in cells])
    return table


def _columns(lines: list[OcrLine]) -> list[list[int]]:
    """The merged x-ranges of `lines`, left to right."""
    columns: list[list[int]] = []
    for x1, x2 in sorted((line.box[0], line.box[2]) for line in lines):
        if columns and x1 <= columns[-1][1]:
            columns[-1][1] = max(columns[-1][1], x2)
        else:
            columns.append([x1, x2])
    return columns


def _merge(lines: list[OcrLine]) -> tuple[str, BoxT]:
    if not lines:
        return "", (0, 0, 0, 0)
    ordered = sorted(lines, key=lambda x: x.box[0])
    box = (
        min(x.box[0] for x in lines),
        min(x.box[1] for x in lines),
        max(x.box[2] for x in lines),
        max(x.box[3] for x in lines),
    )
    return " ".join(x.text.strip() for x in ordered), box


def code_lines(lines: list[OcrLine]) -> list[str]:
    """One string per visual line, with indentation rebuilt from x-positions: the left-most line
    is column 0 and every character width to its right is one space (snapped to 4 when close)."""
    rows = group_rows(lines)
    if not rows:
        return []
    widths = [
        (line.box[2] - line.box[0]) / len(line.text)
        for line in lines
        if len(line.text.strip()) >= 3
    ]
    char_width = median(widths) if widths else 10.0
    left = min(line.box[0] for line in lines)
    result: list[str] = []
    for row in rows:
        ordered = sorted(row, key=lambda x: x.box[0])
        indent = round((ordered[0].box[0] - left) / char_width)
        nearest = round(indent / 4) * 4
        if abs(indent - nearest) <= 1:
            indent = nearest
        result.append(" " * indent + " ".join(x.text.strip() for x in ordered))
    return result


MAX_CAPTION_ROWS = 3


def _is_caption_row(row: list[OcrLine], width: int) -> bool:
    """One piece of text spanning much of the block, or one that starts like a caption."""
    if len(row) != 1:
        return False
    line = row[0]
    text = line.text.strip()
    wide = (line.box[2] - line.box[0]) >= 0.5 * width and len(text) >= 20
    return wide or bool(_CAPTION.match(text))


def split_captions(
    lines: list[OcrLine],
) -> tuple[list[OcrLine], list[OcrLine], list[OcrLine]]:
    """(caption lines above, the lines between, caption lines below). A table's caption or title
    is one wide line of prose above or below its grid; left in, it would merge every column of
    the grid into one."""
    rows = group_rows(lines)
    if len(rows) < 3:
        return [], lines, []
    width = max(x.box[2] for x in lines) - min(x.box[0] for x in lines)
    above: list[OcrLine] = []
    below: list[OcrLine] = []
    while rows and len(above) < MAX_CAPTION_ROWS and _is_caption_row(rows[0], width):
        above += rows.pop(0)
    while rows and len(below) < MAX_CAPTION_ROWS and _is_caption_row(rows[-1], width):
        below = rows.pop() + below
    return above, [x for row in rows for x in row], below


def looks_like_table_picture(lines: list[OcrLine], max_cell_chars: int = 30) -> bool:
    """A screenshot of a table, even one OCR has left holes in (it drops or mangles maths like
    `O(n²·d)`): 3+ columns, 3+ rows that fill 2+ of them, a full header row, short cells."""
    cells = table_cells(lines)
    if cells is None or len(cells[0]) < 3:
        return False
    filled = [[text for text, _ in row if text] for row in cells]
    texts = [text for row in filled for text in row]
    columns = len(cells[0])
    return (
        sum(1 for row in filled if len(row) >= 2) >= 3
        and any(len(row) >= max(3, columns - 1) for row in filled)
        and sum(len(t) for t in texts) / len(texts) <= max_cell_chars
    )


def looks_like_table(lines: list[OcrLine], max_cell_chars: int = 24) -> bool:
    """A block the layout model called text, but whose lines form a grid of short cells (a table
    drawn without borders): at least 2 rows, 2 columns, every row filling 2+ columns."""
    cells = table_cells(lines)
    if cells is None:
        return False
    filled = [[text for text, _ in row if text] for row in cells]
    texts = [text for row in filled for text in row]
    return (
        all(len(row) >= 2 for row in filled)
        and sum(len(t) for t in texts) / len(texts) <= max_cell_chars
    )


# "Table 1:", "Table l." (OCR reads 1 as l or I), "Tab. 2", "表 3": a table's own caption, not a
# sentence that mentions one ("Table 2 shows ...").
_TABLE_CAPTION = re.compile(r"^(table|tab\.)\s*[0-9lI]{1,3}\s*[:.]|^表\s*[0-9一二三四五六七八九十]")
_NUMBER_CELL = re.compile(r"^[\s\d.,·•×x%±+\-−()\[\]eE^]*\d[\s\d.,·•×x%±+\-−()\[\]eE^]*$")
MIN_TABLE_ROWS = 3
MULTI_CELL_SHARE = 0.5
MIN_NUMBER_ROWS = 3


def _multi_cell_rows(rows: list[list[OcrLine]]) -> int:
    return sum(1 for row in rows if len(row) >= 2)


def looks_like_table_crop(lines: list[OcrLine]) -> bool:
    """Surely a table, not a diagram whose labels happen to line up (`looks_like_table_picture`
    takes those too): a grid of rows under or over a "Table N:" caption, or rows of several
    pieces most of which hold a number. Prose reads as one piece per row, so it never passes;
    neither does a wide row that merges the columns, or a caption read as two lines."""
    rows = group_rows(lines)
    if len(rows) < MIN_TABLE_ROWS + 1:
        return False
    texts = [" ".join(x.text.strip() for x in row) for row in rows]
    edge = [i for i in (*range(min(3, len(rows))), *range(max(0, len(rows) - 3), len(rows)))]
    captioned = [i for i in dict.fromkeys(edge) if _TABLE_CAPTION.match(texts[i].strip())]
    grid = group_rows(split_captions(lines)[1])
    if len(grid) < MIN_TABLE_ROWS:
        return False
    multi = _multi_cell_rows(grid) >= MULTI_CELL_SHARE * len(grid)
    if captioned:
        return multi
    numbers = sum(
        1 for row in grid if len(row) >= 2 and any(_NUMBER_CELL.match(x.text) for x in row)
    )
    return multi and numbers >= max(MIN_NUMBER_ROWS, len(grid) // 2)
