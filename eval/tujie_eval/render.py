"""Draws the dataset's crops with Pillow, from text, using fonts that ship with Windows.

Every renderer returns the image and `drawn`, the text it put on the image in reading order
(top to bottom, left to right). `drawn` is the OCR reference: the label's `source_text`.
Rendering is deterministic for a given Pillow version and font files.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from functools import cache
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

FONTS_DIR = Path("C:/Windows/Fonts")
FONT_FILES: dict[str, tuple[str, int]] = {
    "serif": ("cambria.ttc", 0),
    "serif-bold": ("cambriab.ttf", 0),
    "serif-italic": ("cambriai.ttf", 0),
    "times": ("times.ttf", 0),
    "times-bold": ("timesbd.ttf", 0),
    "math": ("cambria.ttc", 1),  # Cambria Math
    "sans": ("segoeui.ttf", 0),
    "sans-bold": ("segoeuib.ttf", 0),
    "sans-semibold": ("seguisb.ttf", 0),
    "mono": ("consola.ttf", 0),
    "cjk": ("msyh.ttc", 0),
    "cjk-bold": ("msyhbd.ttc", 0),
}

INK = (28, 28, 30)
MUTED = (96, 99, 106)
RULE = (60, 60, 64)
PAPER = (255, 255, 255)
SERIES = [(52, 101, 164), (222, 120, 40), (90, 160, 90), (150, 90, 170)]

Rgb = tuple[int, int, int]


@cache
def font(name: str, size: int) -> ImageFont.FreeTypeFont:
    file, index = FONT_FILES[name]
    return ImageFont.truetype(str(FONTS_DIR / file), size, index=index)


def fonts_available() -> bool:
    return all((FONTS_DIR / file).is_file() for file, _ in FONT_FILES.values())


@dataclass(frozen=True)
class Rendered:
    image: Image.Image
    drawn: str


# ---------------------------------------------------------------- text layout

_CJK = re.compile(r"[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]")
_TOKEN = re.compile(
    r"[\u3400-\u9fff]|[\u3000-\u303f\uff00-\uffef]|[^\s\u3000-\u303f\u3400-\u9fff\uff00-\uffef]+|\s+"
)


def is_cjk(text: str) -> bool:
    return bool(_CJK.search(text))


def wrap(text: str, face: ImageFont.FreeTypeFont, width: int) -> list[str]:
    """Greedy word wrap; Chinese characters may break anywhere (but not before punctuation)."""
    lines: list[str] = []
    for paragraph in text.split("\n"):
        line = ""
        for token in _TOKEN.findall(paragraph):
            candidate = line + token
            if face.getlength(candidate.rstrip()) <= width or not line.strip():
                line = candidate
                continue
            if re.fullmatch(r"[\u3000-\u303f\uff00-\uffef]", token):  # no punctuation at a start
                line = candidate
                continue
            lines.append(line.rstrip())
            line = token.lstrip()
        lines.append(line.rstrip())
    return lines


def _canvas(
    width: int, height: int, background: Rgb = PAPER
) -> tuple[Image.Image, ImageDraw.ImageDraw]:
    image = Image.new("RGB", (width, height), background)
    return image, ImageDraw.Draw(image)


def line_height(face: ImageFont.FreeTypeFont, spacing: float = 1.45) -> int:
    ascent, descent = face.getmetrics()
    return round((ascent + descent) * spacing)


# ---------------------------------------------------------------- paragraphs


def paragraph(
    text: str,
    *,
    heading: str | None = None,
    caption: str | None = None,
    face: str = "serif",
    size: int = 19,
    width: int = 860,
    margin: int = 24,
) -> Rendered:
    """A paper paragraph, optionally with a section heading above and a note in grey below."""
    cjk = is_cjk(text)
    body = font("cjk" if cjk else face, size)
    head = font(
        "cjk-bold" if cjk else f"{face}-bold" if f"{face}-bold" in FONT_FILES else face, size + 3
    )
    small = font("cjk" if cjk else face, size - 3)
    blocks: list[tuple[list[str], ImageFont.FreeTypeFont, Rgb]] = []
    if heading:
        blocks.append((wrap(heading, head, width), head, INK))
    blocks.append((wrap(text, body, width), body, INK))
    if caption:
        blocks.append((wrap(caption, small, width), small, MUTED))
    height = margin * 2 + sum(len(lines) * line_height(f) + 8 for lines, f, _ in blocks) - 8
    image, draw = _canvas(width + margin * 2, height)
    y = margin
    drawn: list[str] = []
    for lines, face_, colour in blocks:
        for line in lines:
            draw.text((margin, y), line, font=face_, fill=colour)
            y += line_height(face_)
        y += 8
        drawn.append("\n".join(lines))
    return Rendered(image, "\n".join(drawn))


# ---------------------------------------------------------------- equations

EqPart = tuple[str, str]
"""(text, style): style is "n" (normal), "sub", "sup" or "it" (italic serif)."""


def equation(
    lines: Sequence[Sequence[EqPart]],
    *,
    where: str | None = None,
    label: str | None = None,
    size: int = 30,
    margin: int = 28,
) -> Rendered:
    """Display equations (one per line, centred, with an optional "(n)" number) and an optional
    "where ..." sentence below, as papers write them."""
    main = font("math", size)
    script = font("math", round(size * 0.62))
    prose = font("serif", 19)

    def part_width(part: EqPart) -> float:
        text, style = part
        return (script if style in ("sub", "sup") else main).getlength(text)

    widths = [sum(part_width(p) for p in parts) for parts in lines]
    where_lines = wrap(where, prose, 820) if where else []
    inner = max([*widths, *(prose.getlength(w) for w in where_lines), 520.0])
    width = round(inner) + margin * 2 + (70 if label else 0)
    row = line_height(main, 1.7)
    height = (
        margin * 2 + row * len(lines) + len(where_lines) * line_height(prose) + (10 if where else 0)
    )
    image, draw = _canvas(width, height)
    ascent = main.getmetrics()[0]
    drawn: list[str] = []
    y = margin
    for parts, line_width in zip(lines, widths, strict=True):
        x = (width - (70 if label else 0) - line_width) / 2
        for text, style in parts:
            if style == "sub":
                draw.text((x, y + ascent * 0.55), text, font=script, fill=INK)
            elif style == "sup":
                draw.text((x, y - ascent * 0.12), text, font=script, fill=INK)
            else:
                draw.text((x, y), text, font=main, fill=INK)
            x += part_width((text, style))
        if label:
            draw.text((width - margin - prose.getlength(label), y + 6), label, font=prose, fill=INK)
        drawn.append("".join(text for text, _ in parts) + (f" {label}" if label else ""))
        y += row
    y += 10
    for line in where_lines:
        draw.text((margin, y), line, font=prose, fill=INK)
        y += line_height(prose)
    if where_lines:
        drawn.append("\n".join(where_lines))
    return Rendered(image, "\n".join(drawn))


# ---------------------------------------------------------------- tables


def table(
    rows: Sequence[Sequence[str]],
    *,
    caption: str | None = None,
    face: str = "times",
    size: int = 19,
    margin: int = 22,
    pad_x: int = 18,
    grid: bool = False,
) -> Rendered:
    """A results table: header row bold, booktabs rules (or a full grid), caption above."""
    cjk = any(is_cjk(cell) for row in rows for cell in row)
    body = font("cjk" if cjk else face, size)
    bold = font("cjk-bold" if cjk else f"{face}-bold", size)
    cap = font("cjk" if cjk else face, size - 1)
    columns = len(rows[0])
    col_w = [
        max((bold if r == 0 else body).getlength(row[c]) for r, row in enumerate(rows)) + pad_x * 2
        for c in range(columns)
    ]
    table_w = round(sum(col_w))
    row_h = line_height(body, 1.9)
    cap_lines = wrap(caption, cap, max(table_w, 420)) if caption else []
    cap_h = len(cap_lines) * line_height(cap) + (10 if caption else 0)
    width = max(table_w, *(round(cap.getlength(c)) for c in cap_lines), 0) + margin * 2
    height = margin * 2 + cap_h + row_h * len(rows) + 6
    image, draw = _canvas(width, height)
    drawn: list[str] = []
    y = margin
    for line in cap_lines:
        draw.text((margin, y), line, font=cap, fill=INK)
        y += line_height(cap)
    if cap_lines:
        drawn.append("\n".join(cap_lines))
        y += 10
    top = y
    draw.line([(margin, y), (margin + table_w, y)], fill=RULE, width=2)
    pad_y = (row_h - sum(body.getmetrics())) // 2
    for r, row in enumerate(rows):
        x = float(margin)
        for c, cell in enumerate(row):
            draw.text((x + pad_x, y + pad_y), cell, font=bold if r == 0 else body, fill=INK)
            x += col_w[c]
        y += row_h
        if r == 0 or grid:
            draw.line([(margin, y), (margin + table_w, y)], fill=RULE, width=1)
        drawn.append("\t".join(row))
    draw.line([(margin, y), (margin + table_w, y)], fill=RULE, width=2)
    if grid:
        x = float(margin)
        for w in [0, *col_w]:
            x += w
            draw.line([(round(x), top), (round(x), y)], fill=RULE, width=1)
        draw.line([(margin, top), (margin, y)], fill=RULE, width=1)
    return Rendered(image, "\n".join(drawn))


# ---------------------------------------------------------------- code

_KEYWORDS = re.compile(
    r"\b(def|return|for|in|while|if|elif|else|import|from|as|class|None|True|False|and|or|not|"
    r"struct|int|void|const|let|function|null|new|this|typeof|with|lambda)\b"
)
_STRING = re.compile(r"(\"[^\"]*\"|'[^']*')")
_COMMENT = re.compile(r"(#.*|//.*)$")


def _code_tokens(line: str) -> list[tuple[str, Rgb]]:
    """Splits a line into coloured runs, like an editor's light theme."""
    spans: list[tuple[int, int, Rgb]] = []
    for pattern, colour in (
        (_COMMENT, (0, 128, 0)),
        (_STRING, (163, 21, 21)),
        (_KEYWORDS, (0, 0, 200)),
    ):
        for match in pattern.finditer(line):
            if not any(s < match.end() and match.start() < e for s, e, _ in spans):
                spans.append((match.start(), match.end(), colour))
    spans.sort()
    out: list[tuple[str, Rgb]] = []
    at = 0
    for start, end, colour in spans:
        if start > at:
            out.append((line[at:start], INK))
        out.append((line[start:end], colour))
        at = end
    if at < len(line):
        out.append((line[at:], INK))
    return out


