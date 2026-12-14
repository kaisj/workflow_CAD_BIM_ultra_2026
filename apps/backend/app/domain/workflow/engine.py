"""Workflow engine — DAG execution, states, cancellation, simulation mode.

Frontend-independent. Handlers are async; blocking connector calls must go
through asyncio.to_thread inside the connector implementation.
"""

from __future__ import annotations

import asyncio
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Callable

from app.domain.workflow.graph import GraphError, WorkflowGraph
from app.domain.workflow.registry import ExecutionContext, NodeRegistry
from app.domain.workflow.types import SIMULATION_VETOED

EmitFn = Callable[[dict[str, Any]], None]


@dataclass
class NodeRunResult:
    node_id: str
    node_type: str
    state: str
    outputs: dict[str, Any] = field(default_factory=dict)
    error: str | None = None
    duration_ms: float = 0.0
    preview: str | None = None


@dataclass
class RunReport:
    workflow_id: str
    mode: str
    started_at: float
    finished_at: float = 0.0
    results: list[NodeRunResult] = field(default_factory=list)
    logs: list[dict[str, Any]] = field(default_factory=list)
    aborted: bool = False
    abort_reason: str | None = None

    @property
    def ok(self) -> bool:
        return not any(r.state == "error" for r in self.results) and not self.aborted


