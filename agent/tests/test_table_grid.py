"""Table tour boxes snapped onto the OCR grid: the numbers are Table 1 of "Attention Is All You
Need" as Windows OCR read it and as GPT-4.1 boxed it (Dec 11: every row ~45 px too high)."""

import types

from tujie_agent.contracts import Spec
from tujie_agent.pipeline.table_grid import build_grid, snap_table_boxes
from tujie_agent.ports.ocr import OcrLine

LINES = [
    ((22, 26, 514, 44), "Table 1: Cost of layer types for sequence length n and dimension d."),
    ((40, 76, 129, 93), "Layer type"),
    ((188, 76, 360, 94), "Complexity per layer"),
    ((396, 76, 515, 93), "Sequential ops"),
    ((551, 76, 688, 94), "Max path length"),
    ((40, 118, 142, 132), "Self-attention"),
    ((187, 118, 222, 135), "0(n2"),
    ((396, 118, 432, 135), "0(1)"),
    ((40, 160, 114, 174), "Recurrent"),  # its cells were not read at all
    ((40, 202, 152, 216), "Convolutional"),
    ((551, 202, 637, 220), "O(log_k n)"),
]
OCR = [OcrLine(text=t, box=b) for b, t in LINES]
SOURCE = types.SimpleNamespace(screen_rect=[0, 0, 728, 258])


def _spec(figure_kind: str = "table") -> Spec:
    def el(i: int, label: str, box: list[int]) -> dict[str, object]:
        return {"id": f"e{i}", "label": label, "kind": "source", "anchor": {"box": box}}

    return Spec.model_validate(
        {
            "version": 1,
            "type": "figure",
            "title": "Cost of layer types",
            "summary": "s",
            "language": "en",
            "elements": [
                el(1, "3 layer types", [40, 70, 170, 170]),
                el(2, "Sequential ops", [340, 40, 530, 200]),
                el(3, "Self-attention: short paths", [40, 70, 707, 102]),
            ],
            "body": {
                "region": "r1",
                "figure_kind": figure_kind,
                "callouts": [
                    {"element_id": "e1", "role": "other"},
                    {
                        "element_id": "e2",
                        "role": "other",
                        "marks": [
                            {"box": [340, 70, 530, 102], "grade": "good"},
                            {"box": [340, 102, 530, 135], "grade": "bad"},
                            {"box": [340, 135, 530, 170], "grade": "good"},
                        ],
                    },
                    {"element_id": "e3", "role": "row"},
                ],
            },
        }
    )


def test_the_grid_comes_from_the_header_words_and_the_row_labels() -> None:
    grid = build_grid([(*b, t) for b, t in LINES[1:]])
    assert grid is not None
    assert len(grid.columns) == 4 and [r[2] for r in grid.rows][:3] == [
        "Self-attention",
        "Recurrent",
        "Convolutional",
    ]


def test_columns_rows_and_cells_land_on_the_table() -> None:
    out = snap_table_boxes(_spec(), SOURCE, OCR)  # type: ignore[arg-type]
    boxes = {e.id: e.anchor.box for e in out.elements}  # type: ignore[union-attr]
    assert boxes["e1"][0] <= 40 and boxes["e1"][2] < 188  # the row labels' column
    assert boxes["e2"][0] < 396 < 515 < boxes["e2"][2]  # the Sequential ops column
    assert boxes["e2"][1] < 76 and boxes["e2"][3] > 216  # header to the last row
    assert boxes["e3"][1] < 118 and boxes["e3"][3] > 132 and boxes["e3"][3] < 160  # its row
    marks = out.body["callouts"][1]["marks"]
    assert [m["grade"] for m in marks] == ["good", "bad", "good"]
    tops = [m["box"][1] for m in marks]
    assert tops[0] < 118 < tops[1] < 160 < tops[2] < 202  # one per row, the Recurrent one too


