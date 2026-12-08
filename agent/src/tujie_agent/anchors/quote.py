from __future__ import annotations

from rapidfuzz import fuzz

from tujie_agent.anchors.normalize import normalize
from tujie_agent.contracts import Anchor, GroundingResult, QuoteAnchor, Source


class QuoteChecker:
    """A quote must appear in the Source text: exactly, or as a close fuzzy match.

    `char_range` refers to the normalised Source text.
    """

    kind = "quote"

    def __init__(self, threshold: int = 90) -> None:
        self._threshold = threshold

    def check(self, element_id: str, anchor: Anchor, source: Source) -> GroundingResult:
        assert isinstance(anchor, QuoteAnchor)
        quote = normalize(anchor.quote)
        text = normalize(source.text)

        start = text.find(quote)
        if start >= 0:
            return GroundingResult(
                element_id=element_id, ok=True, char_range=[start, start + len(quote)]
            )

        match = fuzz.partial_ratio_alignment(quote, text)
        if match is not None and match.score >= self._threshold:
            return GroundingResult(
                element_id=element_id, ok=True, char_range=[match.dest_start, match.dest_end]
            )
        score = 0 if match is None else round(match.score)
        return GroundingResult(
            element_id=element_id, ok=False, reason=f"quote not found (best {score})"
        )
