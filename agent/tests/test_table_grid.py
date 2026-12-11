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
