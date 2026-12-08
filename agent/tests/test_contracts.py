"""Contract tests: fixtures validate against the JSON schemas, and the generated models agree."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator
from referencing import Registry, Resource

from tests.conftest import CONTRACTS, FIXTURES, read_json
from tujie_agent.contracts import Source, Spec


def _registry() -> Registry:  # type: ignore[type-arg]
    resources = [
        (path.relative_to(CONTRACTS).as_posix(), Resource.from_contents(read_json(path)))
        for path in CONTRACTS.rglob("*.json")
        if "fixtures" not in path.parts
    ]
    return Registry().with_resources(resources)


REGISTRY = _registry()


def validator(schema_path: str) -> Draft202012Validator:
    return Draft202012Validator({"$ref": schema_path}, registry=REGISTRY)


@pytest.mark.parametrize("path", sorted((FIXTURES / "specs").glob("*.json")), ids=lambda p: p.name)
def test_spec_fixture_matches_schema_and_model(path: Path) -> None:
    data = read_json(path)
    validator("spec.json").validate(data)
    validator(f"visuals/{data['type']}.json").validate(data["body"])
    Spec.model_validate(data)


@pytest.mark.parametrize(
    "path", sorted((FIXTURES / "sources").glob("*.json")), ids=lambda p: p.name
)
def test_source_fixture(path: Path) -> None:
    data = read_json(path)
    validator("source.json").validate(data)
    Source.model_validate(data)


def test_recorded_events() -> None:
    lines = (FIXTURES / "events" / "explain_flow.jsonl").read_text(encoding="utf-8").splitlines()
    for line in filter(None, lines):
        validator("events.json").validate(json.loads(line))
