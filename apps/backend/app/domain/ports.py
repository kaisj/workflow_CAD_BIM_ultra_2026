"""Domain ports — stable boundaries. Implementations live in infrastructure/.

The domain layer must not import Flask, AutoCAD, React or Excel code.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, AsyncIterator


class IConnector(ABC):
    """Connection to an external engine (AutoCAD, Excel, ...)."""

    @property
    @abstractmethod
    def connector_id(self) -> str: ...

    @abstractmethod
    def is_available(self) -> bool: ...

    @abstractmethod
    async def call(self, route: str, payload: dict[str, Any]) -> dict[str, Any]: ...

    @abstractmethod
    async def close(self) -> None: ...


class IWorkflowRepository(ABC):
    @abstractmethod
    def save(self, workflow: dict[str, Any]) -> None: ...

    @abstractmethod
    def load(self, workflow_id: str) -> dict[str, Any] | None: ...

    @abstractmethod
    def list_ids(self) -> list[str]: ...


class IDataSerializer(ABC):
    """Versioned serialization for workflow files and wire contracts."""

    @abstractmethod
    def serialize(self, obj: Any) -> str: ...

    @abstractmethod
    def deserialize(self, raw: str) -> Any: ...


class IEventPublisher(ABC):
    """Push channel for connector state / execution events (SSE fallback to polling)."""

    @abstractmethod
    def publish(self, topic: str, event: dict[str, Any]) -> None: ...

    @abstractmethod
    def subscribe(self, topic: str) -> AsyncIterator[dict[str, Any]]: ...


class IExecutionLogger(ABC):
    @abstractmethod
    def log(self, level: str, message: str, **fields: Any) -> None: ...
