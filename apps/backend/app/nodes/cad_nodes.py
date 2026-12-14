"""AutoCAD node executors — real calls to the KJLProToolsBridge plugin.

Wire contracts ported from the reference repo's bridge/clients/*.ts.
Every handler goes through the AutoCADConnector (IConnector port).
"""

from __future__ import annotations

import asyncio
import time
from typing import Any

from app.domain.workflow.registry import ExecutionContext, NodeExecutor, NodeRegistry
from app.infrastructure.connectors.autocad.connector import AutoCADConnector


def _port(name: str, dtype: str, required: bool = True) -> dict:
    return {"name": name, "data_type": dtype, "required": required}


def _param(name: str, dtype: str, default: Any = None, required: bool = False) -> dict:
    return {"name": name, "data_type": dtype, "default": default, "required": required}


def _cad(ctx: ExecutionContext) -> AutoCADConnector:
    conn = ctx.connector("autocad")
    assert isinstance(conn, AutoCADConnector)
    return conn


# ---------- document ----------
async def doc_state(ctx, params, inputs):
    snap = await _cad(ctx).call_get("state")
    doc = {
        "active_document": snap.get("active_document", ""),
        "document_path": snap.get("document_path", ""),
        "active_layer": snap.get("active_layer", ""),
        "selection_count": snap.get("selection_count", 0),
        "cad_state": snap.get("cad_state", ""),
        "is_saving": snap.get("is_saving", False),
        "open_documents": snap.get("open_documents", []),
        "autocad_version": snap.get("autocad_version", ""),
    }
    return {"outputs": {"document": doc, "state": snap}, "_preview": doc["active_document"] or "no document"}


async def doc_stats(ctx, params, inputs):
    stats = await _cad(ctx).call("cad/document/stats", {})
    return {"outputs": {"stats": stats}, "_preview": str(stats)[:80]}


async def doc_activate(ctx, params, inputs):
    file = params.get("file") or inputs.get("file")
    if not file:
        raise ValueError("Parameter 'file' is required")
    result = await _cad(ctx).call("cad/document/activate", {"file": file})
    return {"outputs": {"result": result}}


# ---------- layers ----------
async def layers_list(ctx, params, inputs):
    layers = await _cad(ctx).call("cad/layers/fetch", {})
    items = layers if isinstance(layers, list) else layers.get("layers", [])
    return {"outputs": {"layers": items, "count": len(items)}, "_preview": f"{len(items)} layers"}


async def layers_apply(ctx, params, inputs):
    layers = params.get("layers")
    if layers is None:
        layers = inputs.get("layers")
    if not isinstance(layers, list):
        raise ValueError("Parameter/input 'layers' must be a list")
    result = await _cad(ctx).call("cad/layers/apply", {"layers": layers}, timeout=180)
    return {"outputs": {"result": result}}


# ---------- blocks ----------
async def blocks_scan(ctx, params, inputs):
    payload = {"includeXrefs": bool(params.get("include_xrefs", False))}
    result = await _cad(ctx).call("cad/blocks/scan", payload, timeout=300)
    blocks = result.get("blocks", result) if isinstance(result, dict) else result
    count = len(blocks) if isinstance(blocks, list) else result.get("count", "?")
    return {"outputs": {"blocks": blocks, "count": count}, "_preview": f"{count} blocks"}


async def blocks_details(ctx, params, inputs):
    name = params.get("name") or inputs.get("name")
    if not name:
        raise ValueError("Parameter 'name' (block name) is required")
    payload = {
        "name": name,
        "maxInstances": int(params.get("max_instances", 5000)),
    }
    if params.get("expected_document"):
        payload["expectedDocument"] = params["expected_document"]
    result = await _cad(ctx).call("cad/blocks/details", payload, timeout=120)
    return {"outputs": {"details": result}}