def test_a_chart_or_a_table_without_a_grid_is_left_alone() -> None:
    chart = _spec("line_chart")
    assert snap_table_boxes(chart, SOURCE, OCR) == chart  # type: ignore[arg-type]
    table = _spec()
    one_line = [OcrLine(text="Layer type", box=(40, 76, 129, 93))]
    assert snap_table_boxes(table, SOURCE, one_line) == table  # type: ignore[arg-type]


def test_a_header_quote_a_whole_table_box_and_a_cell_box_are_placed_too() -> None:
    spec = _spec()
    data = spec.model_dump(mode="json", exclude_none=True)
    data["elements"][1]["anchor"] = {"quote": "Sequential ops"}  # the column by its header
    data["elements"].append(
        {
            "id": "e4",
            "label": "The whole table",
            "kind": "source",
            "anchor": {"box": [30, 20, 720, 250]},
        }
    )
    data["elements"].append(
        {
            "id": "e5",
            "label": "Path: O(log_k n)",
            "kind": "source",
            "anchor": {"box": [530, 135, 707, 170]},
        }
    )
    data["body"]["callouts"] += [
        {"element_id": "e4", "role": "other"},
        {"element_id": "e5", "role": "other"},
    ]
    out = snap_table_boxes(Spec.model_validate(data), SOURCE, OCR)  # type: ignore[arg-type]
    boxes = {e.id: e.anchor.box for e in out.elements if hasattr(e.anchor, "box")}  # type: ignore[union-attr]
    assert boxes["e2"][0] < 396 < 515 < boxes["e2"][2] and boxes["e2"][3] > 216  # whole column
    assert boxes["e4"][0] <= 40 and boxes["e4"][2] >= 688 and boxes["e4"][3] > 216  # the table
    e5 = boxes["e5"]
    assert e5[0] < 551 < 637 < e5[2] and 202 - 5 < e5[1] < 202 and e5[3] > 216  # its cell


# Table 2 of the same paper (Dec 12): a two-row header ("BLEU" over EN-DE and EN-FR) and
# exponents read as lines of their own. Every box used to land on one column: Model plus BLEU.
TABLE_2 = [
    (
        (60, 44, 1028, 68),
        "Table 2: The Transformer achieves better BLEU scores than previous state-of-the-art"
        " models on the",
    ),
    (
        (60, 72, 972, 96),
        "English-to-German and English-to-French newstest2014 tests at a fraction"
        " of the training cost.",
    ),
    ((752, 110, 974, 133), "Training Cost (FLOPs)"),
    ((572, 112, 636, 128), "BLEU"),
    ((132, 130, 194, 148), "Model"),
    ((515, 152, 586, 170), "EN-DE"),
    ((620, 152, 690, 170), "EN-FR"),
    ((764, 152, 836, 170), "EN-DE"),
    ((896, 152, 966, 170), "EN-FR"),
    ((132, 184, 258, 208), "ByteNet [18]"),
    ((524, 186, 576, 202), "23.75"),
    ((958, 206, 974, 218), "20"),
    ((132, 214, 368, 236), "Deep-Att + PosUnk [39]"),
    ((630, 214, 671, 232), "39.2"),
    ((886, 214, 958, 232), "1.0 10"),
    ((804, 236, 842, 260), "1019"),
    ((958, 236, 974, 246), "20"),
    ((132, 242, 304, 266), "GNMT + RL [38]"),
    ((524, 244, 566, 260), "24.6"),
    ((630, 244, 683, 260), "39.92"),
    ((752, 244, 794, 260), "2.3 •"),
    ((886, 244, 914, 260), "1.4"),
    ((936, 244, 958, 260), "10"),
    ((804, 264, 841, 290), "1018"),
    ((958, 264, 974, 276), "20"),
    ((132, 272, 254, 294), "ConvS2S [9]"),
    ((524, 272, 578, 290), "25.16"),
    ((630, 272, 684, 290), "40.46"),
    ((752, 272, 794, 290), "9.6 •"),
    ((886, 272, 958, 290), "1.5 • 10"),
    ((804, 294, 842, 318), "1019"),
    ((958, 294, 974, 304), "20"),
    ((132, 300, 224, 324), "MoE [32]"),
    ((524, 302, 576, 318), "26.03"),
    ((630, 302, 684, 318), "40.56"),
    ((752, 302, 794, 318), "2.0 •"),
    ((886, 302, 958, 318), "1.2 • 10"),
    ((936, 329, 974, 354), "1020"),
    ((132, 336, 470, 358), "Deep-Att + PosUnk Ensemble [39]"),
    ((630, 336, 672, 354), "40.4"),
    ((885, 336, 926, 354), "8.0 •"),
    ((826, 358, 842, 368), "20"),
    ((958, 358, 972, 368), "21"),
    ((132, 364, 406, 388), "GNMT + RL Ensemble [38]"),
    ((524, 366, 578, 382), "26.30"),
    ((754, 366, 826, 382), "1.8 10"),
    ((886, 366, 958, 382), "1.1 10"),
    ((828, 386, 842, 398), "19"),
    ((958, 386, 972, 398), "21"),
    ((132, 394, 356, 416), "ConvS2S Ensemble [9]"),
    ((524, 394, 578, 412), "26.36"),
    ((630, 394, 684, 412), "41.29"),
    ((752, 394, 826, 412), "7.7 10"),
    ((886, 394, 958, 412), "1.2 • 10"),
    ((132, 429, 384, 451), "Transformer (base model)"),
    ((524, 430, 564, 446), "27.3"),
    ((630, 430, 670, 446), "38.1"),
    ((822, 430, 896, 446), "3.3 • 10"),
    ((880, 450, 918, 476), "1019"),
    ((132, 458, 306, 480), "Transformer (big)"),
    ((524, 458, 566, 476), "28.4"),
    ((828, 458, 870, 476), "2.3 •"),
    ((630, 459, 672, 476), "41.8"),
]


