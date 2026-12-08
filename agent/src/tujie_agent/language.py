"""Language helpers shared by the router and the voice adapters.

The answer follows the question's language, English by default. Graduate students write
Chinese questions full of English terms ("这里的 self-attention 为什么要除以 sqrt(d_k)?"), so a
question is weighed by words, not letters: each Chinese character counts as one, and each
English word counts as one, however long it is.
"""

from __future__ import annotations

import re

from tujie_agent.contracts import Language

_LATIN_WORD = re.compile(r"[A-Za-z]+")
ZH_SHARE = 0.3
"""Chinese characters must make up this share of the weighed units for the text to be Chinese."""


def _is_cjk(ch: str) -> bool:
    return "一" <= ch <= "鿿"


def cjk_ratio(text: str) -> float:
    """The share of letters that are Chinese characters."""
    letters = [ch for ch in text if ch.isalpha()]
    if not letters:
        return 0.0
    return sum(1 for ch in letters if _is_cjk(ch)) / len(letters)


def zh_share(text: str) -> float:
    """Chinese characters / (Chinese characters + English words)."""
    cjk = sum(1 for ch in text if _is_cjk(ch))
    words = len(_LATIN_WORD.findall(text))
    return cjk / (cjk + words) if cjk + words else 0.0


def detect_language(text: str, default: Language = "en") -> Language:
    """'zh' if Chinese carries the text (English terms inside it don't change that), 'en' if
    English does, `default` when there are no letters at all."""
    if not any(ch.isalpha() for ch in text):
        return default
    return "zh" if zh_share(text) >= ZH_SHARE else "en"
