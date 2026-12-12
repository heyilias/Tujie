"""Snaps a figure tour's boxes onto what is really drawn there.

The model boxes the parts of a figure in pixels of the crop, and guesses those pixels badly
(Dec 12, GPT-4.1 on the Transformer's Figure 1: the "Encoder stack" box 30-140 px up and left
of the encoder, "Linear, softmax" boxed at the bottom of the figure when those blocks are at its
top). There is no scaling bug: the crop is sent as is and its size is in the prompt; the model
just cannot point precisely. Two things on the crop can, without a model:

- the OCR words, with their boxes: a label that names words of the figure ("Feed-forward,
  linear, softmax") is near those words;
- the drawn blocks: closed shapes (a box around "Feed Forward", the rounded rectangle around
  the encoder stack), found as the areas a border closes off from the page's background.

Each box anchor is moved, after the model answers, onto the best of these candidates:

- each block that holds a word of every term the label names (a stack holds all its parts),
- the blocks around the nearest occurrence of each named term, joined,

picked by overlap with the model's box. A candidate far smaller or larger than the model's box,
or one that drops blocks the model's box fully held, is not taken. With no named term (on a
diagram, not a chart): a block the box mostly overlaps, or the one block of about its size it
clearly overlaps, or the block it loosely holds; else the drawings (ink groups, text aside) the
box mostly covers, for a panel cut in half. Otherwise the box is kept.

A short `quote` of a label is turned into a box on that label where it is written (on its block
when it fills it): the OCR may read it in another order ("Input Embedding" is read "Input",
"Embedding" across two columns), and the glass would light up words of two different blocks.

Tables (`figure_kind: "table"`) are snapped by `table_grid` instead.
"""

from __future__ import annotations

import base64
import binascii
import functools
import importlib
import io
import itertools
import math
import re
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

from tujie_agent.anchors.normalize import normalize
from tujie_agent.contracts import BoxAnchor, QuoteAnchor, Source, Spec
from tujie_agent.ports.ocr import OcrLine

Box = tuple[int, int, int, int]

INK = 160
"""Luminance below this is a drawn line or a letter; pastel block fills stay above it."""
MIN_BLOCK = (14, 10)
"""A closed area narrower or lower than this is a letter's hole, not a block."""
MAX_PIXELS = 4_000_000
BORDER = 2
"""A block's box is its inside grown by its border's width."""
WORD_PAD = 3
SIZE_RANGE = (0.1, 4.0)
"""A candidate's area over the model box's area: outside this range it is another thing."""
WORDS_MIN_RATIO = 0.33
"""Words alone (in no block) are a label: a model box three times their size means a region
(the panel under a title), not the label."""
BLOCK_ONLY_IOU = 0.5
NEAR = 20
STRAY_GAP = 10
LOOSE_INSIDE = 0.8
LOOSE_SHARE = 0.35
ALONE_IOU = 0.3
ALONE_SIZE = (0.4, 2.5)
DRAWING_GAP = 3
"""Ink this close (in px, each side) is one drawing: a diagram's arrows touch its blocks."""
DRAWING_SHARE = 0.5
"""A drawing is meant by a box that covers this much of it."""
DRAWING_IOU = 0.3
GLYPH_INK = 225
GLYPH_HEIGHT = (6, 30)
LETTER_ROW_DY = 4
LETTER_GAP = 60
LETTER_REACH = 150
QUOTE_BLOCK_RATIO = 3
"""A quoted label is boxed on its block when the block is at most this much bigger."""
MAX_COMBOS = 4000
CAPTION_WORDS = ("figure", "fig.", "fig ", "图", "table", "tab.", "表")
STOPWORDS = frozenset(
    {"a", "an", "and", "are", "as", "at", "by", "each", "for", "from", "in", "into", "is"}
    | {"it", "its", "of", "on", "or", "the", "then", "this", "to", "via", "vs", "with"}
    | {"figure", "fig", "part", "parts"}
)
NO_WORD_ROLES = frozenset({"series", "trend"})
"""A curve or a trend is not named by the words around it (the legend names it elsewhere)."""
BLOCK_KINDS = frozenset({"diagram", "image", "other"})
"""Figure kinds whose drawn blocks are parts (a chart's frame is not a part)."""


