from __future__ import annotations

import re
import unicodedata

_SPACES = re.compile(r"\s+")
_PUNCT = str.maketrans({"“": '"', "”": '"', "‘": "'", "’": "'", "–": "-", "—": "-"})


def normalize(text: str) -> str:
    """Lower case, full-width → half-width (NFKC), unified quotes and dashes, collapsed spaces."""
    text = unicodedata.normalize("NFKC", text).translate(_PUNCT).lower()
    return _SPACES.sub(" ", text).strip()
