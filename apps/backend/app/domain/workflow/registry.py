"""Node registry — maps node type → descriptor + async handler.

Adding a node = registering a descriptor and a handler. The engine never
hardcodes node types.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

from app.domain.ports import IConnector

Handler = Callable[["ExecutionContext", dict[str, Any], dict[str, Any]], Awaitable[dict[str, Any]]]


@dataclass
class NodeExecutor:
    type: str
    name: str
    category: str
    security_class: str
    handler: Handler
    description: str = ""
    inputs: list[dict] = field(default_factory=list)
    outputs: list[dict] = field(default_factory=list)
    parameters: list[dict] = field(default_factory=list)
    aliases: list[str] = field(default_factory=list)
    icon: str | None = None
    connector: str = "builtin"  # which IConnector the handler needs, "" = none
    timeout_s: float = 300.0
    mocked: bool = False

    def descriptor(self) -> dict[str, Any]:
        return {
            "type": self.type,
            "name": self.name,
            "description": self.description,
            "category": self.category,
            "icon": self.icon,
            "aliases": self.aliases,
            "security_class": self.security_class,
            "inputs": self.inputs,
            "outputs": self.outputs,
            "parameters": self.parameters,
            "mocked": self.mocked,
        }


class NodeRegistry:
    def __init__(self) -> None:
        self._executors: dict[str, NodeExecutor] = {}

    def register(self, executor: NodeExecutor) -> None:
        if executor.type in self._executors:
            raise ValueError(f"Node type already registered: {executor.type}")
        self._executors[executor.type] = executor

    def get(self, node_type: str) -> NodeExecutor | None:
        return self._executors.get(node_type)

    def require(self, node_type: str) -> NodeExecutor:
        ex = self._executors.get(node_type)
        if ex is None:
            raise KeyError(f"Unknown node type: {node_type}")
        return ex

    def catalog(self) -> list[dict[str, Any]]:
        return [ex.descriptor() for ex in self._executors.values()]

    def search(self, query: str) -> list[dict[str, Any]]:
        q = query.strip().lower()
        if not q:
            return self.catalog()
        return [
            ex.descriptor()
            for ex in self._executors.values()
            if q in ex.name.lower()
            or q in ex.type.lower()
            or q in ex.category.lower()
            or any(q in a.lower() for a in ex.aliases)
        ]


class ExecutionContext:
    """Per-run context handed to node handlers."""

    def __init__(
        self,
        *,
        connectors: dict[str, IConnector],
        variables: dict[str, Any],
        params: dict[str, Any],
        emit=None,
        cancel_event=None,
    ) -> None:
        self.connectors = connectors
        self.variables = dict(variables)
        self.params = params
        self.outputs: dict[str, dict[str, Any]] = {}
        self.node_states: dict[str, str] = {}
        self.node_previews: dict[str, str] = {}
        self.emit = emit or (lambda event: None)
        self.cancel_event = cancel_event

    def connector(self, connector_id: str) -> IConnector:
        conn = self.connectors.get(connector_id)
        if conn is None:
            raise RuntimeError(f"Connector '{connector_id}' is not available")
        return conn

    def cancelled(self) -> bool:
        return bool(self.cancel_event and self.cancel_event.is_set())
