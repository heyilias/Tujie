"""Language helpers shared by the router and the voice adapters."""

from __future__ import annotations

from tujie_agent.contracts import Language


def cjk_ratio(text: str) -> float:
    letters = [ch for ch in text if ch.isalpha()]
    if not letters:
        return 0.0
    return sum(1 for ch in letters if "一" <= ch <= "鿿") / len(letters)


def detect_language(text: str, default: Language = "zh") -> Language:
    """'zh' if the text is mostly Chinese characters, 'en' if mostly Latin, else `default`."""
    letters = [ch for ch in text if ch.isalpha()]
    if not letters:
        return default
    return "zh" if cjk_ratio(text) >= 0.3 else "en"
