"""Workflow engine tests — no AutoCAD required."""

from __future__ import annotations

import asyncio

import pytest

from app.domain.workflow.engine import WorkflowEngine
from app.domain.workflow.graph import GraphError, WorkflowGraph
from app.domain.workflow.registry import ExecutionContext, NodeExecutor, NodeRegistry
from app.nodes import build_registry


def wf(nodes, connections):
    return {
        "id": "t", "name": "t", "format_version": "1.0",
        "nodes": nodes, "connections": connections,
    }


def node(nid, ntype, params=None, pos=None):
    return {
        "node_id": nid, "type": ntype,
        "position": pos or {"x": 0, "y": 0},
        "parameters": params or {},
    }


def conn(cid, s, sp, t, tp):
    return {
        "id": cid,
        "source": {"node_id": s, "port": sp},
        "target": {"node_id": t, "port": tp},
    }


# ---------- graph ----------
def test_topo_order_and_cycle():
    g = WorkflowGraph.from_dict(wf(
        [node("a", "x"), node("b", "x"), node("c", "x")],
        [conn("1", "a", "out", "b", "in"), conn("2", "b", "out", "c", "in")],
    ))
    assert g.topo_order() == ["a", "b", "c"]

    cyclic = WorkflowGraph.from_dict(wf(
        [node("a", "x"), node("b", "x")],
        [conn("1", "a", "out", "b", "in"), conn("2", "b", "out", "a", "in")],
    ))
    with pytest.raises(GraphError):
        cyclic.topo_order()


def test_dangling_connection_rejected():
    with pytest.raises(GraphError):
        WorkflowGraph.from_dict(wf(
            [node("a", "x")],
            [conn("1", "a", "out", "ghost", "in")],
        ))


# ---------- engine with real builtin nodes ----------
def run(coro):
    return asyncio.run(coro)


def test_engine_chain_value_math_text():
    engine = WorkflowEngine(build_registry())
    workflow = wf(
        [
            node("v", "core.value", {"value": 21}),
            node("two", "core.value", {"value": 2}),
            node("m", "core.math", {"operation": "mul"}),
            node("t", "core.text.template", {"template": "Result: {b}"}),
        ],
        [conn("1", "v", "value", "m", "a"),
         conn("2", "two", "value", "m", "b"),
         conn("3", "m", "result", "t", "b")],
    )
    report = run(engine.run(workflow, mode="manual", connectors={}))
    states = {r.node_id: r.state for r in report.results}
    assert states == {"v": "success", "two": "success", "m": "success", "t": "success"}
    text = next(r for r in report.results if r.node_id == "t")
    assert text.outputs["text"] == "Result: 42.0"


def test_engine_math_both_inputs():
    engine = WorkflowEngine(build_registry())
    workflow = wf(
        [
            node("a", "core.value", {"value": 6}),
            node("b", "core.value", {"value": 7}),
            node("m", "core.math", {"operation": "mul"}),
        ],
        [conn("1", "a", "value", "m", "a"),
         conn("2", "b", "value", "m", "b")],
    )
    report = run(engine.run(workflow, mode="manual", connectors={}))
    math = next(r for r in report.results if r.node_id == "m")
    assert math.state == "success"
    assert math.outputs["result"] == 42


def test_engine_unknown_node_errors_and_skips_dependents():
    engine = WorkflowEngine(build_registry())
    workflow = wf(
        [node("bad", "no.such.node"), node("v", "core.value", {"value": 1})],
        [conn("1", "bad", "out", "v", "in")],
    )
    report = run(engine.run(workflow, mode="manual", connectors={}))
    states = {r.node_id: r.state for r in report.results}
    assert states["bad"] == "error"
    assert states["v"] == "skipped"


def test_engine_disabled_node_is_skipped():
    engine = WorkflowEngine(build_registry())
    disabled = node("m", "core.math", {"operation": "mul"})
    disabled["disabled"] = True
    workflow = wf(
        [node("v", "core.value", {"value": 21}), disabled],
        [conn("1", "v", "value", "m", "a")],
    )
    report = run(engine.run(workflow, mode="manual", connectors={}))
    states = {r.node_id: r.state for r in report.results}
    assert states["v"] == "success"
    assert states["m"] == "skipped"
    skipped = next(r for r in report.results if r.node_id == "m")
    assert skipped.preview == "node disabled"


def test_engine_simulation_vetoes_external_file():
    engine = WorkflowEngine(build_registry())
    workflow = wf(
        [node("c", "core.value", {"value": [{"a": 1}]}),
         node("e", "io.export_csv", {"path": "should_not_exist.csv"})],
        [conn("1", "c", "value", "e", "table")],
    )
    report = run(engine.run(workflow, mode="simulation", connectors={}))
    states = {r.node_id: r.state for r in report.results}
    assert states["c"] == "success"      # read_only runs in simulation
    assert states["e"] == "skipped"      # external_file vetoed


def test_engine_cancellation():
    engine = WorkflowEngine(build_registry())
    workflow = wf([node("v", "core.value", {"value": 1})], [])

    class FakeEvent:
        def is_set(self):
            return True

    report = run(engine.run(workflow, mode="manual", connectors={}, cancel_event=FakeEvent()))
    assert report.aborted


def test_export_csv_real_file(tmp_path):
    engine = WorkflowEngine(build_registry())
    target = tmp_path / "out.csv"
    workflow = wf(
        [node("c", "core.value", {"value": [{"name": "a", "v": 1}, {"name": "b", "v": 2}]}),
         node("e", "io.export_csv", {"path": str(target)})],
        [conn("1", "c", "value", "e", "table")],
    )
    report = run(engine.run(workflow, mode="manual", connectors={}))
    e = next(r for r in report.results if r.node_id == "e")
    assert e.state == "success"
    assert target.read_text(encoding="utf-8").startswith("name,v")


def test_export_csv_refuses_overwrite(tmp_path):
    engine = WorkflowEngine(build_registry())
    target = tmp_path / "out.csv"
    target.write_text("old", encoding="utf-8")
    workflow = wf(
        [node("c", "core.value", {"value": [{"a": 1}]}),
         node("e", "io.export_csv", {"path": str(target)})],
        [conn("1", "c", "value", "e", "table")],
    )
    report = run(engine.run(workflow, mode="manual", connectors={}))
    e = next(r for r in report.results if r.node_id == "e")
    assert e.state == "error"
    assert "overwrite" in (e.error or "").lower() or "exists" in (e.error or "").lower()
    assert target.read_text(encoding="utf-8") == "old"


def test_registry_catalog_has_cad_nodes():
    registry = build_registry()
    types = {d["type"] for d in registry.catalog()}
    assert "cad.document.state" in types
    assert "cad.selection.criteria" in types
    assert "cad.entities.process" in types
    assert "core.math" in types