async def blocks_definitions(ctx, params, inputs):
    """Async job on the plugin side: start scan, poll status, fetch result."""
    cad = _cad(ctx)
    include_xrefs = bool(params.get("include_xrefs", False))
    started = await cad.call("cad/blocks/definitions/start", {"includeXrefs": include_xrefs}, timeout=30)
    if isinstance(started, list):
        return {"outputs": {"blocks": started, "count": len(started)}}
    if not started.get("running"):
        raise RuntimeError(started.get("error") or "Block definition scan did not start")

    deadline = time.monotonic() + float(params.get("timeout_s", 240))
    while time.monotonic() < deadline:
        if ctx.cancelled():
            raise asyncio.CancelledError()
        status = await cad.call("cad/blocks/definitions/status", {})
        if status.get("last_error"):
            raise RuntimeError(status["last_error"])
        if not status.get("running"):
            result = await cad.call("cad/blocks/definitions/result", {}, timeout=60)
            blocks = result.get("blocks", []) if isinstance(result, dict) else []
            return {"outputs": {"blocks": blocks, "count": len(blocks)}, "_preview": f"{len(blocks)} definitions"}
        await asyncio.sleep(1.0)
    raise TimeoutError("Block definition scan timed out")


# ---------- selection ----------
async def selection_criteria(ctx, params, inputs):
    source = params.get("source", "all")
    operation = params.get("operation", "replace")
    filters = params.get("filters") or {}
    payload: dict[str, Any] = {"source": source, "operation": operation}
    if filters:
        payload["filters"] = filters
    if params.get("highlight"):
        payload["highlight"] = True
    if params.get("zone"):
        payload["zone"] = params["zone"]
    if params.get("expected_document"):
        payload["expectedDocument"] = params["expected_document"]
    result = await _cad(ctx).call("cad/selection/select_by_criteria", payload, timeout=120)
    items = result.get("items", [])
    return {
        "outputs": {
            "selection": items,
            "count": result.get("count", len(items)),
            "total_matched": result.get("totalMatched"),
            "truncated": result.get("truncated", False),
        },
        "_preview": f"{result.get('count', len(items))} entities",
    }


async def selection_interactive(ctx, params, inputs):
    result = await _cad(ctx).call("cad/selection/select_batch", {}, timeout=190)
    items = result.get("items", result.get("handles", []))
    return {"outputs": {"selection": items, "count": len(items) if isinstance(items, list) else items}}


# ---------- entities ----------
async def entities_query(ctx, params, inputs):
    payload = {k: v for k, v in {
        "layer": params.get("layer") or inputs.get("layer"),
        "entityType": params.get("entity_type") or inputs.get("entity_type"),
        "blockName": params.get("block_name") or inputs.get("block_name"),
        "maxResults": int(params.get("max_results", 5000)),
    }.items() if v is not None}
    result = await _cad(ctx).call("cad/entities/query_batch", payload, timeout=60)
    items = result.get("items", result) if isinstance(result, dict) else result
    return {
        "outputs": {"entities": items, "count": len(items) if isinstance(items, list) else "?"},
        "_preview": f"{len(items) if isinstance(items, list) else '?'} entities",
    }


async def entities_process(ctx, params, inputs):
    handles = inputs.get("handles") or params.get("handles")
    if not handles:
        raise ValueError("Input/parameter 'handles' (list of entity handles) is required")
    payload: dict[str, Any] = {"handles": handles}
    for src_key, dst_key in (
        ("layer", "layer"), ("color", "color"),
        ("linetype", "linetype"), ("lineweight", "lineweight"),
    ):
        value = params.get(src_key)
        if value is not None:
            payload[dst_key] = value
    result = await _cad(ctx).call("cad/entities/batch_process", payload, timeout=120)
    return {"outputs": {"result": result}}


