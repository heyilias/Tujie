"""The narration script while it is being written: `script` fills it, `narrate` speaks from it.

Each element's `read` (its words on screen) is known the moment the spec is published; its
`say` and `note` arrive one by one as the narrator model streams. `narrate` starts speaking the
source words at once and waits, element by element, only for the explanations.
"""

from __future__ import annotations

import asyncio

from tujie_agent.contracts import ScriptSegment


class ScriptFeed:
    def __init__(self, segments: list[ScriptSegment]) -> None:
        self.segments = list(segments)
        """In narration order; an element's say and note are empty until written."""
        self._index = {s.element_id: i for i, s in enumerate(self.segments)}
        loop = asyncio.get_running_loop()
        self._written: dict[str, asyncio.Future[ScriptSegment]] = {
            s.element_id: loop.create_future() for s in self.segments
        }

    @property
    def order(self) -> list[str]:
        return [s.element_id for s in self.segments]

    def is_written(self, element_id: str) -> bool:
        return self._written[element_id].done()

    def write(self, segment: ScriptSegment) -> None:
        """Sets an element's finished segment; the first write of an element wins."""
        future = self._written.get(segment.element_id)
        if future is None or future.done():
            return
        self.segments[self._index[segment.element_id]] = segment
        future.set_result(segment)

    async def written(self, element_id: str) -> ScriptSegment:
        """The element's finished segment, once it is written."""
        return await asyncio.shield(self._written[element_id])

    @property
    def complete(self) -> bool:
        return all(future.done() for future in self._written.values())