def code(
    source: str, *, size: int = 18, margin: int = 20, background: Rgb = (250, 250, 250)
) -> Rendered:
    mono = font("mono", size)
    lines = source.rstrip("\n").split("\n")
    char_w = mono.getlength("M")
    row = line_height(mono, 1.35)
    width = round(max(len(line) for line in lines) * char_w) + margin * 2
    height = row * len(lines) + margin * 2
    image, draw = _canvas(max(width, 360), height, background)
    for n, line in enumerate(lines):
        col = 0
        for text, colour in _code_tokens(line):
            draw.text((margin + col * char_w, margin + n * row), text, font=mono, fill=colour)
            col += len(text)
    return Rendered(image, "\n".join(lines))


# ---------------------------------------------------------------- charts


@dataclass(frozen=True)
class Chart:
    kind: str  # "bar", "grouped_bar" or "line"
    title: str
    categories: Sequence[str]
    """x tick labels (bars) or x values (lines)."""
    series: Sequence[tuple[str, Sequence[float]]]
    y_label: str
    x_label: str = ""
    y_max: float = 100.0
    y_ticks: Sequence[float] = (0, 25, 50, 75, 100)


def _fmt(value: float) -> str:
    return f"{value:g}"


def draw_chart(
    image: Image.Image, chart: Chart, box: tuple[int, int, int, int], scale: float = 1.0
) -> list[str]:
    """Draws the chart in `box` (x1, y1, x2, y2); returns the labels drawn, in reading order."""
    draw = ImageDraw.Draw(image)
    x1, y1, x2, y2 = box
    s = scale
    cjk = is_cjk(chart.title + "".join(chart.categories))
    title_f = font("cjk-bold" if cjk else "sans-semibold", round(17 * s))
    tick_f = font("cjk" if cjk else "sans", round(13 * s))
    drawn = [chart.title]
    draw.text((x1, y1), chart.title, font=title_f, fill=INK)
    legend_y = y1 + round(28 * s)
    if len(chart.series) > 1:
        x = float(x1)
        for (name, _), colour in zip(chart.series, SERIES, strict=False):
            draw.rectangle(
                [round(x), legend_y + 3, round(x + 12 * s), legend_y + 3 + round(12 * s)],
                fill=colour,
            )
            draw.text((x + 18 * s, legend_y), name, font=tick_f, fill=INK)
            x += 18 * s + tick_f.getlength(name) + 22 * s
        drawn.append(" ".join(name for name, _ in chart.series))
    top = legend_y + round(30 * s)
    left = x1 + round(64 * s)
    bottom = y2 - round((46 if chart.x_label else 28) * s)
    right = x2 - round(10 * s)
    # y axis: label rotated, ticks and light grid lines
    label_img = Image.new("RGB", (round(tick_f.getlength(chart.y_label)) + 4, round(18 * s)), PAPER)
    ImageDraw.Draw(label_img).text((2, 0), chart.y_label, font=tick_f, fill=MUTED)
    rotated = label_img.rotate(90, expand=True)
    image.paste(rotated, (x1, round((top + bottom) / 2 - rotated.height / 2)))
    ticks: list[str] = []
    for tick in chart.y_ticks:
        y = bottom - (bottom - top) * tick / chart.y_max
        draw.line([(left, round(y)), (right, round(y))], fill=(232, 232, 236), width=1)
        label = _fmt(tick)
        draw.text(
            (left - 8 * s - tick_f.getlength(label), y - 9 * s), label, font=tick_f, fill=MUTED
        )
        ticks.append(label)
    draw.line([(left, top), (left, bottom), (right, bottom)], fill=RULE, width=1)
    n = len(chart.categories)
    slot = (right - left) / n
    if chart.kind in ("bar", "grouped_bar"):
        k = len(chart.series)
        bar_w = slot * 0.7 / k
        for i in range(n):
            for j, ((_, values), colour) in enumerate(zip(chart.series, SERIES, strict=False)):
                bx = left + slot * i + slot * 0.15 + bar_w * j
                by = bottom - (bottom - top) * values[i] / chart.y_max
                draw.rectangle(
                    [round(bx), round(by), round(bx + bar_w - 2), bottom - 1], fill=colour
                )
    else:
        for (_, values), colour in zip(chart.series, SERIES, strict=False):
            points = [
                (left + slot * (i + 0.5), bottom - (bottom - top) * v / chart.y_max)
                for i, v in enumerate(values)
            ]
            draw.line(
                [(round(x), round(y)) for x, y in points], fill=colour, width=max(2, round(2.5 * s))
            )
    for i, category in enumerate(chart.categories):
        cx = left + slot * (i + 0.5)
        draw.text(
            (cx - tick_f.getlength(category) / 2, bottom + 6 * s), category, font=tick_f, fill=MUTED
        )
    if chart.x_label:
        draw.text(
            ((left + right) / 2 - tick_f.getlength(chart.x_label) / 2, bottom + 26 * s),
            chart.x_label,
            font=tick_f,
            fill=MUTED,
        )
    # Reading order on the image: title, legend, y ticks (top first), y label, x ticks, x label.
    drawn += [*reversed(ticks), chart.y_label, " ".join(chart.categories)]
    if chart.x_label:
        drawn.append(chart.x_label)
    return drawn


