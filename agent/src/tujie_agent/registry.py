"""A small typed registry: one per kind of plug-in (visual types, readers, anchor checkers, steps).

Adding a plug-in = one new module + one `register` call. Nothing else changes.
"""

from __future__ import annotations

from collections.abc import Iterator
from typing import Generic, TypeVar

K = TypeVar("K")
V = TypeVar("V")


class UnknownPluginError(KeyError):
    """Raised when something asks a registry for a key that was never registered."""


class Registry(Generic[K, V]):
    def __init__(self, name: str) -> None:
        self._name = name
        self._items: dict[K, V] = {}

    def register(self, key: K, item: V) -> V:
        if key in self._items:
            raise ValueError(f"{self._name}: '{key}' is already registered")
        self._items[key] = item
        return item

    def get(self, key: K) -> V:
        try:
            return self._items[key]
        except KeyError:
            known = ", ".join(sorted(map(str, self._items)))
            raise UnknownPluginError(f"{self._name}: no '{key}' (known: {known})") from None

    def __contains__(self, key: object) -> bool:
        return key in self._items

    def __iter__(self) -> Iterator[K]:
        return iter(self._items)

    def keys(self) -> frozenset[K]:
        return frozenset(self._items)