def _table_2_spec() -> Spec:
    def el(i: int, label: str, box: list[int]) -> dict[str, object]:
        return {"id": f"e{i}", "label": label, "kind": "source", "anchor": {"box": box}}

    return Spec.model_validate(
        {
            "version": 1,
            "type": "figure",
            "title": "Transformer tops BLEU",
            "summary": "s",
            "language": "en",
            "elements": [
                el(1, "Models compared", [120, 100, 500, 480]),
                el(2, "BLEU columns (EN-DE, EN-FR)", [500, 100, 750, 480]),
                el(3, "Training Cost (FLOPs) columns", [740, 100, 1000, 480]),
                el(4, "Transformer (big): top BLEU", [120, 440, 1000, 470]),
            ],
            "body": {
                "region": "r1",
                "figure_kind": "table",
                "callouts": [{"element_id": f"e{i}", "role": "other"} for i in range(1, 5)],
            },
        }
    )


def test_a_two_row_header_gives_its_columns_and_groups() -> None:
    grid = build_grid([(*b, t) for b, t in TABLE_2[1:]])
    assert grid is not None
    assert grid.names == ["Model", "EN-DE", "EN-FR", "EN-DE", "EN-FR"]
    assert grid.groups == {"BLEU": (1, 2), "Training Cost (FLOPs)": (3, 4)}
    assert grid.rows[0][2] == "ByteNet [18]" and len(grid.rows) == 10  # no exponents