def figure(
    chart: Chart, *, caption: str, width: int = 640, height: int = 380, margin: int = 20
) -> Rendered:
    """A paper figure: the chart, and its caption below."""
    cap_f = font("cjk" if is_cjk(caption) else "serif", 17)
    cap_lines = wrap(caption, cap_f, width - margin * 2)
    total_h = height + len(cap_lines) * line_height(cap_f) + margin
    image, draw = _canvas(width, total_h)
    drawn = draw_chart(image, chart, (margin, margin, width - margin, height - 4))
    y = height + 6
    for line in cap_lines:
        draw.text((margin, y), line, font=cap_f, fill=INK)
        y += line_height(cap_f)
    drawn.append("\n".join(cap_lines))
    return Rendered(image, "\n".join(drawn))


# ---------------------------------------------------------------- social posts


def post(
    *,
    name: str,
    handle: str,
    text: str,
    chart: Chart | None = None,
    footer: str = "",
    width: int = 600,
    margin: int = 18,
) -> Rendered:
    """A social-media post card: avatar, name and handle, the text, an optional small chart."""
    cjk = is_cjk(text)
    body = font("cjk" if cjk else "sans", 17)
    name_f = font("cjk-bold" if is_cjk(name) else "sans-bold", 16)
    meta = font("cjk" if is_cjk(handle + footer) else "sans", 14)
    text_w = width - margin * 2
    lines = wrap(text, body, text_w)
    chart_h = 250 if chart else 0
    height = margin * 2 + 52 + len(lines) * line_height(body, 1.4) + chart_h + (34 if footer else 0)
    image, draw = _canvas(width, height, (255, 255, 255))
    draw.rounded_rectangle(
        [1, 1, width - 2, height - 2], radius=14, outline=(225, 228, 232), width=2
    )
    draw.ellipse([margin, margin, margin + 40, margin + 40], fill=(120, 140, 200))
    draw.text((margin + 52, margin + 1), name, font=name_f, fill=INK)
    draw.text((margin + 52, margin + 22), handle, font=meta, fill=MUTED)
    drawn = [name, handle]
    y = margin + 56
    for line in lines:
        draw.text((margin, y), line, font=body, fill=INK)
        y += line_height(body, 1.4)
    drawn.append("\n".join(lines))
    if chart:
        y += 8
        draw.rounded_rectangle(
            [margin, y, width - margin, y + chart_h - 16], radius=8, outline=(230, 232, 236)
        )
        drawn += draw_chart(
            image, chart, (margin + 12, y + 10, width - margin - 12, y + chart_h - 26), 0.9
        )
        y += chart_h
    if footer:
        draw.text((margin, y + 4), footer, font=meta, fill=MUTED)
        drawn.append(footer)
    return Rendered(image, "\n".join(drawn))