@dataclass(frozen=True)
class Word:
    token: str
    box: Box


def _stem(token: str) -> str:
    return (
        token[:-1] if len(token) > 3 and token.endswith("s") and not token.endswith("ss") else token
    )


def _tokens(text: str) -> list[str]:
    text = normalize(text).replace("\u00d7", "x")  # the times sign: "N times" is read "Nx"
    return [_stem(t) for t in re.findall(r"[a-z0-9]+|[\u4e00-\u9fff]", text)]


def _area(box: Sequence[int]) -> int:
    return max(0, box[2] - box[0]) * max(0, box[3] - box[1])


def _union(boxes: Sequence[Sequence[int]]) -> Box:
    return (
        min(b[0] for b in boxes),
        min(b[1] for b in boxes),
        max(b[2] for b in boxes),
        max(b[3] for b in boxes),
    )


def _intersection(a: Sequence[int], b: Sequence[int]) -> Box:
    return (max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3]))


def _iou(a: Sequence[int], b: Sequence[int]) -> float:
    inter = _area(_intersection(a, b))
    union = _area(a) + _area(b) - inter
    return inter / union if union > 0 else 0.0


def _center(box: Sequence[int]) -> tuple[float, float]:
    return (box[0] + box[2]) / 2, (box[1] + box[3]) / 2


def _holds(outer: Sequence[int], inner: Sequence[int]) -> bool:
    """The inner box's centre lies in the outer box."""
    cx, cy = _center(inner)
    return outer[0] <= cx <= outer[2] and outer[1] <= cy <= outer[3]


def _contains(outer: Sequence[int], inner: Sequence[int]) -> bool:
    return (
        outer[0] <= inner[0]
        and outer[1] <= inner[1]
        and inner[2] <= outer[2]
        and inner[3] <= outer[3]
    )


def _distance(point: tuple[float, float], box: Sequence[int]) -> float:
    dx = max(box[0] - point[0], 0.0, point[0] - box[2])
    dy = max(box[1] - point[1], 0.0, point[1] - box[3])
    return math.hypot(dx, dy)


def _gap(a: Sequence[int], b: Sequence[int]) -> float:
    dx = max(a[0] - b[2], b[0] - a[2], 0)
    dy = max(a[1] - b[3], b[1] - a[3], 0)
    return math.hypot(dx, dy)


def _window(np: Any, mask: Any, radius: int, need_all: bool) -> Any:
    """Erosion (`need_all`) or dilation of a boolean mask by a (2r+1) square, separably."""
    out = mask
    for axis in (0, 1):
        size = out.shape[axis]
        counts = np.cumsum(out if not need_all else ~out, axis=axis, dtype=np.int32)
        counts = np.concatenate([np.zeros_like(counts.take([0], axis=axis)), counts], axis=axis)
        hi = np.minimum(np.arange(size) + radius + 1, size)
        lo = np.maximum(np.arange(size) - radius, 0)
        window = counts.take(hi, axis=axis) - counts.take(lo, axis=axis)
        out = window == 0 if need_all else window > 0
    return out


def _opened(np: Any, mask: Any, radius: int) -> Any:
    """The mask without its parts thinner than 2r+1 pixels (lines, arrows, letters)."""
    return _window(np, _window(np, mask, radius, True), radius, False)


@dataclass
class _Components:
    """The 4-connected components of a boolean mask: each run of a row (y, x1, x2) with its
    component's number, and each component's bounding box."""

    runs: list[tuple[int, int, int, int]]
    boxes: dict[int, Box]