def test_table_2_callouts_land_on_their_own_columns_and_row() -> None:
    ocr = [OcrLine(text=t, box=b) for b, t in TABLE_2]
    source = types.SimpleNamespace(screen_rect=[0, 0, 1160, 512])
    out = snap_table_boxes(_table_2_spec(), source, ocr)  # type: ignore[arg-type]
    boxes = {e.id: e.anchor.box for e in out.elements}  # type: ignore[union-attr]
    assert boxes["e1"][0] < 132 and boxes["e1"][2] < 515  # the model names only
    assert boxes["e2"][0] < 515 and 690 < boxes["e2"][2] < 752  # both BLEU columns
    assert 690 < boxes["e3"][0] < 752 and boxes["e3"][2] > 966  # both cost columns
    assert boxes["e4"][1] < 458 and 476 < boxes["e4"][3] < 490  # the Transformer (big) row
    assert len({tuple(b) for b in boxes.values()}) == 4


def test_a_label_naming_a_group_and_its_column_gets_that_column_and_marks_fill_its_cells() -> None:
    spec = _table_2_spec()
    elements = [
        e.model_copy(update={"label": "BLEU EN-DE column"}) if e.id == "e2" else e
        for e in spec.elements
    ]
    marks = [{"box": [500, 190 + 28 * i, 600, 210 + 28 * i], "grade": "good"} for i in range(8)]
    callouts = [
        {**c, "marks": marks} if c["element_id"] == "e2" else c for c in spec.body["callouts"]
    ]
    spec = spec.model_copy(
        update={"elements": elements, "body": {**spec.body, "callouts": callouts}}
    )
    ocr = [OcrLine(text=t, box=b) for b, t in TABLE_2]
    source = types.SimpleNamespace(screen_rect=[0, 0, 1160, 512])
    out = snap_table_boxes(spec, source, ocr)  # type: ignore[arg-type]
    e2 = next(e for e in out.elements if e.id == "e2").anchor.box  # type: ignore[union-attr]
    assert e2[0] < 515 and 586 < e2[2] < 620  # EN-DE under BLEU only
    snapped = next(c for c in out.body["callouts"] if c["element_id"] == "e2")["marks"]
    tops = [m["box"][1] for m in snapped]
    # The 8 BLEU EN-DE values: not the Deep-Att rows, which have none.
    assert all(not (210 <= t <= 236 or 330 <= t <= 358) for t in tops) and len(set(tops)) == 8


def test_a_quoted_header_word_found_twice_goes_by_the_callout_label() -> None:
    spec = _table_2_spec()
    elements = [
        e.model_copy(update={"label": "Training Cost EN-DE column", "anchor": {"quote": "EN-DE"}})
        if e.id == "e3"
        else e
        for e in spec.elements
    ]
    spec = Spec.model_validate(spec.model_copy(update={"elements": elements}).model_dump())
    ocr = [OcrLine(text=t, box=b) for b, t in TABLE_2]
    source = types.SimpleNamespace(screen_rect=[0, 0, 1160, 512])
    out = snap_table_boxes(spec, source, ocr)  # type: ignore[arg-type]
    e3 = next(e for e in out.elements if e.id == "e3").anchor.box  # type: ignore[union-attr]
    assert 690 < e3[0] < 764 and 836 < e3[2] < 896  # under Training Cost, not under BLEU


def test_a_row_graded_across_its_columns_gets_its_marks_on_that_row() -> None:
    lines = [
        ((22, 20, 400, 40), "Table 2: Full fine-tuning versus LoRA on the same 7B model."),
        ((185, 74, 312, 92), "Full fine-tuning"),
        ((352, 74, 445, 92), "LoRA (r = 8)"),
        ((18, 118, 150, 136), "Trainable params"),
        ((185, 118, 222, 136), "7.0B"),
        ((352, 118, 392, 136), "4.2M"),
        ((18, 160, 128, 178), "GPU memory"),
        ((185, 160, 244, 178), "112 GB"),
        ((352, 160, 394, 178), "18 GB"),
    ]
    spec = Spec.model_validate(
        {
            "version": 1,
            "type": "figure",
            "title": "LoRA",
            "summary": "s",
            "language": "en",
            "elements": [
                {
                    "id": "e1",
                    "label": "GPU memory: far less",
                    "kind": "source",
                    "anchor": {"quote": "GPU memory"},
                },
            ],
            "body": {
                "region": "r1",
                "figure_kind": "table",
                "callouts": [
                    {
                        "element_id": "e1",
                        "role": "other",
                        "marks": [  # the model's guess: one row too high
                            {"box": [146, 115, 230, 146], "grade": "bad"},
                            {"box": [401, 117, 475, 149], "grade": "good"},
                        ],
                    }
                ],
            },
        }
    )
    ocr = [OcrLine(text=t, box=b) for b, t in lines]
    source = types.SimpleNamespace(screen_rect=[0, 0, 500, 200])
    out = snap_table_boxes(spec, source, ocr)  # type: ignore[arg-type]
    marks = out.body["callouts"][0]["marks"]
    assert all(m["box"][1] < 160 < 178 < m["box"][3] for m in marks)  # the GPU memory row
    assert (
        marks[0]["box"][0] < 185 < marks[0]["box"][2] <= marks[1]["box"][0] < 352
    )  # one per column


