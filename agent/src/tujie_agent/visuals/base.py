from __future__ import annotations

from collections.abc import Iterable

from pydantic import BaseModel, ValidationError

from tujie_agent.contracts import Region, RegionKind, Source, Spec


def parse_body(model: type[BaseModel], spec: Spec) -> tuple[BaseModel | None, list[str]]:
    try:
        return model.model_validate(spec.body), []
    except ValidationError as error:
        return None, [f"body: {issue['loc']}: {issue['msg']}" for issue in error.errors()]


def unknown_ids(spec: Spec, ids: Iterable[str]) -> list[str]:
    known = {element.id for element in spec.elements}
    return [f"body refers to unknown element '{i}'" for i in ids if i not in known]


def find_region(
    source: Source | None, region_id: str, kind: RegionKind
) -> tuple[Region | None, list[str]]:
    """The body's region, which must exist in the Source with the right kind."""
    if source is None:
        return None, []
    region = next((r for r in source.regions if r.id == region_id), None)
    if region is None:
        return None, [f"body.region '{region_id}' is not a region of the source"]
    if region.kind != kind:
        return None, [f"body.region '{region_id}' is a {region.kind} region, not {kind}"]
    return region, []
