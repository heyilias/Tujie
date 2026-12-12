from __future__ import annotations

import hashlib
import json

from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.events import EventBus
from tujie_agent.ports.storage import CacheRepo

CACHE_VERSION = "11"  # bump when prompts or the spec format change, so old answers are not reused


def cache_key(ctx: RequestContext) -> str | None:
    """sha256(source + type + language + level + question + follow-up), or None before routing."""
    if ctx.source is None or ctx.route is None:
        return None
    followup = ctx.followup
    parts = {
        "v": CACHE_VERSION,
        "source": ctx.source.source_id,
        "type": ctx.route.visual_type,
        "language": ctx.route.language,
        "level": ctx.route.level,
        "question": (followup.question if followup else ctx.request.question) or "",
        "followup": followup.kind if followup else "",
        "previous": ctx.previous_spec.model_dump_json() if ctx.previous_spec else "",
    }
    return hashlib.sha256(json.dumps(parts, sort_keys=True).encode()).hexdigest()


class CacheLookupStep:
    """A repeated selection costs nothing: a hit fills ctx.spec, and `fill` then has nothing to do.
    `remember` stores new results."""

    name = "cache"

    def __init__(self, cache: CacheRepo) -> None:
        self._cache = cache

    async def run(self, ctx: RequestContext, bus: EventBus) -> None:
        ctx.cache_key = cache_key(ctx)
        if ctx.cache_key is None or ctx.spec is not None:
            return
        if getattr(ctx.request, "fresh", False):
            ctx.notes.append("redraw asked: cache skipped")
            return
        cached = self._cache.get(ctx.cache_key)
        if cached is not None:
            ctx.spec = cached
            ctx.cache_hit = True
            ctx.notes.append("cache hit")