# Table 3 of the paper as Windows OCR read it (below the caption): its header words sit at
# uneven heights ("PPL" over "(dev)"), and N, d_model, d_v, eps_ls (italic) were not read at all.
TABLE_3 = [
    ((429, 112, 458, 124), "train"),
    ((484, 112, 512, 124), "PPL"),
    ((533, 112, 574, 124), "BLEU"),
    ((594, 115, 640, 127), "params"),
    ((167, 120, 183, 134), "dff"),
    ((214, 120, 222, 132), "h"),
    ((248, 120, 264, 134), "dk"),
    ((342, 126, 367, 136), "drop"),
    ((601, 127, 634, 142), "x 106"),
    ((481, 130, 514, 144), "(dev)"),
    ((538, 130, 570, 144), "(dev)"),
    ((428, 132, 460, 145), "steps"),
    ((22, 150, 50, 162), "base"),
    ((72, 150, 80, 162), "6"),
    ((109, 150, 133, 162), "512"),
    ((159, 150, 190, 162), "2048"),
    ((214, 150, 221, 162), "8"),
    ((248, 150, 264, 161), "64"),
    ((292, 150, 308, 161), "64"),
    ((339, 150, 358, 162), "0.1"),
    ((387, 150, 405, 162), "0.1"),
    ((428, 150, 462, 161), "100K"),
    ((483, 150, 511, 162), "4.92"),
    ((540, 150, 568, 162), "25.8"),
    ((609, 150, 624, 162), "65"),
    ((216, 170, 220, 182), "1"),
    ((245, 170, 268, 182), "512"),
    ((288, 170, 312, 182), "512"),
    ((484, 170, 511, 182), "5.29"),
    ((540, 170, 568, 182), "24.9"),
    ((214, 188, 222, 199), "4"),
    ((247, 188, 268, 200), "128"),
    ((290, 188, 312, 200), "128"),
    ((484, 188, 512, 200), "5.00"),
    ((540, 188, 568, 200), "25.5"),
    ((212, 205, 226, 216), "16"),
    ((249, 205, 264, 216), "32"),
    ((292, 205, 308, 216), "32"),
    ((483, 205, 510, 217), "4.91"),
    ((540, 205, 568, 216), "25.8"),
    ((210, 222, 226, 234), "32"),
    ((540, 222, 568, 234), "25.4"),
    ((250, 223, 264, 234), "16"),
    ((294, 223, 308, 234), "16"),
    ((484, 223, 510, 234), "5.01"),
    ((250, 243, 264, 254), "16"),
    ((484, 243, 512, 254), "5.16"),
    ((540, 243, 566, 254), "25.1"),
    ((609, 243, 624, 254), "58"),
    ((25, 252, 46, 266), "(B)"),
    ((249, 260, 264, 272), "32"),
    ((484, 260, 510, 272), "5.01"),
    ((540, 260, 568, 272), "25.4"),
    ((609, 260, 625, 271), "60"),
    ((72, 281, 80, 292), "2"),
    ((484, 281, 510, 292), "6.11"),
    ((540, 281, 568, 292), "23.7"),
    ((609, 281, 625, 292), "36"),
    ((72, 298, 80, 309), "4"),
    ((484, 298, 511, 310), "5.19"),
    ((540, 298, 568, 310), "25.3"),
    ((609, 298, 625, 310), "50"),
    ((72, 316, 80, 328), "8"),
    ((483, 316, 511, 328), "4.88"),
    ((540, 316, 568, 328), "25.5"),
    ((610, 316, 625, 328), "80"),
    ((109, 332, 133, 344), "256"),
    ((249, 332, 264, 344), "32"),
    ((292, 332, 308, 344), "32"),
    ((484, 333, 510, 344), "5.75"),
    ((540, 333, 568, 344), "24.5"),
    ((609, 333, 624, 344), "28"),
    ((107, 350, 137, 362), "1024"),
    ((247, 350, 268, 362), "128"),
    ((290, 350, 312, 362), "128"),
    ((483, 350, 512, 362), "4.66"),
    ((540, 350, 568, 362), "26.0"),
    ((607, 350, 628, 362), "168"),
    ((160, 368, 190, 380), "1024"),
    ((484, 368, 511, 380), "5.12"),
    ((540, 368, 568, 380), "25.4"),
    ((609, 368, 624, 380), "53"),
    ((540, 384, 568, 396), "26.2"),
    ((158, 385, 190, 396), "4096"),
    ((483, 385, 510, 396), "4.75"),
    ((609, 385, 625, 396), "90"),
    ((339, 406, 360, 418), "0.0"),
    ((484, 406, 511, 418), "5.77"),
    ((540, 406, 568, 418), "24.6"),
    ((339, 422, 359, 434), "0.2"),
    ((483, 423, 510, 435), "4.95"),
    ((540, 423, 568, 434), "25.5"),
    ((24, 432, 46, 446), "(D)"),
    ((540, 440, 568, 452), "25.3"),
    ((387, 441, 407, 452), "0.0"),
    ((483, 441, 511, 452), "4.67"),
    ((387, 458, 407, 470), "0.2"),
    ((484, 458, 511, 470), "5.47"),
    ((540, 458, 568, 470), "25.7"),
    ((26, 478, 46, 492), "(E)"),
    ((121, 478, 388, 493), "positional embedding instead of sinusoids"),
    ((483, 478, 511, 489), "4.92"),
    ((540, 478, 568, 490), "25.7"),
    ((26, 499, 37, 510), "bi"),
    ((72, 499, 80, 510), "6"),
    ((107, 499, 226, 510), "1024 4096 16"),
    ((339, 499, 358, 510), "0.3"),
    ((426, 499, 462, 510), "300K"),
    ((483, 499, 512, 510), "4.33"),
    ((540, 499, 568, 510), "26.4"),
    ((605, 499, 628, 510), "213"),
]


def test_stacked_header_words_are_one_column_and_unread_headers_still_get_columns() -> None:
    grid = build_grid([(*box, text) for box, text in TABLE_3])
    assert grid is not None
    named = dict(zip(grid.names, grid.columns, strict=True))
    assert "PPL (dev)" in named and "BLEU (dev)" in named and "train steps" in named
    bleu = named["BLEU (dev)"]
    assert bleu[0] <= 533 and bleu[1] >= 574  # the whole BLEU column, not a sliver beside PPL
    assert named["PPL (dev)"][1] <= 533
    # The values under the unread N and d_model headers have columns of their own.
    assert any(
        x0 <= 72 and x1 >= 80 and name == ""
        for name, (x0, x1) in zip(grid.names, grid.columns, strict=True)
    )
    assert any(
        x0 <= 109 and x1 >= 133 and name == ""
        for name, (x0, x1) in zip(grid.names, grid.columns, strict=True)
    )
