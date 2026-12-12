"""Figure tour boxes snapped onto the figure's words and drawn blocks. The crops are Figures 1
and 2 of "Attention Is All You Need" (tests/data/figure_*.png), the words are what Windows OCR
read on them, and the model boxes are what GPT-4.1 answered on Dec 12 (the encoder boxed 30-140
px up and left, "linear, softmax" boxed at the bottom of the figure, Linear + Concat boxed
across the whole panel)."""

from __future__ import annotations

import base64
from pathlib import Path
from typing import Any

from tujie_agent.contracts import Source, Spec
from tujie_agent.pipeline.figure_snap import (
    Shapes,
    figure_words,
    find_shapes,
    quote_box,
    snap_box,
    snap_figure_boxes,
)
from tujie_agent.ports.ocr import OcrLine, OcrWord

DATA = Path(__file__).parent / "data"
LEFT, TOP = 300, 120  # where the selection is on the screen: OCR boxes are screen pixels

TRANSFORMER = [
    [("Output", (241, 22, 283, 35))],
    [("Probabilities", (226, 38, 300, 50))],
    [("Softmax", (240, 72, 284, 81))],
    [("Linear", (247, 104, 278, 114))],
    [("Add", (229, 140, 251, 150)), ("&", (255, 140, 262, 150)), ("Norm", (266, 140, 295, 150))],
    [("Feed", (250, 162, 276, 171))],
    [("Forward", (240, 176, 284, 186))],
    [("Add", (230, 212, 251, 222)), ("&", (255, 213, 262, 222)), ("Norm", (266, 213, 295, 222))],
    [("Add", (104, 226, 126, 235)), ("&", (130, 226, 137, 235)), ("Norm", (141, 226, 170, 235))],
    [("Multi-Head", (234, 234, 291, 244))],
    [("Feed", (124, 246, 150, 256))],
    [("Attention", (238, 249, 286, 258))],
    [("Forward", (116, 260, 158, 270))],
    [("Nx", (344, 261, 362, 272))],
    [("Add", (230, 297, 251, 306)), ("8", (255, 297, 262, 306)), ("Norm", (266, 297, 295, 306))],
    [("Nx", (34, 304, 52, 316))],
    [("Add", (104, 311, 126, 320)), ("&", (130, 311, 137, 320)), ("Norm", (141, 311, 170, 320))],
    [("Masked", (242, 318, 284, 328))],
    [("Multi-Head", (109, 332, 166, 341))],
    [("Multi-Head", (234, 332, 292, 342))],
    [("Attention", (114, 346, 161, 356))],
    [("Attention", (240, 347, 288, 357))],
    [("Positional", (24, 403, 82, 414))],
    [("Positional", (318, 406, 376, 417))],
    [("Encoding", (24, 420, 82, 434))],
    [("Encoding", (318, 423, 374, 437))],
    [("Output", (244, 443, 280, 455))],
    [("Input", (124, 444, 150, 455))],
    [("Embedding", (108, 458, 168, 470))],
    [("Embedding", (232, 458, 292, 470))],
    [("Outputs", (238, 504, 288, 518))],
    [("Inputs", (119, 505, 156, 518))],
    [("(shifted", (224, 522, 267, 536)), ("right)", (272, 522, 302, 536))],
    [
        ("Figure", (46, 554, 88, 569)),
        ("1:", (94, 554, 103, 566)),
        ("The", (108, 554, 134, 566)),
        ("Transformer", (138, 554, 218, 566)),
        ("-", (221, 560, 226, 562)),
        ("model", (230, 554, 270, 566)),
        ("architecture.", (274, 554, 353, 566)),
    ],
]
ATTENTION = [
    [
        ("Scaled", (72, 20, 114, 32)),
        ("Dot-Product", (118, 20, 197, 32)),
        ("Attention", (201, 20, 261, 32)),
    ],
    [("Multi-Head", (417, 20, 492, 32)), ("Attention", (496, 20, 556, 32))],
    [("Linear", (457, 58, 488, 68))],
    [("MatMul", (162, 76, 200, 86))],
    [("Concat", (452, 98, 490, 108))],
    [("SoftMax", (131, 110, 175, 120))],
    [("Mask", (124, 144, 152, 153)), ("(opt.)", (156, 144, 182, 156))],
    [("Scaled", (420, 147, 456, 157)), ("Dot-Product", (460, 147, 525, 157))],
    [("h", (576, 154, 582, 164))],
    [("Attention", (451, 162, 498, 171))],
    [("Scale", (138, 176, 168, 186))],
    [("Linear", (400, 209, 432, 218))],
    [("Linear", (456, 209, 488, 218))],
    [("Linear", (512, 209, 544, 218))],
    [("MatMul", (134, 211, 172, 221))],
    [("V", (410, 274, 420, 286))],
    [("K", (468, 274, 476, 286))],
    [
        ("Figure", (8, 346, 50, 361)),
        ("2:", (56, 346, 68, 358)),
        ("(left)", (77, 346, 109, 360)),
        ("Scaled", (115, 346, 158, 358)),
        ("Dot-Product", (164, 346, 244, 358)),
        ("Attention.", (250, 346, 314, 358)),
    ],
    [
        ("(right)", (325, 346, 366, 361)),
        ("Multi-Head", (372, 346, 448, 358)),
        ("Attention", (454, 346, 514, 358)),
        ("consists", (520, 346, 572, 358)),
        ("of", (577, 346, 592, 358)),
        ("several", (596, 346, 642, 358)),
    ],
    [
        ("attention", (8, 363, 64, 374)),
        ("layers", (68, 363, 106, 378)),
        ("running", (110, 363, 159, 378)),
        ("in", (164, 363, 176, 374)),
        ("parallel.", (180, 363, 231, 378)),
    ],
]

