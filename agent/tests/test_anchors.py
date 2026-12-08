from __future__ import annotations

from tujie_agent.anchors import build_anchor_registry
from tujie_agent.contracts import Cell, CellAnchor, LinesAnchor, QuoteAnchor, Region, Source

ANCHORS = build_anchor_registry(fuzzy_threshold=90)


def test_exact_quote(attention_source: Source) -> None:
    result = ANCHORS.get("quote").check(
        "e1", QuoteAnchor(quote="Applying a SOFTMAX function"), attention_source
    )
    assert result.ok and result.char_range is not None


def test_fuzzy_quote_survives_small_ocr_errors(attention_source: Source) -> None:
    result = ANCHORS.get("quote").check(
        "e1", QuoteAnchor(quote="dot prodcut of the query with each key"), attention_source
    )
    assert result.ok


def test_invented_quote_fails(attention_source: Source) -> None:
    result = ANCHORS.get("quote").check(
        "e1", QuoteAnchor(quote="gradient descent updates the weights"), attention_source
    )
    assert not result.ok


def _table_and_code_source() -> Source:
    return Source(
        source_id="t",
        origin="ocr",
        text="",
        screen_rect=[0, 0, 1, 1],
        document_id="d",
        regions=[
            Region(
                id="r1",
                kind="table",
                box=[0, 0, 1, 1],
                cells=[
                    [Cell(text="Model"), Cell(text="Acc")],
                    [Cell(text="BERT"), Cell(text="91.2")],
                ],
            ),
            Region(id="r2", kind="code", box=[0, 0, 1, 1], lines=["def f(x):", "    return x * 2"]),
        ],
    )


def test_cell_anchor() -> None:
    source = _table_and_code_source()
    cell = ANCHORS.get("cell")
    assert cell.check("e1", CellAnchor(region="r1", row=1, col=1, value="91.2"), source).ok
    assert not cell.check("e1", CellAnchor(region="r1", row=1, col=1, value="95.0"), source).ok
    assert not cell.check("e1", CellAnchor(region="r1", row=9, col=0, value="x"), source).ok


def test_lines_anchor() -> None:
    source = _table_and_code_source()
    lines = ANCHORS.get("lines")
    assert lines.check(
        "e1", LinesAnchor(region="r2", from_line=2, to_line=2, quote="return x * 2"), source
    ).ok
    assert not lines.check(
        "e1", LinesAnchor(region="r2", from_line=1, to_line=1, quote="return"), source
    ).ok
    assert not lines.check(
        "e1", LinesAnchor(region="r2", from_line=3, to_line=4, quote="x"), source
    ).ok