# ---------- registry ----------
def register_cad_nodes(registry: NodeRegistry) -> None:
    C = "AutoCAD"
    RO, W = "read_only", "write"

    def cad(type_, name, cat, sec, handler, desc, inputs, outputs, params, aliases=None, timeout=300):
        registry.register(NodeExecutor(
            type=type_, name=name, category=f"{C} / {cat}",
            security_class=sec, handler=handler, description=desc,
            inputs=inputs, outputs=outputs, parameters=params,
            aliases=aliases or [], connector="autocad", timeout_s=timeout,
        ))

    cad("cad.document.state", "Get Active Document", "Document", RO, doc_state,
        "Returns identity and metadata of the active AutoCAD document.",
        [], [_port("document", "cad_document"), _port("state", "json")], [],
        aliases=["active document", "dwg info"], timeout=30)
    cad("cad.document.stats", "Drawing Statistics", "Document", RO, doc_stats,
        "Entity counts and drawing statistics of the active document.",
        [], [_port("stats", "json")], [], aliases=["stats", "count entities"], timeout=60)
    cad("cad.document.activate", "Activate Document", "Document", W, doc_activate,
        "Switches the active document by file name/path.",
        [_port("file", "string", required=False)], [_port("result", "json")],
        [_param("file", "string")], timeout=60)

    cad("cad.layers.list", "List Layers", "Layers", RO, layers_list,
        "Returns all layers of the active drawing.",
        [], [_port("layers", "list"), _port("count", "integer")], [],
        aliases=["calques", "layers"], timeout=60)
    cad("cad.layers.apply", "Apply Layers", "Layers", W, layers_apply,
        "Creates/updates layers from a layer definition list.",
        [_port("layers", "list", required=False)], [_port("result", "json")],
        [_param("layers", "json")], timeout=180)

    cad("cad.blocks.scan", "Scan Blocks", "Blocks", RO, blocks_scan,
        "Scans block references in the active drawing (may take minutes on large drawings).",
        [], [_port("blocks", "list"), _port("count", "integer")],
        [_param("include_xrefs", "boolean", False)], aliases=["blocks", "insert scan"], timeout=300)
    cad("cad.blocks.details", "Block Details", "Blocks", RO, blocks_details,
        "Detailed info for one block: attributes, dynamic properties, instances.",
        [_port("name", "string", required=False)], [_port("details", "json")],
        [_param("name", "string", "", required=True), _param("max_instances", "integer", 5000)],
        timeout=120)
    cad("cad.blocks.definitions", "Scan Block Definitions", "Blocks", RO, blocks_definitions,
        "Scans block table definitions (async job on the plugin, polled here).",
        [], [_port("blocks", "list"), _port("count", "integer")],
        [_param("include_xrefs", "boolean", False), _param("timeout_s", "integer", 240)],
        timeout=300)

    cad("cad.selection.criteria", "Select by Criteria", "Selection", W, selection_criteria,
        "Selects entities by layer/type/color/zone filters. Modifies the AutoCAD selection.",
        [], [_port("selection", "list"), _port("count", "integer")],
        [
            _param("source", "enum", "all"),
            _param("operation", "enum", "replace"),
            _param("filters", "json"),
            _param("zone", "json"),
            _param("highlight", "boolean", True),
        ], aliases=["select", "filter selection"], timeout=120)
    cad("cad.selection.interactive", "Interactive Selection", "Selection", W, selection_interactive,
        "Waits for the user to pick entities in AutoCAD (non-blocking job on plugin side).",
        [], [_port("selection", "list"), _port("count", "integer")], [], timeout=190)

    cad("cad.entities.query", "Query Entities", "Entities", RO, entities_query,
        "Queries drawing entities by layer, type or block name.",
        [
            _port("layer", "string", required=False),
            _port("entity_type", "string", required=False),
            _port("block_name", "string", required=False),
        ],
        [_port("entities", "list"), _port("count", "integer")],
        [_param("layer", "string"), _param("entity_type", "string"),
         _param("block_name", "string"), _param("max_results", "integer", 5000)],
        aliases=["entities", "query"], timeout=60)
    cad("cad.entities.process", "Process Entities", "Entities", W, entities_process,
        "Batch-modifies entities by handles: layer, color, linetype, lineweight.",
        [_port("handles", "list")], [_port("result", "json")],
        [_param("layer", "string"), _param("color", "string"),
         _param("linetype", "string"), _param("lineweight", "string")],
        aliases=["batch modify"], timeout=120)
