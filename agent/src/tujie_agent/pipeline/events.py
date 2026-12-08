"""Observer pattern: steps publish typed events; the WebSocket, logs and eval subscribe.

Adding a listener (a log file, a metrics counter) needs no change to any step.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable

from tujie_agent.contracts import StreamEvent

Subscriber = Callable[[StreamEvent], Awaitable[None]]


class EventBus:
    def __init__(self) -> None:
        self._subscribers: list[Subscriber] = []

    def subscribe(self, subscriber: Subscriber) -> None:
        self._subscribers.append(subscriber)

    async def publish(self, event: StreamEvent) -> None:
        for subscriber in self._subscribers:
            await subscriber(event)


class EventRecorder:
    """A subscriber that keeps every event; used by tests and the eval runner."""

    def __init__(self) -> None:
        self.events: list[StreamEvent] = []

    async def __call__(self, event: StreamEvent) -> None:
        self.events.append(event)

    @property
    def names(self) -> list[str]:
        return [event.event for event in self.events]