ENCODER = (64, 213, 190, 395)  # the rounded rectangle around the encoder stack
DECODER = (210, 128, 334, 395)
QKV = (125, 242, 214, 259)  # Q, K, V under the left diagram's arrows (OCR reads none of them)


def _png(name: str) -> bytes:
    return (DATA / name).read_bytes()


def _lines(words: list[list[tuple[str, tuple[int, int, int, int]]]]) -> list[OcrLine]:
    def move(b: tuple[int, int, int, int]) -> tuple[int, int, int, int]:
        return (b[0] + LEFT, b[1] + TOP, b[2] + LEFT, b[3] + TOP)

    return [
        OcrLine(
            text=" ".join(t for t, _ in line),
            box=move(
                (
                    min(b[0] for _, b in line),
                    min(b[1] for _, b in line),
                    max(b[2] for _, b in line),
                    max(b[3] for _, b in line),
                )
            ),
            words=tuple(OcrWord(t, move(b)) for t, b in line),
        )
        for line in words
    ]


def _source(png: bytes, lines: list[OcrLine], width: int, height: int) -> Source:
    return Source.model_validate(
        {
            "source_id": "s",
            "document_id": "d",
            "origin": "ocr",
            "text": "\n".join(line.text for line in lines),
            "regions": [
                {"id": "r1", "kind": "figure", "box": [LEFT, TOP, LEFT + width, TOP + height]}
            ],
            "screen_rect": [LEFT, TOP, LEFT + width, TOP + height],
        }
    )


def _spec(elements: list[tuple[str, dict[str, Any], str]], figure_kind: str = "diagram") -> Spec:
    return Spec.model_validate(
        {
            "version": 1,
            "type": "figure",
            "title": "t",
            "summary": "s",
            "language": "en",
            "elements": [
                {"id": f"e{i}", "label": label, "kind": "source", "anchor": anchor}
                for i, (label, anchor, _) in enumerate(elements, start=1)
            ],
            "body": {
                "region": "r1",
                "figure_kind": figure_kind,
                "callouts": [
                    {"element_id": f"e{i}", "role": role}
                    for i, (_, _, role) in enumerate(elements, start=1)
                ],
            },
        }
    )


