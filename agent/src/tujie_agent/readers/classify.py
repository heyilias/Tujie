"""Splits clipboard text into blocks and guesses each block's kind (text, table, code, formula).

Clipboard text has no layout, so this is heuristic. It errs towards `text`, the kind every
visual type accepts.
"""

from __future__ import annotations

import re

from tujie_agent.contracts import RegionKind

_CODE_KEYWORDS = re.compile(
    # for / while / if only as code writes them ("for x in", "if (", "while x:"), not as the
    # prose line "for different layer types" (a table caption, Dec 12) or "if we ..." does.
    r"^\s*(def |class |return\b|for\s*\(|for \w+(, ?\w+)* in |(while|if|elif)\s*\(|"
    r"(while|if|elif) [^\n]*:\s*$|else\b\s*[:{]|import |from \S+ import|#include|"
    r"public |private |static |void |int |float |double |char |function |const |let |var |"
    r"print\(|printf\(|System\.out|console\.log|try\b|catch\b|except\b|switch\b|case )"
)
_CODE_ENDINGS = re.compile(r"[:{};]\s*$|^\s*[})]")
_STRONG_ENDINGS = re.compile(r"[{};]\s*$")
_LATEX = re.compile(r"\\(frac|sum|int|sqrt|cdot|alpha|beta|theta|lambda|sigma|mu|pi|left|right)")
_MATH = re.compile(r"[=^_+\-*/√∑∫≈≤≥±×÷²³]")
_WORD = re.compile(r"[A-Za-z]{4,}|[一-鿿]")


def is_table(lines: list[str]) -> bool:
    if len(lines) < 2:
        return False
    tabbed = [line for line in lines if "\t" in line]
    if len(tabbed) >= 0.6 * len(lines):
        return True
    piped = [line for line in lines if line.strip().startswith("|") and line.count("|") >= 3]
    return len(piped) >= 0.6 * len(lines)


def is_code(lines: list[str]) -> bool:
    if not lines:
        return False
    signals = sum(
        1
        for line in lines
        if _CODE_KEYWORDS.search(line) or _CODE_ENDINGS.search(line) or line.startswith("    ")
    )
    if len(lines) == 1:
        return bool(_CODE_KEYWORDS.search(lines[0]) and _CODE_ENDINGS.search(lines[0]))
    return signals >= 0.5 * len(lines)


def is_formula(text: str) -> bool:
    if _LATEX.search(text):
        return True
    if len(text) > 160 or "=" not in text:
        return False
    words = len(_WORD.findall(text))
    maths = len(_MATH.findall(text))
    return maths >= 2 and words <= 3


def has_code_tokens(lines: list[str]) -> bool:
    """Keywords or C-style line endings: signs of code that maths and prose don't have.
    (Indentation and a closing bracket are not enough: an equation OCR'd into pieces, a chart's
    labels and a post's lines are indented too.)"""
    return any(_CODE_KEYWORDS.search(line) or _STRONG_ENDINGS.search(line) for line in lines)


_TOKEN = re.compile(r"[A-Za-z]+|\d+")
_CALL = re.compile(r"[A-Za-z]+\s*\(")
_LONG_WORD = re.compile(r"[A-Za-z]{4,}")


def looks_like_ocr_equation(text: str) -> bool:
    """An equation OCR has mangled: OCR drops '=', fractions and roots, so what is left is a
    short line or two of mostly one-letter symbols and brackets, with few real words
    ('Attention(Q, K, V) softmax ) V')."""
    lines = [line for line in text.splitlines() if line.strip()]
    if not lines or len(lines) > 4 or len(text) > 160 or has_code_tokens(lines):
        return False
    if is_formula(text.strip()):
        return True
    tokens = _TOKEN.findall(text)
    symbols = sum(1 for t in tokens if len(t) == 1 and t.isalpha())
    words = len(_WORD.findall(text))
    if symbols >= 3 and words <= 3 and any(ch in text for ch in "()[]^_="):
        return True
    if len(lines) > 3:
        return False
    # Named functions of symbols ('MultiHead(Q, K, V) Concat(head1, ..., headh)'), their '='
    # lost; or every line an equation whose letters OCR misread as other scripts.
    calls = len(_CALL.findall(text))
    if calls >= 2 and symbols >= 3 and words <= 12:
        return True
    return all("=" in line for line in lines) and len(_LONG_WORD.findall(text)) <= 2


def classify(text: str) -> RegionKind:
    lines = [line for line in text.splitlines() if line.strip()]
    if is_table(lines):
        return "table"
    if not has_code_tokens(lines) and is_formula(text.strip()):
        return "formula"  # before code: an equation's pieces can be indented like code
    if is_code(lines):
        return "code"
    if is_formula(text.strip()):
        return "formula"
    return "text"


def split_blocks(text: str) -> list[tuple[RegionKind, str]]:
    """Blocks separated by blank lines, classified, with neighbours of the same kind merged
    (text with text, code with code).

    Each block is an exact slice of `text`, so a quote found in a block is found in the whole.
    """
    spans: list[tuple[RegionKind, int, int]] = []
    for match in re.finditer(r"(?:[^\n]*\S[^\n]*(?:\n|$))+", text):
        block = match.group().rstrip("\n")
        start, end = match.start(), match.start() + len(block)
        kind = classify(block)
        if spans and spans[-1][0] == kind and kind in ("text", "code"):
            spans[-1] = (kind, spans[-1][1], end)
        else:
            spans.append((kind, start, end))
    return [(kind, text[start:end]) for kind, start, end in spans]