class WorkflowEngine:
    def __init__(self, registry: NodeRegistry) -> None:
        self.registry = registry

    async def run(
        self,
        workflow: dict[str, Any],
        *,
        mode: str = "manual",
        connectors: dict | None = None,
        params: dict[str, Any] | None = None,
        emit: EmitFn | None = None,
        cancel_event: asyncio.Event | None = None,
    ) -> RunReport:
        graph = WorkflowGraph.from_dict(workflow)
        order = graph.topo_order()
        report = RunReport(workflow_id=graph.workflow_id, mode=mode, started_at=time.time())
        ctx = ExecutionContext(
            connectors=connectors or {},
            variables=graph.variables,
            params=params or {},
            emit=emit,
            cancel_event=cancel_event,
        )

        def log(level: str, message: str, node_id: str | None = None) -> None:
            entry = {
                "ts": time.time(), "level": level, "message": message,
                "node_id": node_id,
            }
            report.logs.append(entry)
            if emit:
                emit({"type": "log", **entry})

        failed_upstream: set[str] = set()

        for nid in order:
            if ctx.cancelled():
                report.aborted = True
                report.abort_reason = "cancelled"
                log("warning", "Execution cancelled by user")
                break

            gnode = graph.nodes[nid]
            if gnode.disabled:
                ctx.node_states[nid] = "skipped"
                preview = "node disabled"
                report.results.append(NodeRunResult(
                    node_id=nid, node_type=gnode.type, state="skipped",
                    preview=preview,
                ))
                ctx.node_previews[nid] = preview
                emit_state(emit, nid, "skipped", preview)
                continue
            # Skip nodes whose upstream failed
            upstream_failed = any(
                e.source_id in failed_upstream for e in graph.incoming(nid)
            )
            if upstream_failed:
                ctx.node_states[nid] = "skipped"
                report.results.append(NodeRunResult(
                    node_id=nid, node_type=gnode.type, state="skipped",
                    error="Upstream node failed",
                ))
                emit_state(emit, nid, "skipped")
                continue

            try:
                executor = self.registry.require(gnode.type)
            except KeyError as err:
                ctx.node_states[nid] = "error"
                if gnode.on_error != "continue":
                    failed_upstream.add(nid)
                report.results.append(NodeRunResult(
                    node_id=nid, node_type=gnode.type, state="error",
                    error=str(err),
                ))
                log("error", str(err), nid)
                emit_state(emit, nid, "error")
                continue

            # Simulation veto: never perform real modifications
            if mode == "simulation" and executor.security_class in SIMULATION_VETOED:
                ctx.node_states[nid] = "skipped"
                preview = f"simulation — {executor.security_class} not executed"
                report.results.append(NodeRunResult(
                    node_id=nid, node_type=gnode.type, state="skipped",
                    preview=preview,
                ))
                ctx.node_previews[nid] = preview
                emit_state(emit, nid, "skipped", preview)
                continue

            inputs = self._resolve_inputs(graph, nid, ctx)
            param_defaults = {
                p["name"]: p.get("default")
                for p in executor.parameters
                if isinstance(p, dict) and "name" in p
            }
            merged_params = {**param_defaults, **gnode.parameters}
            ctx.node_states[nid] = "running"
            emit_state(emit, nid, "running")
            t0 = time.monotonic()

            try:
                timeout = float(
                    gnode.parameters.get("timeout_s") or executor.timeout_s
                )
                raw = await asyncio.wait_for(
                    executor.handler(ctx, merged_params, inputs), timeout=timeout
                )
                duration = (time.monotonic() - t0) * 1000
                outputs = raw.get("outputs", raw) if isinstance(raw, dict) else {"result": raw}
                preview = raw.get("_preview") if isinstance(raw, dict) else None
                state = "success"
                ctx.outputs[nid] = outputs
                ctx.node_states[nid] = state
                ctx.node_previews[nid] = preview or _short_preview(outputs)
                report.results.append(NodeRunResult(
                    node_id=nid, node_type=gnode.type, state=state,
                    outputs=outputs, duration_ms=duration, preview=ctx.node_previews[nid],
                ))
                emit_state(emit, nid, state, ctx.node_previews[nid])
                log("info", f"{executor.name} completed", nid)

            except asyncio.TimeoutError:
                duration = (time.monotonic() - t0) * 1000
                ctx.node_states[nid] = "error"
                if gnode.on_error != "continue":
                    failed_upstream.add(nid)
                err = f"Node timed out after {timeout:.0f}s"
                report.results.append(NodeRunResult(
                    node_id=nid, node_type=gnode.type, state="error",
                    error=err, duration_ms=duration,
                ))
                log("error", err, nid)
                emit_state(emit, nid, "error", err)

            except asyncio.CancelledError:
                ctx.node_states[nid] = "cancelled"
                report.results.append(NodeRunResult(
                    node_id=nid, node_type=gnode.type, state="cancelled",
                ))
                emit_state(emit, nid, "cancelled")
                report.aborted = True
                report.abort_reason = "cancelled"
                break

            except Exception as err:  # noqa: BLE001 — node boundary
                duration = (time.monotonic() - t0) * 1000
                ctx.node_states[nid] = "error"
                if gnode.on_error != "continue":
                    failed_upstream.add(nid)
                message = str(err) or err.__class__.__name__
                report.results.append(NodeRunResult(
                    node_id=nid, node_type=gnode.type, state="error",
                    error=message, duration_ms=duration,
                ))
                log("error", message, nid)
                emit_state(emit, nid, "error", message)

        # Nodes never reached (after abort)
        reached = {r.node_id for r in report.results}
        for nid in order:
            if nid not in reached:
                report.results.append(NodeRunResult(
                    node_id=nid, node_type=graph.nodes[nid].type, state="skipped",
                ))

        report.finished_at = time.time()
        return report

    # ---------- internals ----------
    def _resolve_inputs(self, graph: WorkflowGraph, nid: str, ctx: ExecutionContext) -> dict[str, Any]:
        inputs: dict[str, Any] = {}
        for edge in graph.incoming(nid):
            src_outputs = ctx.outputs.get(edge.source_id, {})
            value = src_outputs.get(edge.source_port, src_outputs.get("out"))
            if edge.source_port not in src_outputs and "out" in src_outputs:
                value = src_outputs["out"]
            inputs[edge.target_port] = value
        return inputs


def emit_state(emit: EmitFn | None, node_id: str, state: str, preview: str | None = None) -> None:
    if emit:
        emit({"type": "node_state", "node_id": node_id, "state": state, "preview": preview})


def _short_preview(outputs: dict[str, Any], limit: int = 80) -> str:
    if not outputs:
        return ""
    first_key = next(iter(outputs))
    value = outputs[first_key]
    text = repr(value)
    if isinstance(value, (list, dict)):
        text = f"{type(value).__name__}({len(value)})"
    return text[:limit]
