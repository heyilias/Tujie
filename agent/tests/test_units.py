"""Unit tests: readers, geometry, partial JSON, formula safety, SQLite memory, gateway streams."""

from __future__ import annotations

import warnings

import pytest

from tujie_agent.adapters.models import FakeModelClient
from tujie_agent.adapters.storage import SqliteCache, SqliteDatabase, SqliteGlossary
from tujie_agent.adapters.voice import pcm_to_wav
from tujie_agent.contracts import GlossaryEntry, Spec
from tujie_agent.gateway import CostingClient, FallbackChain, ModelGateway, TimeoutClient
from tujie_agent.language import detect_language
from tujie_agent.pipeline.errors import ModelTimeoutError, ModelUnavailableError
from tujie_agent.pipeline.fallback_card import build_text_card
from tujie_agent.pipeline.spec_json import complete_elements, parse_partial, parse_spec
from tujie_agent.ports.models import Message
from tujie_agent.ports.ocr import OcrLine, RawRegion
from tujie_agent.readers import build_reader_registry, split_blocks
from tujie_agent.readers.code import detect_language as code_language
from tujie_agent.readers.geometry import code_lines, join_paragraph, looks_like_table, table_cells
from tujie_agent.visuals.formula import expression_problems

BOX = (0, 0, 100, 100)
READERS = build_reader_registry(1500)


# --- clipboard classification and readers ------------------------------------------------------


def test_clipboard_text_is_split_into_kinds() -> None:
    text = (
        "Attention weights are computed.\n\nModel\tAcc\nBERT\t91\n\n"
        "def f(x):\n    return x\n\nE = 1/2 m v^2"
    )
    kinds = [kind for kind, _ in split_blocks(text)]
    assert kinds == ["text", "table", "code", "formula"]
    assert all(block in text for _, block in split_blocks(text))


async def test_table_reader_reads_tsv_and_pipes() -> None:
    region = await READERS.get("table").read(RawRegion("table", BOX, text="a\tb\n1\t2"), "r1")
    assert region.kind == "table" and region.cells is not None
    assert [[c.text for c in row] for row in region.cells] == [["a", "b"], ["1", "2"]]
    piped = "| a | b |\n|---|---|\n| 1 | 2 |"
    region = await READERS.get("table").read(RawRegion("table", BOX, text=piped), "r1")
    assert region.cells is not None and len(region.cells) == 2


async def test_a_table_without_structure_is_read_as_text() -> None:
    region = await READERS.get("table").read(RawRegion("table", BOX, text="just words"), "r1")
    assert region.kind == "text" and region.text == "just words"


async def test_code_reader_keeps_lines_and_detects_the_language() -> None:
    raw = RawRegion("code", BOX, text="def softmax(x):\n\te = np.exp(x)\n    return e / e.sum()\n")
    region = await READERS.get("code").read(raw, "r1")
    assert region.lines == ["def softmax(x):", "    e = np.exp(x)", "    return e / e.sum()"]
    assert region.language == "python"
    assert code_language("public class A { void f() { System.out.println(1); } }") == "java"
    assert code_language('#include <stdio.h>\nint main() { printf("hi"); }') == "c"


def test_ocr_lines_become_paragraphs_tables_and_indented_code() -> None:
    para = [OcrLine("Attention is com-", (0, 0, 170, 20)), OcrLine("puted by", (0, 25, 80, 45))]
    assert join_paragraph(para) == "Attention is computed by"
    assert (
        join_paragraph([OcrLine("注意力", (0, 0, 60, 20)), OcrLine("机制", (0, 25, 40, 45))])
        == "注意力机制"
    )

    cells = table_cells(
        [
            OcrLine("Model", (0, 0, 50, 20)),
            OcrLine("Acc", (100, 0, 130, 20)),
            OcrLine("BERT", (0, 30, 40, 50)),
            OcrLine("91.2", (100, 30, 140, 50)),
        ]
    )
    assert cells is not None and [[t for t, _ in row] for row in cells] == [
        ["Model", "Acc"],
        ["BERT", "91.2"],
    ]
    assert table_cells([OcrLine("one line only", (0, 0, 100, 20))]) is None

    code = code_lines(
        [
            OcrLine("def f(x):", (10, 0, 100, 20)),
            OcrLine("return x", (50, 25, 130, 45)),
        ]
    )
    assert code == ["def f(x):", "    return x"]