def _snap(spec: Spec, name: str, words: Any, size: tuple[int, int]) -> dict[str, Any]:
    png = _png(name)
    lines = _lines(words)
    out = snap_figure_boxes(spec, _source(png, lines, *size), lines, base64.b64encode(png).decode())
    return {e.id: e.anchor.model_dump() if e.anchor else None for e in out.elements}


def _near(box: Any, want: tuple[int, int, int, int], tolerance: int = 4) -> bool:
    return all(abs(a - b) <= tolerance for a, b in zip(box, want, strict=True))


def test_blocks_of_the_transformer_figure() -> None:
    blocks = find_shapes(_png("figure_transformer.png")).blocks
    for want in (ENCODER, DECODER, (220, 68, 305, 85), (95, 242, 180, 277), (95, 439, 180, 474)):
        assert any(_near(b, want) for b in blocks), want  # stacks, Softmax, Feed Forward, ...


def test_transformer_boxes_land_on_their_blocks() -> None:
    spec = _spec(
        [
            ("Input embedding & positional encoding", {"quote": "Input Embedding"}, "label"),
            ("Encoder stack: attention and feed-forward", {"box": [32, 68, 173, 335]}, "panel"),
            ("Decoder stack: masked & regular attention", {"box": [225, 66, 367, 434]}, "panel"),
            ("Output embedding & positional encoding", {"quote": "Output Embedding"}, "label"),
            ("Feed-forward, linear, softmax layers", {"box": [224, 435, 363, 527]}, "other"),
        ]
    )
    got = _snap(spec, "figure_transformer.png", TRANSFORMER, (400, 575))
    assert _near(got["e2"]["box"], ENCODER)  # the stack holding attention and feed-forward
    assert _near(got["e3"]["box"], DECODER)  # the one the model's box overlaps
    assert _near(got["e5"]["box"], (220, 68, 305, 192))  # Softmax, Linear, the decoder's FFN
    # Quotes read across two columns are boxed on the block each label is written in.
    assert _near(got["e1"]["box"], (95, 439, 180, 474))
    assert _near(got["e4"]["box"], (220, 439, 305, 474))


def test_attention_boxes_land_on_their_panels() -> None:
    spec = _spec(
        [
            ("Scaled Dot-Product Attention: Flow", {"box": [68, 40, 175, 295]}, "region"),
            ("Q, K, V inputs", {"box": [39, 285, 185, 357]}, "label"),
            ("Multi-Head Attention: Parallel Heads", {"box": [340, 80, 635, 318]}, "region"),
            ("Linear, Concat, Linear", {"box": [358, 40, 625, 128]}, "other"),
        ]
    )
    got = _snap(spec, "figure_attention.png", ATTENTION, (650, 395))
    # The left diagram the box cut in half, not its title nor the right panel's block.
    assert _near(got["e1"]["box"], (117, 56, 218, 256), 6)
    # Q, K, V on the left were not read: the row of three letters under the arrows.
    assert got["e2"]["box"] == list(QKV)
    assert _near(got["e3"]["box"], (392, 38, 581, 285), 6)  # the whole right diagram
    assert _near(got["e4"]["box"], (444, 52, 500, 115))  # the Linear and Concat blocks


def test_a_good_box_stays_good() -> None:
    spec = _spec([("Encoder stack: attention and feed-forward", {"box": list(ENCODER)}, "panel")])
    got = _snap(spec, "figure_transformer.png", TRANSFORMER, (400, 575))
    assert got["e1"]["box"] == list(ENCODER)


def test_tables_are_left_to_the_table_grid() -> None:
    spec = _spec([("Encoder", {"box": [32, 68, 173, 335]}, "panel")], "table")
    got = _snap(spec, "figure_transformer.png", TRANSFORMER, (400, 575))
    assert got["e1"]["box"] == [32, 68, 173, 335]


def test_a_curve_is_not_moved_onto_its_legend() -> None:
    lines = _lines([[("Transformer", (300, 20, 380, 32))]])  # the legend entry
    spec = _spec([("Transformer (blue)", {"box": [300, 22, 390, 40]}, "series")], "line_chart")
    out = snap_figure_boxes(spec, _source(b"", lines, 400, 300), lines, None, Shapes())
    assert out.elements[0].anchor.box == [300, 22, 390, 40]  # type: ignore[union-attr]


