"""Prompt files (versioned, in tujie_agent/prompts/) and worked examples from the fixtures.

Changing a prompt = a new file `<name>.v2.md` and switching the name in config, so the eval can
compare v1 and v2 side by side.
"""

from __future__ import annotations

import json
from functools import cache
from pathlib import Path

from tujie_agent.pipeline.errors import ConfigError

PROMPT_DIR = Path(__file__).resolve().parents[1] / "prompts"


class PromptLibrary:
    def __init__(self, prompt_dir: Path = PROMPT_DIR, fixtures_dir: Path | None = None) -> None:
        self._dir = prompt_dir
        self._fixtures = fixtures_dir

    def text(self, name: str) -> str:
        return _read(self._dir / name)

    def has(self, name: str) -> bool:
        return (self._dir / name).is_file()

    def examples(self, visual_type: str, limit: int = 2) -> list[tuple[str, str]]:
        """(source JSON, spec JSON) pairs of this type from contracts/fixtures, for few-shot."""
        if self._fixtures is None:
            return []
        return _examples(self._fixtures, visual_type)[:limit]


@cache
def _read(path: Path) -> str:
    if not path.is_file():
        raise ConfigError(f"prompt file is missing: {path}")
    return path.read_text(encoding="utf-8")


@cache
def _examples(fixtures: Path, visual_type: str) -> list[tuple[str, str]]:
    pairs_file = fixtures / "pairs.json"
    if not pairs_file.is_file():
        return []
    pairs: dict[str, str] = json.loads(pairs_file.read_text(encoding="utf-8"))["pairs"]
    found: list[tuple[str, str]] = []
    for spec_name, source_name in sorted(pairs.items()):
        spec = json.loads((fixtures / "specs" / spec_name).read_text(encoding="utf-8"))
        if spec.get("type") != visual_type:
            continue
        source = json.loads((fixtures / "sources" / source_name).read_text(encoding="utf-8"))
        for key in ("source_id", "document_id", "screen_rect"):
            source.pop(key, None)
        found.append((json.dumps(source, ensure_ascii=False), json.dumps(spec, ensure_ascii=False)))
    return found