# --- partial and final JSON --------------------------------------------------------------------


def test_partial_json_grows_with_complete_elements_only() -> None:
    full = (
        '{"title": "T", "elements": [{"id": "e1", "label": "a", "kind": "added"}, '
        '{"id": "e2", "label": "b", "kind": "added"}], "body": {"points": ["e1", "e2"]}}'
    )
    counts = [complete_elements(parse_partial(full[:n]) or {}) for n in range(len(full) + 1)]
    assert counts == sorted(counts) and counts[-1] == 2
    assert parse_partial("```json\n" + full[:40]) is not None
    assert parse_partial("no json yet") is None


def test_parse_spec_forces_type_and_language_and_reports_problems() -> None:
    reply = (
        'Here you go:\n```json\n{"version": 3, "type": "flow", "language": "en", "title": "T", '
        '"summary": "S", "elements": [{"id": "e1", "label": "a", "kind": "added"}], '
        '"body": {"points": ["e1"]}}\n```'
    )
    spec, problems = parse_spec(reply, "text_card", "zh")
    assert problems == [] and spec is not None
    assert (spec.version, spec.type, spec.language) == (1, "text_card", "zh")
    spec, problems = parse_spec('{"title": "T"}', "flow", "en")
    assert spec is None and any("elements" in p for p in problems)
    assert parse_spec("nothing", "flow", "en")[1][0].startswith("invalid JSON")


# --- formula safety ----------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("expression", "ok"),
    [
        ("0.5 * m * v^2", True),
        ("sqrt(x^2 + y^2) / exp(-t)", True),
        ("2 * pi * r", True),
        ("__import__('os').system('x')", False),
        ("m.__class__", False),
        ("open(f)", False),
        ("q * m", False),
        ("[1, 2]", False),
        ("x if y else z", False),
    ],
)
def test_formula_expressions_are_allow_listed(expression: str, ok: bool) -> None:
    assert (expression_problems(expression, {"m", "v", "x", "y", "t", "r"}) == []) is ok


# --- fallback card, language ---------------------------------------------------------------------


def test_text_card_fallback_quotes_the_source(attention_source: object) -> None:
    from tujie_agent.contracts import Source

    assert isinstance(attention_source, Source)
    card = build_text_card(attention_source, "en")
    assert card is not None and card.type == "text_card"
    for element in card.elements:
        assert element.anchor is not None
        assert element.anchor.quote in attention_source.text  # type: ignore[union-attr]


def test_language_detection() -> None:
    assert detect_language("为什么用 softmax?") == "zh"
    assert detect_language("Why use softmax?") == "en"
    assert detect_language("123", "en") == "en"


# --- SQLite memory -----------------------------------------------------------------------------


def test_sqlite_glossary_and_cache_survive_a_reopen(tmp_path: object, attention_spec: Spec) -> None:
    from pathlib import Path

    assert isinstance(tmp_path, Path)
    path = tmp_path / "memory.sqlite"
    db = SqliteDatabase(path)
    SqliteGlossary(db).add("doc", [GlossaryEntry(en="Attention", zh="注意力")])
    SqliteGlossary(db).add("doc", [GlossaryEntry(en="attention", zh="注意力机制")])
    SqliteCache(db).put("k", attention_spec)
    db.conn.close()

    again = SqliteDatabase(path)
    assert SqliteGlossary(again).list("doc") == [GlossaryEntry(en="attention", zh="注意力机制")]
    assert SqliteCache(again).get("k") == attention_spec
    assert SqliteCache(again).get("missing") is None
    SqliteGlossary(again).clear("doc")
    assert SqliteGlossary(again).list("doc") == []


def test_wav_header_matches_the_pcm() -> None:
    wav = pcm_to_wav(b"\0\0" * 100, 16000)
    assert wav[:4] == b"RIFF" and wav[8:12] == b"WAVE" and len(wav) == 44 + 200


# --- gateway streams ---------------------------------------------------------------------------


