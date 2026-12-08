from __future__ import annotations

import importlib
import re

from tujie_agent.contracts import Region, RegionKind
from tujie_agent.pipeline.errors import OcrEmptyError
from tujie_agent.ports.ocr import RawRegion
from tujie_agent.readers.geometry import code_lines

MAX_LINES = 40

_HINTS: list[tuple[str, re.Pattern[str]]] = [
    ("cpp", re.compile(r"#include\s*<(iostream|vector|string|map|algorithm)>|std::|cout\s*<<")),
    ("c", re.compile(r"#include|printf\(|malloc\(|int\s+main\s*\(")),
    ("java", re.compile(r"public\s+(static\s+)?(class|void)|System\.out|private\s+\w+\s+\w+;")),
    ("javascript", re.compile(r"\bfunction\b|=>|console\.log|\bconst\s+\w+\s*=|\blet\s+\w+")),
    ("python", re.compile(r"^\s*(def|class|import|from)\s|:\s*$|\bself\b|\belif\b|print\(", re.M)),
]


def detect_language(code: str) -> str | None:
    """Python, Java, C/C++ and JavaScript by their tell-tale tokens; else Pygments' guess."""
    for name, pattern in _HINTS:
        if pattern.search(code):
            return name
    try:
        lexers = importlib.import_module("pygments.lexers")
        util = importlib.import_module("pygments.util")
    except ImportError:
        return None
    try:
        lexer = lexers.guess_lexer(code)
    except util.ClassNotFound:
        return None
    name = str(lexer.name).lower()
    return None if name in ("text only", "text") else name


class CodeReader:
    """Reads code lines locally: clipboard lines as they are, or OCR lines with indentation rebuilt
    from x-positions. Lines always come from here, never from a model; the code is never run."""

    kind: RegionKind = "code"

    async def read(self, raw: RawRegion, region_id: str) -> Region:
        if raw.text is not None:
            lines = [line.rstrip().expandtabs(4) for line in raw.text.splitlines()]
        else:
            lines = code_lines(raw.lines)
        while lines and not lines[-1].strip():
            lines.pop()
        while lines and not lines[0].strip():
            lines.pop(0)
        if not lines:
            raise OcrEmptyError("no code lines in the selection")
        lines = lines[:MAX_LINES]
        text = "\n".join(lines)
        return Region(
            id=region_id,
            kind="code",
            box=list(raw.box),
            lines=lines,
            text=text,
            language=detect_language(text),
        )