def test_without_a_picture_words_still_place_boxes() -> None:
    spec = _spec(
        [
            ("Positional encoding", {"box": [5, 390, 100, 450]}, "label"),
            ("Feed-forward, linear, softmax layers", {"box": [224, 435, 363, 527]}, "other"),
        ]
    )
    lines = _lines(TRANSFORMER)
    out = snap_figure_boxes(spec, _source(b"", lines, 400, 575), lines, None, Shapes())
    boxes = [e.anchor.box for e in out.elements]  # type: ignore[union-attr]
    assert boxes[0] == [21, 400, 85, 437]  # tight on the words the box was around
    # Bare words far from the box (no block to say what they label): the box stays.
    assert boxes[1] == [224, 435, 363, 527]


def test_a_box_with_nothing_on_it_is_kept() -> None:
    assert snap_box([10, 10, 60, 60], "blue region", [], [], []) == [10, 10, 60, 60]


def test_a_broken_picture_has_no_shapes() -> None:
    assert find_shapes(b"not a png") == Shapes()


def test_loose_and_off_centre_boxes() -> None:
    spec = _spec(
        [
            ("N× Encoder block", {"box": [30, 105, 170, 340]}, "region"),  # top half only
            ("Decoder stack (N times)", {"box": [225, 80, 365, 545]}, "region"),  # far too tall
        ]
    )
    got = _snap(spec, "figure_transformer.png", TRANSFORMER, (400, 575))
    assert _near(got["e1"]["box"], ENCODER)
    assert _near(got["e2"]["box"], DECODER)


def test_unread_letters_are_found_and_captions_are_not_parts() -> None:
    spec = _spec(
        [
            ("Q, K, V inputs", {"box": [60, 320, 200, 390]}, "label"),  # on the caption
            ("Several attention layers", {"box": [8, 340, 320, 380]}, "other"),  # caption only
        ]
    )
    got = _snap(spec, "figure_attention.png", ATTENTION, (650, 395))
    assert got["e1"]["box"] == list(QKV)
    assert got["e2"]["box"] == [8, 340, 320, 380]


def test_quotes_go_to_the_line_that_reads_as_the_quote() -> None:
    title = [
        ("Accuracy", (20, 20, 90, 40)),
        ("on", (95, 20, 110, 40)),
        ("benchmarks", (115, 20, 230, 40)),
    ]
    zh_title = [(c, (300 + 12 * i, 20, 311 + 12 * i, 34)) for i, c in enumerate("推理延迟与批大小")]
    zh_axis = [(c, (330 + 12 * i, 360, 341 + 12 * i, 374)) for i, c in enumerate("批大小")]
    lines = _lines([title, zh_title, zh_axis])
    spec = _spec(
        [("y: accuracy", {"quote": "Accuracy (%)"}, "axis"), ("x", {"quote": "批大小"}, "axis")],
        "line_chart",
    )
    out = snap_figure_boxes(spec, _source(b"", lines, 640, 420), lines, None, Shapes())
    assert out.elements[0].anchor.model_dump() == {"quote": "Accuracy (%)"}  # not the title
    assert out.elements[1].anchor.box == [327, 357, 368, 377]  # type: ignore[union-attr]


def test_a_word_beside_the_stack_does_not_keep_it_from_its_stack() -> None:
    # "Nx" is written outside the encoder's rounded rectangle; attention and feed forward in it.
    label = "Encoder stack (N×): attention + feed forward"
    spec = _spec([(label, {"box": [32, 113, 183, 364]}, "region")])
    got = _snap(spec, "figure_transformer.png", TRANSFORMER, (400, 575))
    assert _near(got["e1"]["box"], ENCODER)


def test_an_ambiguous_quote_is_read_as_one_line_first() -> None:
    lines = _lines(ATTENTION)
    _, by_line = figure_words(lines, LEFT, TOP, 395)
    # The panel's title, not the block on the right that reads the same over two lines.
    assert quote_box("Scaled Dot-Product Attention", by_line) == (69, 17, 264, 35)