def _components(np: Any, mask: Any) -> _Components:
    """Runs per row, each joined to the overlapping runs of the row above (union-find)."""
    parent: list[int] = []
    spans: list[list[int]] = []

    def root(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    runs: list[tuple[int, int, int]] = []
    above: list[tuple[int, int, int]] = []
    edges = np.diff(np.pad(mask.astype(np.int8), ((0, 0), (1, 1))), axis=1)
    for y in range(mask.shape[0]):
        starts = np.flatnonzero(edges[y] == 1).tolist()
        ends = np.flatnonzero(edges[y] == -1).tolist()
        row: list[tuple[int, int, int]] = []
        k = 0
        for x1, x2 in zip(starts, ends, strict=True):
            run = len(parent)
            parent.append(run)
            spans.append([x1, y, x2, y + 1])
            while k < len(above) and above[k][1] <= x1:
                k += 1
            j = k
            while j < len(above) and above[j][0] < x2:
                a, b = root(above[j][2]), root(run)
                if a != b:
                    parent[b] = a
                    box, other = spans[a], spans[b]
                    box[0], box[1] = min(box[0], other[0]), min(box[1], other[1])
                    box[2], box[3] = max(box[2], other[2]), max(box[3], other[3])
                j += 1
            row.append((x1, x2, run))
            runs.append((y, x1, x2))
        above = row
    labelled = [(y, x1, x2, root(i)) for i, (y, x1, x2) in enumerate(runs)]
    boxes = {
        i: (spans[i][0], spans[i][1], spans[i][2], spans[i][3])
        for i in range(len(parent))
        if parent[i] == i
    }
    return _Components(labelled, boxes)


@dataclass(frozen=True)
class Shapes:
    """What is drawn on a figure, in crop pixels.

    - `blocks`: the closed shapes (boxes, rounded blocks, circles, the rounded rectangle around
      a stack), found two ways and both kept: each area that dark lines close off from the
      page's background (the inside of a box, letters in it and all), grown by its border; and
      each solid shape, ink and enclosed areas together without lines, arrows and letters
      (thinner than 7 px), so a stack whose inner lines split its inside is still one shape.
    - `drawings`: each group of ink a few pixels apart (a whole diagram with its arrows and
      labels, a title, a caption line).
    - `glyphs`: each letter-sized mark (faint strokes included), for the single letters OCR
      does not read ("Q", "K", "V" under a diagram's arrows).
    """

    blocks: list[Box] = field(default_factory=list)
    drawings: list[Box] = field(default_factory=list)
    glyphs: list[Box] = field(default_factory=list)


def find_shapes(png: bytes) -> Shapes:
    """The blocks and drawings of a picture; none without numpy and Pillow, or for a picture
    that cannot be read."""
    try:
        np: Any = importlib.import_module("numpy")
        pil_image: Any = importlib.import_module("PIL.Image")
    except ImportError:
        return Shapes()
    try:
        image = pil_image.open(io.BytesIO(png)).convert("L")
    except Exception:  # a broken picture: no shapes, the model's boxes stay
        return Shapes()
    width, height = image.size
    if width * height > MAX_PIXELS or width < MIN_BLOCK[0] or height < MIN_BLOCK[1]:
        return Shapes()
    ink = np.asarray(image) < INK
    paper = _components(np, ~ink)
    # Paper that reaches the picture's edge is the background; the rest is closed in by lines.
    inside = {
        i
        for i, (x1, y1, x2, y2) in paper.boxes.items()
        if x1 > 0 and y1 > 0 and x2 < width and y2 < height
    }
    enclosed = np.zeros_like(ink)
    for y, x1, x2, i in paper.runs:
        if i in inside:
            enclosed[y, x1:x2] = True
    found = [
        (
            max(0, x1 - BORDER),
            max(0, y1 - BORDER),
            min(width, x2 + BORDER),
            min(height, y2 + BORDER),
        )
        for i, (x1, y1, x2, y2) in paper.boxes.items()
        if i in inside
    ]
    solids = list(_components(np, _opened(np, enclosed | ink, 3)).boxes.values())
    found += solids

    def piece(box: Box) -> bool:
        """A part of a solid's inside that a line through it cut off, edge to edge (half of
        a stack): not a block of its own."""
        for s in solids:
            if s == box or not _contains(s, box):
                continue
            edge = BORDER + 3
            across = box[0] - s[0] <= edge and s[2] - box[2] <= edge
            down = box[1] - s[1] <= edge and s[3] - box[3] <= edge
            if across or down:
                return True
        return False

    blocks: list[Box] = []
    for box in found:
        if box[2] - box[0] < MIN_BLOCK[0] or box[3] - box[1] < MIN_BLOCK[1]:
            continue
        if box not in solids and piece(box):
            continue
        if _area(box) > 0.8 * width * height:
            continue  # a frame around the whole selection
        if any(_iou(box, kept) > 0.85 for kept in blocks):
            continue  # a box found as its inside and as a solid shape
        blocks.append(box)
    near = _window(np, ink, DRAWING_GAP, need_all=False)
    drawings = [
        (
            min(width, x1 + DRAWING_GAP),
            min(height, y1 + DRAWING_GAP),
            max(0, x2 - DRAWING_GAP),
            max(0, y2 - DRAWING_GAP),
        )
        for x1, y1, x2, y2 in _components(np, near).boxes.values()
    ]
    drawings = [b for b in drawings if b[2] - b[0] >= MIN_BLOCK[0] and b[3] - b[1] >= MIN_BLOCK[1]]
    glyphs = [
        b
        for b in _components(np, np.asarray(image) < GLYPH_INK).boxes.values()
        if GLYPH_HEIGHT[0] <= b[3] - b[1] <= GLYPH_HEIGHT[1]
        and 3 <= b[2] - b[0] <= 2 * (b[3] - b[1])
    ]
    return Shapes(blocks, drawings, glyphs)


@dataclass(frozen=True)
class Line:
    text: str
    words: list[Word]


def figure_words(
    lines: Sequence[OcrLine], left: int, top: int, height: int
) -> tuple[list[Word], list[Line]]:
    """The OCR words of the figure in crop pixels, as tokens, without the caption (and the
    lines under a caption in the lower half). Also each line with its words, for quotes."""
    rows = sorted(lines, key=lambda line: line.box[1])
    cut: int | None = None
    for line in rows:
        if normalize(line.text).startswith(CAPTION_WORDS) and line.box[1] - top > height / 2:
            cut = line.box[1]
            break
    words: list[Word] = []
    by_line: list[Line] = []
    for line in rows:
        if not line.text.strip() or (cut is not None and line.box[1] >= cut):
            continue
        if normalize(line.text).startswith(CAPTION_WORDS):
            continue
        mine: list[Word] = []
        for word in line.words or ():
            box = (word.box[0] - left, word.box[1] - top, word.box[2] - left, word.box[3] - top)
            mine += [Word(t, box) for t in _tokens(word.text)]
        if not line.words:
            box = (line.box[0] - left, line.box[1] - top, line.box[2] - left, line.box[3] - top)
            mine += [Word(t, box) for t in _tokens(line.text)]
        words += mine
        if mine:
            by_line.append(Line(line.text, mine))
    return words, by_line


def _written_as(token: str, present: set[str]) -> str | None:
    """How a label's word is written on the figure: as is, or shortened ("concatenation" is
    written "Concat", "normalization" "Norm"), or spelled out ("embed" is "Embedding")."""
    if token in present:
        return token
    longer = [p for p in present if len(p) >= 4 and token.startswith(p)]
    longer += [p for p in present if len(token) >= 5 and p.startswith(token)]
    return max(longer, key=len) if longer else None


def label_terms(label: str, words: Sequence[Word]) -> list[str]:
    """The distinct words of the label that are written on the figure, as written there
    (stopwords and single letters aside, unless the label writes the letter as a capital:
    "Q, K, V")."""
    capitals = set(re.findall(r"\b([A-Z])\b", label))
    present = {w.token for w in words}
    terms: list[str] = []
    for token in _tokens(label):
        if token in STOPWORDS or re.fullmatch(r"[\u4e00-\u9fff]", token):
            continue  # one Chinese character names nothing on its own
        if len(token) == 1 and token.upper() not in capitals:
            continue
        written = _written_as(token, present) if len(token) > 1 else token
        if written is not None and written in present and written not in terms:
            terms.append(written)
    return terms


def _nearest_cluster(
    terms: Sequence[str], words: Sequence[Word], near: Sequence[int]
) -> list[Word] | None:
    """One occurrence of each term: the closest together and nearest to `near`."""
    options = []
    for term in terms:
        found = [w for w in words if w.token == term]
        found.sort(key=lambda w: _distance(_center(w.box), near))
        options.append(found)
    per_term = max(1, int(MAX_COMBOS ** (1 / max(1, len(options)))))
    options = [found[:per_term] for found in options]
    best: tuple[float, list[Word]] | None = None
    for combo in itertools.product(*options):
        union = _union([w.box for w in combo])
        spread = math.hypot(union[2] - union[0], union[3] - union[1])
        cost = spread + 0.5 * _distance(_center(union), near)
        if best is None or cost < best[0]:
            best = (cost, list(combo))
    return best[1] if best else None


def _block_of(word: Word, blocks: Sequence[Box]) -> Box:
    """The smallest block around the word, else the word's own box, padded."""
    around = [b for b in blocks if _holds(b, word.box) and _area(b) > _area(word.box)]
    if around:
        return min(around, key=_area)
    x1, y1, x2, y2 = word.box
    return (x1 - WORD_PAD, y1 - WORD_PAD, x2 + WORD_PAD, y2 + WORD_PAD)


def snap_box(
    box: Sequence[int],
    label: str,
    words: Sequence[Word],
    blocks: Sequence[Box],
    drawings: Sequence[Box] = (),
    glyphs: Sequence[Box] = (),
    *,
    use_words: bool = True,
    use_blocks: bool = True,
) -> list[int]:
    """Where the model's box on the figure belongs (see the module's doc); the box itself when
    nothing on the figure is a better match."""
    model = (int(box[0]), int(box[1]), int(box[2]), int(box[3]))
    model_area = max(1, _area(model))
    held = [b for b in blocks if _contains(model, b)]

    def sized(candidate: Box) -> bool:
        return SIZE_RANGE[0] <= _area(candidate) / model_area <= SIZE_RANGE[1]

    def acceptable(candidate: Box) -> bool:
        if not sized(candidate):
            return False
        # The model boxed a group of blocks: a candidate that leaves most of them out is a part
        # of what it meant, not what it meant.
        if len(held) >= 2:
            kept = sum(1 for b in held if _contains(candidate, b))
            if kept * 2 < len(held):
                return False
        return True

    terms = label_terms(label, words) if use_words else []
    if terms:
        # Terms written only outside every block ("Nx" beside a stack) need not be inside.
        inner = [
            t
            for t in terms
            if any(w.token == t and any(_holds(b, w.box) for b in blocks) for w in words)
        ] or terms
        holding = [
            block
            for block in blocks
            if all(any(w.token == t and _holds(block, w.box) for w in words) for t in inner)
        ]
        candidates: list[tuple[Box, bool]] = [(block, False) for block in holding]
        bare: set[Box] = set()  # words in no block: only taken where the model's box is
        overlapping = [block for block in holding if _iou(block, model) > 0]
        if len(overlapping) >= 2:  # "attention and feed-forward" across both stacks
            candidates.append((_union(overlapping), False))
        cluster = _nearest_cluster(terms, words, model)
        if cluster:
            parts = [_block_of(w, blocks) for w in cluster]
            in_blocks = [part for part in parts if part in blocks]
            if in_blocks:
                # A word outside every block joins the cluster's blocks only when it is beside
                # them (the "Inputs" under its block), not a title across the figure.
                parts = in_blocks + [
                    part
                    for part in parts
                    if part not in blocks
                    and min(_gap(part, block) for block in in_blocks) <= STRAY_GAP
                ]
                candidates.append((_union(parts), True))
            else:
                joined = _union(parts)
                bare.add(joined)
                if _area(joined) >= WORDS_MIN_RATIO * model_area:
                    candidates.append((joined, True))
        candidates = [c for c in candidates if acceptable(c[0])]
        if candidates:
            best, _ = max(candidates, key=lambda c: (_iou(c[0], model), c[1], -_area(c[0])))
            near = (model[0] - NEAR, model[1] - NEAR, model[2] + NEAR, model[3] + NEAR)
            named_near = any(w.token in terms and _holds(near, w.box) for w in words)
            # Some named word written only there ("Softmax", "Linear"), not all of them also
            # written elsewhere (a panel's title naming the same words).
            only_there = any(
                not any(w.token == t and not _holds(best, w.box) for w in words) for t in terms
            )
            # Overlapping the model's box (bare words: only then); right beside it; or away,
            # when two or more named words are there, one only there, and none near the box.
            if (
                _iou(best, model) > 0
                or (best not in bare and _gap(best, model) <= NEAR)
                or (len(terms) >= 2 and only_there and not named_near and best not in bare)
            ):
                return list(best)
    letters = _letter_row(label, model, words, glyphs) if use_words else None
    if letters is not None:
        return list(letters)
    if use_blocks and blocks:
        block = max(blocks, key=lambda b: _iou(b, model))
        if _iou(block, model) >= BLOCK_ONLY_IOU:
            return list(block)
        # Boxed off-centre: one block of about the box's size overlaps it clearly, and no
        # other block (not inside it) comes close.
        best = max(blocks, key=lambda b: _iou(b, model))
        rivals = [b for b in blocks if b != best and not _contains(best, b)]
        runner_up = max((_iou(b, model) for b in rivals), default=0.0)
        ratio = _area(best) / model_area
        if (
            _iou(best, model) >= ALONE_IOU
            and runner_up < 0.5 * _iou(best, model)
            and ALONE_SIZE[0] <= ratio <= ALONE_SIZE[1]
        ):
            return list(best)
        # A stack boxed loosely: the biggest block mostly inside the box and a good part of it.
        loose = [
            b
            for b in blocks
            if _area(_intersection(b, model)) >= LOOSE_INSIDE * _area(b)
            and _area(b) >= LOOSE_SHARE * model_area
        ]
        if loose:
            # (the small blocks it holds besides are inside that block, or beside it: an
            # arrow's circle, a label)
            block = max(loose, key=_area)
            if sized(block):
                return list(block)
    if use_blocks:
        # A panel: the drawings the box mostly covers (the box cut half a diagram off, or
        # held it with empty margins), if that is still about where the box was.
        meant = [
            d
            for d in drawings
            if _area(_intersection(d, model)) >= DRAWING_SHARE * max(1, _area(d))
            and _area(d) >= 0.05 * model_area
        ]
        if meant:
            joined = _union(meant)
            if _iou(joined, model) >= DRAWING_IOU and acceptable(joined):
                return list(joined)
    return list(model)


def _diagonal(words: Sequence[Word]) -> float:
    x1, y1, x2, y2 = _union([w.box for w in words])
    return math.hypot(x2 - x1, y2 - y1)


def _squeezed(text: str) -> str:
    return re.sub(r"\s+", "", normalize(text))


def _letter_row(label: str, model: Box, words: Sequence[Word], glyphs: Sequence[Box]) -> Box | None:
    """For a label naming two or more single capitals ("Q, K, V inputs"): the nearest row of
    that many letters on the figure, read or not (OCR often skips lone letters)."""
    capitals = list(dict.fromkeys(re.findall(r"\b([A-Z])\b", label)))
    if len(capitals) < 2:
        return None
    named = [w.box for w in words if len(w.token) == 1 and w.token.upper() in capitals]
    unread = [g for g in glyphs if not any(_holds(w.box, g) for w in words)]
    letters = sorted(set(named + unread), key=lambda b: b[0])
    rows: list[list[Box]] = []
    for box in letters:
        cy = _center(box)[1]
        row = next(
            (
                r
                for r in rows
                if abs(_center(r[-1])[1] - cy) <= LETTER_ROW_DY and box[0] - r[-1][2] <= LETTER_GAP
            ),
            None,
        )
        if row is None:
            rows.append([box])
        else:
            row.append(box)
    rows = [r for r in rows if len(r) == len(capitals)]
    if not rows:
        return None
    reach = max(LETTER_REACH, 1.5 * math.hypot(model[2] - model[0], model[3] - model[1]))
    best = min(rows, key=lambda r: _gap(_union(r), model))
    if _gap(_union(best), model) > reach:
        return None
    x1, y1, x2, y2 = _union(best)
    return (x1 - WORD_PAD, y1 - WORD_PAD, x2 + WORD_PAD, y2 + WORD_PAD)


def quote_box(quote: str, lines: Sequence[Line], blocks: Sequence[Box] = ()) -> Box | None:
    """The box around a short quote's words where they are written together on the figure, in
    any reading order (one word above the other), or the block they label when they fill it:
    None if they are not all there, close, as the lines they are on read (a label on its own
    line before the same words inside a longer one: an axis title before the chart's title)."""
    tokens = _tokens(quote)
    if not tokens or len(tokens) > 8:
        return None
    words = [w for line in lines for w in line.words]
    line_of = {id(w): i for i, line in enumerate(lines) for w in line.words}
    options = []
    for token in tokens:
        found = [w for w in words if w.token == token]
        if not found:
            return None
        options.append(found[:6])
    wanted = _squeezed(quote)
    best: tuple[tuple[int, int, float], list[Word]] | None = None
    for combo in itertools.product(*options):
        uses = [(w.token, w.box) for w in combo]
        if len(set(uses)) < len(uses):
            continue  # one written word counted twice ("Embedding Embedding")
        ordered_lines = sorted(
            (lines[i] for i in {line_of[id(w)] for w in combo}),
            key=lambda ln: (ln.words[0].box[1], ln.words[0].box[0]),
        )
        written = "".join(_squeezed(ln.text) for ln in ordered_lines)
        if wanted not in written:
            continue  # "Accuracy (%)" is not the title "Accuracy on three benchmarks"
        # The closest reading: the fewest other words, then on the fewest lines (a title read
        # as one line before a block's label read over two), then the tightest.
        rank = (len(written) - len(wanted), len(ordered_lines), _diagonal(combo))
        if best is None or rank < best[0]:
            best = (rank, list(combo))
    if best is None:
        return None
    chosen = best[1]
    height = max(w.box[3] - w.box[1] for w in chosen)
    ordered = sorted(chosen, key=lambda w: (w.box[1], w.box[0]))
    for a, b in itertools.pairwise(ordered):
        if _gap(a.box, b.box) > 2.5 * height:
            return None  # the words are on the figure, but apart: not one label
    x1, y1, x2, y2 = _union([w.box for w in chosen])
    padded = (x1 - WORD_PAD, y1 - WORD_PAD, x2 + WORD_PAD, y2 + WORD_PAD)
    homes = {_block_of(w, blocks) for w in chosen}
    if len(homes) == 1:
        home = homes.pop()
        if home in blocks and _area(home) <= QUOTE_BLOCK_RATIO * _area(padded):
            return home  # "Input Embedding" written in its block: the block
    return padded


@functools.lru_cache(maxsize=4)
def _shapes_of(crop_png_base64: str) -> Shapes:
    """The crop's shapes, found once per crop (check, then each repair, snap the same crop)."""
    try:
        png = base64.b64decode(crop_png_base64, validate=True)
    except (binascii.Error, ValueError):
        return Shapes()
    return find_shapes(png)


def snap_figure_boxes(
    spec: Spec,
    source: Source,
    ocr_lines: Sequence[OcrLine],
    crop_png_base64: str | None,
    shapes: Shapes | None = None,
) -> Spec:
    """The spec with its figure tour's boxes on the figure's words and shapes (unchanged if it
    is not a figure tour of an OCR'd picture, or a table tour). `shapes`: already found."""
    body = spec.body
    if spec.type != "figure" or body.get("figure_kind") == "table" or source.origin != "ocr":
        return spec
    figures = [r for r in source.regions if r.kind == "figure"]
    if not figures:
        return spec
    left, top, right, bottom = source.screen_rect
    width, height = right - left, bottom - top
    words, by_line = figure_words(ocr_lines, left, top, height)
    if shapes is None:
        shapes = _shapes_of(crop_png_base64) if crop_png_base64 else Shapes()
    figure_kind = body.get("figure_kind")
    roles = {
        c.get("element_id"): c.get("role") for c in body.get("callouts", []) if isinstance(c, dict)
    }
    regions = [(r.box[0] - left, r.box[1] - top, r.box[2] - left, r.box[3] - top) for r in figures]
    written = [
        (line.box[0] - left, line.box[1] - top, line.box[2] - left, line.box[3] - top)
        for line in ocr_lines
    ]
    # A drawing that is mostly written lines is text (a caption, a title), not a part.
    drawings = [
        d
        for d in shapes.drawings
        if sum(_area(_intersection(d, w)) for w in written) < 0.5 * _area(d)
    ]

    def on_figure(box: Sequence[int]) -> Box | None:
        return next((r for r in regions if _holds(r, box)), None)

    def fitted(box: Sequence[int], region: Box) -> list[int] | None:
        x1, y1 = max(box[0], region[0], 0), max(box[1], region[1], 0)
        x2, y2 = min(box[2], region[2], width), min(box[3], region[3], height)
        return [x1, y1, x2, y2] if x2 - x1 >= 4 and y2 - y1 >= 4 else None

    elements = []
    for e in spec.elements:
        anchor = e.anchor
        new_box: list[int] | None = None
        if isinstance(anchor, BoxAnchor) and e.kind != "added":
            region = on_figure(anchor.box)
            if region is not None:
                role = roles.get(e.id)
                snapped = snap_box(
                    anchor.box,
                    e.label + (" " + e.term_en if e.term_en else ""),
                    [w for w in words if _holds(region, w.box)],
                    [b for b in shapes.blocks if _holds(region, b)],
                    [d for d in drawings if _holds(region, d)],
                    [g for g in shapes.glyphs if _holds(region, g)],
                    use_words=role not in NO_WORD_ROLES,
                    use_blocks=figure_kind in BLOCK_KINDS and role not in NO_WORD_ROLES | {"axis"},
                )
                new_box = fitted(snapped, region)
        elif isinstance(anchor, QuoteAnchor):
            # Box the label where it is written: the quote's words in reading order may be
            # words of two blocks ("Output", "Embedding" read across two columns).
            found = quote_box(anchor.quote, by_line, shapes.blocks)
            region = on_figure(found) if found is not None else None
            if found is not None and region is not None:
                new_box = fitted(found, region)
        if new_box is not None and (not isinstance(anchor, BoxAnchor) or new_box != anchor.box):
            e = e.model_copy(update={"anchor": BoxAnchor(box=new_box)})
        elements.append(e)
    return spec.model_copy(update={"elements": elements})
