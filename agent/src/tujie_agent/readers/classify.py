"""Splits clipboard text into blocks and guesses each block's kind (text, table, code, formula).

Clipboard text has no layout, so this is heuristic. It errs towards `text`, the kind every
visual type accepts.
"""

from __future__ import annotations

import re

from tujie_agent.contracts import RegionKind

_CODE_KEYWORDS = re.compile(
    r"^\s*(def |class |return\b|for |while |if |elif |else\b|import |from \S+ import|#include|"
    r"public |private |static |void |int |float |double |char |function |const |let |var |"
    r"print\(|printf\(|System\.out|console\.log|try\b|catch\b|except\b|switch\b|case )"
)
_CODE_ENDINGS = re.compile(r"[:{};]\s*$|^\s*[})]")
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


def classify(text: str) -> RegionKind:
    lines = [line for line in text.splitlines() if line.strip()]
    if is_table(lines):
        return "table"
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
