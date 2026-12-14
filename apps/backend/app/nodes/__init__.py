"""Node package — builds the application NodeRegistry."""

from __future__ import annotations

from app.domain.workflow.registry import NodeRegistry
from app.nodes.builtin import register_builtin_nodes
from app.nodes.cad_nodes import register_cad_nodes


def build_registry() -> NodeRegistry:
    registry = NodeRegistry()
    register_builtin_nodes(registry)
    register_cad_nodes(registry)
    return registry
