"""Screen words (OCR words) joined back into text, and where each one lands in it."""

from __future__ import annotations

import re

_CJK = re.compile(r"[㐀-鿿]")


def is_cjk(text: str) -> bool:
    return bool(_CJK.search(text))


def word_spans(words: list[str]) -> list[tuple[int, int]]:
    """Where each screen word sits in `join_words(words)`: [start, end) per word."""
    spans: list[tuple[int, int]] = []
    length, last = 0, ""
    for word in words:
        if last and word and not (is_cjk(last[-1]) or is_cjk(word[0])):
            length += 1
        spans.append((length, length + len(word)))
        length += len(word)
        last = word or last
    return spans


def join_words(words: list[str]) -> str:
    """Screen words back into text: no space between Chinese characters, one between words."""
    out = ""
    for word in words:
        if out and word and not (is_cjk(out[-1]) or is_cjk(word[0])):
            out += " "
        out += word
    return out