async def test_stream_falls_back_before_the_first_chunk_and_prices_the_usage() -> None:
    down = FakeModelClient("down", [ModelUnavailableError("down")])
    up = FakeModelClient("up", ["hello world"], tokens=(1_000_000, 1_000_000))
    prices = {"up": (1.0, 2.0)}
    chain = FallbackChain(
        [CostingClient(TimeoutClient(down), prices), CostingClient(TimeoutClient(up), prices)]
    )
    gateway = ModelGateway({"filler": chain}, {"filler": 5})
    chunks: list[str] = []

    async def collect(chunk: str) -> None:
        chunks.append(chunk)

    result = await gateway.stream("filler", [Message("user", "hi")], on_text=collect)
    assert "".join(chunks) == result.text == "hello world"
    assert result.model == "up" and result.cost_cny == pytest.approx(3.0)
    assert result.attempts == ["down: model_unavailable", "up: ok"]


async def test_a_stream_that_runs_too_long_times_out() -> None:
    class Slow(FakeModelClient):
        async def stream(self, messages, *, timeout_s):  # type: ignore[no-untyped-def,override]
            import asyncio

            yield "a"
            await asyncio.sleep(1)
            yield "b"

    gateway = ModelGateway(
        {"filler": FallbackChain([TimeoutClient(Slow("slow", []))])}, {"filler": 0.1}
    )

    async def ignore(chunk: str) -> None:
        return None

    with pytest.raises(ModelTimeoutError):
        await gateway.stream("filler", [Message("user", "hi")], on_text=ignore)


def test_a_borderless_grid_of_short_cells_is_a_table_but_a_paragraph_is_not() -> None:
    grid = [
        OcrLine("Model", (0, 0, 50, 20)),
        OcrLine("Acc", (100, 0, 130, 20)),
        OcrLine("BERT", (0, 30, 40, 50)),
        OcrLine("91.2", (100, 30, 140, 50)),
    ]
    assert looks_like_table(grid)
    paragraph = [
        OcrLine("Attention weights are computed by taking", (0, 0, 400, 20)),
        OcrLine("the dot product of the query with each key.", (0, 30, 410, 50)),
    ]
    assert not looks_like_table(paragraph)


# --- OCR line boxes for grounded anchors -----------------------------------------------------

ATTENTION_LINES = [
    OcrLine("Attention weights are computed by taking the dot product", (100, 200, 660, 220)),
    OcrLine("of the query with each key, scaling the result by the square", (100, 230, 700, 250)),
    OcrLine("root of the key dimension, and applying a softmax function.", (100, 260, 690, 280)),
    OcrLine(
        "The weights are then used to compute a weighted sum of the values.", (100, 290, 760, 310)
    ),
]


def _attention_grounding(lines: list[OcrLine]) -> dict[str, list[list[int]]]:
    from tests.conftest import FIXTURES, read_json
    from tujie_agent.anchors import build_anchor_registry
    from tujie_agent.contracts import Source
    from tujie_agent.pipeline.line_boxes import add_line_boxes

    spec = Spec.model_validate(read_json(FIXTURES / "specs" / "flow_attention.json"))
    source = Source.model_validate(read_json(FIXTURES / "sources" / "attention_paragraph.json"))
    anchors = build_anchor_registry(fuzzy_threshold=90)
    grounding = [
        anchors.get("quote").check(e.id, e.anchor, source) for e in spec.elements if e.anchor
    ]
    boxed = add_line_boxes(grounding, spec, source.text, lines)
    for g in boxed:  # serialises without pydantic's "Expected Box" warning
        with warnings.catch_warnings():
            warnings.simplefilter("error")
            g.model_dump_json()
    return {g.element_id: [b.root for b in g.boxes or []] for g in boxed}


def test_a_quote_gets_the_boxes_of_the_ocr_lines_it_covers() -> None:
    boxes = _attention_grounding(ATTENTION_LINES)
    # "dot product of the query with each key" runs from the end of line 1 into line 2.
    first, second = boxes["e1"]
    assert first[1] == 200 and first[0] > 100 and first[2] == 660
    assert second[1] == 230 and second[0] == 100 and second[2] < 700
    # "weighted sum of the values" ends the last line, just before its full stop.
    (last,) = boxes["e4"]
    assert last[1] == 290 and last[0] > 400 and 740 <= last[2] < 760


