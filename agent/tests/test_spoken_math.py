"""Math is said as a person says it, and garbled equation text is not read aloud."""

from __future__ import annotations

import pytest

from tujie_agent.contracts import ScriptSegment
from tujie_agent.pipeline.spoken_math import (
    is_prose,
    looks_like_equation,
    speakable,
    speakable_words,
)
from tujie_agent.pipeline.steps.narrate import clips_from_script, reads_aloud

# OCR of the eval's Adam and Gaussian equations (eval/dataset/eq-*.png), as the voice got them.
GARBLED = [
    "Ot = Ot-I � ct � nit / + E)",
    "Vt = (32 Vt-I + (1 � (32) gt",
    "f(x) = (1 / (oV(21T)))",
    "mt = β1 mt-1 + (1 - β1) gt",
]
SENTENCES = [
    "Q, K and V are the query, key and value matrices;",
    "P(A) is the prior,",
    "the scores are scaled by the square root of the key dimension.",
    "p_c gives the probability the model assigns to each class.",
    "注意力用 QK^T 计算",
]


@pytest.mark.parametrize("text", GARBLED)
def test_equations_are_spotted(text: str) -> None:
    assert looks_like_equation(text)


@pytest.mark.parametrize("text", SENTENCES)
def test_sentences_are_not_equations(text: str) -> None:
    assert not looks_like_equation(text)


@pytest.mark.parametrize(
    ("text", "said"),
    [
        ("p_c gives the probability", "p sub c gives the probability"),
        ("P(A | B) is the posterior", "P of A given B is the posterior"),
        ("f(x) tells us the likelihood", "f of x tells us the likelihood"),
        (
            "We divide QK^T by \\sqrt{d_k} so scores stay small.",
            "We divide QK transpose by the square root of d sub k so scores stay small.",
        ),
        ("σ controls the spread and μ the center.", "sigma controls the spread and mu the center."),
        (
            "x^2 grows; x_{t-1} is the last step",
            "x squared grows; x sub t minus 1 is the last step",
        ),
        ("\\frac{1}{\\sqrt{2\\pi}\\sigma}", "1 over the square root of 2 pi sigma"),
        ("the loss L = -\\log p_c", "the loss L equals minus log p sub c"),
        ("\\hat{m}_t is corrected", "m hat sub t is corrected"),
    ],
)
def test_notation_is_said_in_english(text: str, said: str) -> None:
    assert speakable(text, "en") == said


@pytest.mark.parametrize(
    "text", ["Softmax turns all match scores into weights", "and/or", "the one-hot target", ""]
)
def test_prose_is_left_alone(text: str) -> None:
    assert speakable(text, "en") == text


def test_notation_is_said_in_chinese() -> None:
    assert speakable("P(A|B) 是后验概率", "zh") == "在B条件下A的概率 是后验概率"
    assert speakable("用 √d_k 缩放 QK^T", "zh") == "用 根号d k 缩放 QK转置"
    assert speakable("σ 决定宽度", "zh") == "西格玛 决定宽度"


def test_read_words_keep_their_places() -> None:
    # OCR reads the bar of P(A | B) as "I": it is still "given", one word per screen word.
    words = ["P(A", "I", "B)", "the", "posterior"]
    assert speakable_words(words, "en") == ["P of A", "given", "B", "the", "posterior"]


def test_a_garbled_equation_is_not_read_but_still_explained() -> None:
    item = ScriptSegment(
        element_id="e1", read=GARBLED[0], say="Each step moves θ against the gradient.", note=""
    )
    assert not reads_aloud(item, "en")
    clips = clips_from_script([item], "en")
    assert [(c.part, c.text) for c in clips] == [
        ("say", "Each step moves theta against the gradient.")
    ]


@pytest.mark.parametrize(
    "text",
    [
        "尸E （灬， 2i ） = 5而5 / 100002i / d一）",  # PE(pos, 2i) = sin(...) read as Chinese
        "Attention(QWiQ , ICWiK, vvvY)",
        "Concat(headl, ..., headh)VVO",
        "MultiHead(Q, K, V)",
    ],
)
def test_ocr_of_an_equation_is_not_prose(text: str) -> None:
    assert not is_prose(text)


@pytest.mark.parametrize(
    "text",
    [
        "Q, K and V are the query, key and value matrices;",
        "where pos is the position and i is the dimension",
        "其中 d = 512 是维度",
    ],
)
def test_where_lines_are_prose(text: str) -> None:
    assert is_prose(text)
