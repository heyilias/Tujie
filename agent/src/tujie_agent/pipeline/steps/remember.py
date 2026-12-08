from __future__ import annotations

from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.events import EventBus
from tujie_agent.ports.storage import CacheRepo, GlossaryRepo


class RememberStep:
    """Saves the spec's glossary terms under its document, and a good answer in the cache.

    A fallback text card is not cached, so the next try asks the model again."""

    name = "remember"

    def __init__(self, glossary: GlossaryRepo, cache: CacheRepo) -> None:
        self._glossary = glossary
        self._cache = cache

    async def run(self, ctx: RequestContext, bus: EventBus) -> None:
        spec, source = ctx.spec, ctx.source
        if spec is None or source is None or not ctx.published:
            return
        if spec.glossary:
            self._glossary.add(source.document_id, spec.glossary)
        if ctx.cache_key and not ctx.cache_hit and not ctx.fallback_used and not ctx.problems:
            self._cache.put(ctx.cache_key, spec)