def test_clipboard_text_without_ocr_lines_keeps_empty_boxes() -> None:
    assert all(not b for b in _attention_grounding([]).values())


def _with_words(line: OcrLine) -> OcrLine:
    """The line with a box for each word: 10 px per character, from the line's left edge."""
    from tujie_agent.ports.ocr import OcrWord

    x1, y1, _, y2 = line.box
    words, at = [], 0
    for word in line.text.split(" "):
        words.append(OcrWord(word, (x1 + 10 * at, y1, x1 + 10 * (at + len(word)), y2)))
        at += len(word) + 1
    return OcrLine(line.text, (x1, y1, x1 + 10 * len(line.text), y2), tuple(words))


def test_a_quote_gets_its_words_and_tight_boxes_when_ocr_gives_word_boxes() -> None:
    from tests.conftest import FIXTURES, read_json
    from tujie_agent.anchors import build_anchor_registry
    from tujie_agent.contracts import Source
    from tujie_agent.pipeline.line_boxes import add_line_boxes

    spec = Spec.model_validate(read_json(FIXTURES / "specs" / "flow_attention.json"))
    source = Source.model_validate(read_json(FIXTURES / "sources" / "attention_paragraph.json"))
    anchors = build_anchor_registry(fuzzy_threshold=90)
    grounding = [
        anchors.get("quote").check(e.id, e.anchor, source) for e in spec.elements if e.anchor
    ]
    lines = [_with_words(line) for line in ATTENTION_LINES]
    by_id = {g.element_id: g for g in add_line_boxes(grounding, spec, source.text, lines)}

    e1 = by_id["e1"]  # "dot product of the query with each key"
    assert [w.text for w in e1.words or []] == [
        "dot", "product", "of", "the", "query", "with", "each", "key,",
    ]  # fmt: skip
    first_line, second_line = (box.root for box in e1.boxes or [])
    dot, key = (e1.words or [])[0], (e1.words or [])[-1]
    assert first_line == [dot.box[0], 200, lines[0].box[2], 220]  # starts exactly at "dot"
    assert second_line == [100, 230, key.box[2], 250]  # ends exactly after "key,"
    for word in e1.words or []:
        assert word.box[2] - word.box[0] == 10 * len(word.text)


def test_the_fallback_card_leaves_out_a_formulas_unreadable_ocr() -> None:
    from tujie_agent.contracts import Source

    garbled = "FFN(:r) max((), :rVV1 -F bl)VV2 -i- b2"
    where = "Here W1 and W2 are the weights of the two layers."
    both = Source.model_validate(
        {
            "source_id": "s1",
            "origin": "ocr",
            "screen_rect": [0, 0, 10, 20],
            "document_id": "d",
            "text": f"{garbled}\n{where}",
            "regions": [
                {"id": "r1", "kind": "formula", "box": [0, 0, 10, 10], "text": garbled},
                {"id": "r2", "kind": "text", "box": [0, 10, 10, 20], "text": where},
            ],
        }
    )
    card = build_text_card(both, "en")
    assert card is not None and [e.label for e in card.elements] == [where]
    only = Source.model_validate(
        {
            "source_id": "s2",
            "origin": "ocr",
            "screen_rect": [0, 0, 10, 20],
            "document_id": "d",
            "text": garbled,
            "regions": [{"id": "r1", "kind": "formula", "box": [0, 0, 10, 10], "text": garbled}],
        }
    )
    assert build_text_card(only, "en") is None


def test_a_formula_that_drops_its_softmax_is_sent_back() -> None:
    from tujie_agent.visuals.formula import dropped_operations

    latex = r"\mathrm{Attention}(Q,K,V)=\mathrm{softmax}\left(\frac{QK^T}{\sqrt{d_k}}\right)V"
    problems = dropped_operations(latex, "(Q*K/sqrt(d_k))*V")
    assert len(problems) == 1 and "softmax" in problems[0]
    assert dropped_operations(latex, "exp(s/sqrt(d)) / (exp(s/sqrt(d)) + n - 1)") == []
    assert dropped_operations(r"D_{KL} = \sum p \log \frac{p}{q}", "p * (p / q)") != []
    assert dropped_operations(r"E = \frac{1}{2} m v^2", "0.5 * m * v^2") == []
