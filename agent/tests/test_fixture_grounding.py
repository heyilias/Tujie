"""Every sample spec must be grounded in its paired source (and valid, where its type is known).

This keeps the fixtures honest: they are the worked examples the prompts show the model.
"""

from __future__ import annotations

import pytest

from tests.conftest import FIXTURES, read_json
from tujie_agent.anchors import anchor_kind, build_anchor_registry
from tujie_agent.contracts import Source, Spec
from tujie_agent.visuals import build_visual_registry

PAIRS: dict[str, str] = read_json(FIXTURES / "pairs.json")["pairs"]
ANCHORS = build_anchor_registry(90)
VISUALS = build_visual_registry()


def test_every_spec_fixture_has_a_source() -> None:
    specs = {path.name for path in (FIXTURES / "specs").glob("*.json")}
    assert specs == set(PAIRS)


@pytest.mark.parametrize(("spec_name", "source_name"), sorted(PAIRS.items()))
def test_fixture_is_grounded(spec_name: str, source_name: str) -> None:
    spec = Spec.model_validate(read_json(FIXTURES / "specs" / spec_name))
    source = Source.model_validate(read_json(FIXTURES / "sources" / source_name))

    if spec.type in VISUALS:
        assert VISUALS.get(spec.type).validate_body(spec, source) == []

    failed = []
    for element in spec.elements:
        if element.kind == "added":
            assert element.anchor is None, f"{element.id} is 'added' but has an anchor"
            continue
        assert element.anchor is not None, f"{element.id} has no anchor"
        result = ANCHORS.get(anchor_kind(element.anchor)).check(element.id, element.anchor, source)
        if not result.ok:
            failed.append(f"{element.id}: {result.reason}")
    assert not failed, f"{spec_name}: {failed}"


def test_body_ids_refer_to_elements() -> None:
    for spec_name in PAIRS:
        spec = read_json(FIXTURES / "specs" / spec_name)
        ids = {element["id"] for element in spec["elements"]}
        referenced = set(_ids_in(spec["body"]))
        assert referenced <= ids, f"{spec_name}: unknown ids {referenced - ids}"


def _ids_in(value: object) -> list[str]:
    """Collects every string that looks like an element id (e1, e2, ...) inside a body."""
    if isinstance(value, str):
        return [value] if value[:1] == "e" and value[1:].isdigit() else []
    if isinstance(value, dict):
        return [i for item in value.values() for i in _ids_in(item)]
    if isinstance(value, list):
        return [i for item in value for i in _ids_in(item)]
    return []
