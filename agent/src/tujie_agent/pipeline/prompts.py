"""Prompt files (versioned, in tujie_agent/prompts/) and worked examples from the fixtures.

Changing a prompt = a new file `<name>.v2.md` and switching the version in config (`prompts:`),
so the eval can compare v1 and v2 side by side. Steps ask for a prompt by its file name
(`router.v1.md`) or by its bare name (`router`); either way the configured version is served:
`prompts.version`, unless `prompts.pinned` names another version for that prompt.
"""

from __future__ import annotations

import json
import re
from collections.abc import Mapping
from functools import cache
from pathlib import Path
from typing import Any

from tujie_agent.pipeline.errors import ConfigError

PROMPT_DIR = Path(__file__).resolve().parents[1] / "prompts"
_VERSIONED = re.compile(r"^(?P<name>.+)\.(?P<version>v\d+)\.md$")


def prompt_name(file_name: str) -> str:
    """`visuals/flow.v1.md` → `visuals/flow`; a bare name is returned as it is."""
    match = _VERSIONED.match(file_name)
    return match.group("name") if match else file_name.removesuffix(".md")


class PromptLibrary:
    def __init__(
        self,
        prompt_dir: Path = PROMPT_DIR,
        fixtures_dir: Path | None = None,
        *,
        version: str | None = None,
        pinned: Mapping[str, str] | None = None,
    ) -> None:
        """`version` None serves each file exactly as named (no version switching)."""
        self._dir = prompt_dir
        self._fixtures = fixtures_dir
        self._version = version
        self._pinned = dict(pinned or {})

    def file_for(self, name: str) -> str:
        """The file that serves this prompt under the configured versions."""
        match = _VERSIONED.match(name)
        base = prompt_name(name)
        version = self._pinned.get(base) or self._version
        if version is None:
            return name if match else f"{base}.v1.md"
        return f"{base}.{version}.md"

    def text(self, name: str) -> str:
        return _read(self._dir / self.file_for(name))

    def has(self, name: str) -> bool:
        return (self._dir / self.file_for(name)).is_file()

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
        found.append((json.dumps(source, ensure_ascii=False), compact_json(spec)))
    return found


def _without_nulls(value: Any) -> Any:
    if isinstance(value, dict):
        return {k: _without_nulls(v) for k, v in value.items() if v is not None}
    if isinstance(value, list):
        return [_without_nulls(v) for v in value]
    return value


def compact_json(value: Any) -> str:
    """JSON the way the filler is asked to write it: one line, no spaces, no null fields. A
    worked example in that form shows the shape at the fewest tokens."""
    return json.dumps(_without_nulls(value), ensure_ascii=False, separators=(",", ":"))
