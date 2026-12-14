"""Workflow domain — graph, registry, execution context, engine.

The engine is frontend-independent and connector-agnostic: node handlers
receive an ExecutionContext that exposes connectors through ports.
"""
