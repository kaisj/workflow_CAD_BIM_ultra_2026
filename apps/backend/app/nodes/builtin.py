"""Built-in node executors — pure Python, no external connector needed."""

from __future__ import annotations

import csv
import json
from pathlib import Path
from typing import Any

from app.domain.workflow.registry import ExecutionContext, NodeExecutor, NodeRegistry


def _port(name: str, dtype: str, required: bool = True) -> dict:
    return {"name": name, "data_type": dtype, "required": required}


def _param(name: str, dtype: str, default: Any = None, required: bool = False) -> dict:
    return {"name": name, "data_type": dtype, "default": default, "required": required}


# ---------- core.value ----------
async def value_handler(ctx: ExecutionContext, params: dict, inputs: dict) -> dict:
    if "in" in inputs:
        return {"outputs": {"value": inputs["in"]}}
    return {"outputs": {"value": params.get("value")}, "_preview": repr(params.get("value"))[:80]}


# ---------- core.math ----------
async def math_handler(ctx: ExecutionContext, params: dict, inputs: dict) -> dict:
    op = params.get("operation", "add")
    a = inputs.get("a")
    b = inputs.get("b")
    try:
        a, b = float(a), float(b)
    except (TypeError, ValueError):
        raise ValueError(f"Math node expects numbers, got {a!r} and {b!r}")
    result = {
        "add": a + b, "sub": a - b, "mul": a * b,
        "div": a / b if b != 0 else (_ for _ in ()).throw(ZeroDivisionError("division by zero")),
        "pow": a ** b, "mod": a % b if b != 0 else (_ for _ in ()).throw(ZeroDivisionError("modulo by zero")),
        "min": min(a, b), "max": max(a, b),
    }.get(op)
    if result is None:
        raise ValueError(f"Unknown math operation: {op}")
    return {"outputs": {"result": result}, "_preview": f"{op}({a}, {b}) = {result}"}


# ---------- core.text.template ----------
async def text_handler(ctx: ExecutionContext, params: dict, inputs: dict) -> dict:
    template = params.get("template", "")
    scope = {**ctx.variables, **{k: v for k, v in inputs.items()}}
    try:
        text = template.format(**scope)
    except (KeyError, IndexError) as err:
        raise ValueError(f"Template placeholder missing: {err}")
    return {"outputs": {"text": text}, "_preview": text[:80]}


# ---------- core.json.parse / core.json.stringify ----------
async def json_parse_handler(ctx: ExecutionContext, params: dict, inputs: dict) -> dict:
    raw = inputs.get("json", "")
    try:
        value = json.loads(raw) if isinstance(raw, str) else raw
    except json.JSONDecodeError as err:
        raise ValueError(f"Invalid JSON: {err}")
    return {"outputs": {"value": value}}


async def json_stringify_handler(ctx: ExecutionContext, params: dict, inputs: dict) -> dict:
    value = inputs.get("value")
    indent = params.get("indent")
    text = json.dumps(value, ensure_ascii=False, indent=indent if indent else None)
    return {"outputs": {"json": text}, "_preview": text[:80]}


# ---------- core.list.length ----------
async def list_length_handler(ctx: ExecutionContext, params: dict, inputs: dict) -> dict:
    value = inputs.get("list")
    try:
        n = len(value)
    except TypeError:
        raise ValueError("Input is not a sized collection")
    return {"outputs": {"length": n}, "_preview": str(n)}


# ---------- core.list.filter ----------
async def list_filter_handler(ctx: ExecutionContext, params: dict, inputs: dict) -> dict:
    items = inputs.get("list") or []
    field = params.get("field", "")
    op = params.get("operation", "equals")
    expected = params.get("value")
    if not isinstance(items, list):
        raise ValueError("Input 'list' must be a list")

    def get(item):
        return item.get(field) if isinstance(item, dict) and field else item

    def keep(item):
        v = get(item)
        if op == "equals": return v == expected
        if op == "not_equals": return v != expected
        if op == "contains": return expected in (v if isinstance(v, str) else str(v))
        if op == "exists": return v is not None and v != ""
        if op == "is_empty": return v is None or v == ""
        try:
            fv, ev = float(v), float(expected)
            if op == "gt": return fv > ev
            if op == "lt": return fv < ev
            if op == "gte": return fv >= ev
            if op == "lte": return fv <= ev
        except (TypeError, ValueError):
            pass
        raise ValueError(f"Unsupported filter operation: {op}")

    result = [i for i in items if keep(i)]
    return {"outputs": {"items": result, "count": len(result)}, "_preview": f"{len(result)}/{len(items)}"}


# ---------- io.export_csv ----------
async def export_csv_handler(ctx: ExecutionContext, params: dict, inputs: dict) -> dict:
    path = Path(str(params.get("path") or "")).expanduser()
    if not str(path):
        raise ValueError("Parameter 'path' is required")
    if path.exists() and not params.get("overwrite"):
        raise FileExistsError(f"Refusing to overwrite existing file: {path}")
    rows = inputs.get("table")
    if rows is None:
        rows = params.get("rows") or []
    if not isinstance(rows, list):
        raise ValueError("Input 'table' must be a list of rows")
    path.parent.mkdir(parents=True, exist_ok=True)
    fieldnames: list[str] = []
    for row in rows:
        if isinstance(row, dict):
            for k in row:
                if k not in fieldnames:
                    fieldnames.append(k)
    with path.open("w", newline="", encoding="utf-8") as f:
        if fieldnames:
            writer = csv.DictWriter(f, fieldnames=fieldnames)
            writer.writeheader()
            for row in rows:
                writer.writerow({k: (json.dumps(v, ensure_ascii=False) if isinstance(v, (dict, list)) else v) for k, v in row.items()})
        else:
            writer = csv.writer(f)
            for row in rows:
                writer.writerow(row if isinstance(row, list) else [row])
    return {"outputs": {"file": str(path.resolve()), "rows": len(rows)}, "_preview": f"{len(rows)} rows → {path.name}"}


# ---------- workflow.report ----------
async def report_handler(ctx: ExecutionContext, params: dict, inputs: dict) -> dict:
    results = inputs.get("results") or ctx.params.get("results") or {}
    report = {
        "workflow": ctx.params.get("workflow_name", ""),
        "nodes_executed": len(ctx.outputs),
        "node_states": ctx.node_states,
        "results": results if isinstance(results, (dict, list)) else {},
    }
    return {"outputs": {"report": report}, "_preview": f"{len(ctx.outputs)} nodes"}


# ---------- registry ----------
def register_builtin_nodes(registry: NodeRegistry) -> None:
    registry.register(NodeExecutor(
        type="core.value", name="Value", category="Core",
        security_class="read_only", handler=value_handler,
        description="Emits a constant value or passes through its input.",
        inputs=[_port("in", "any", required=False)],
        outputs=[_port("value", "any")],
        parameters=[_param("value", "json")],
    ))
    registry.register(NodeExecutor(
        type="core.math", name="Math", category="Core",
        security_class="read_only", handler=math_handler,
        description="Arithmetic operation on two numbers.",
        inputs=[_port("a", "float"), _port("b", "float")],
        outputs=[_port("result", "float")],
        parameters=[_param("operation", "enum", "add")],
        aliases=["calcul", "addition"],
    ))
    registry.register(NodeExecutor(
        type="core.text.template", name="Text Template", category="Core",
        security_class="read_only", handler=text_handler,
        description="Formats a template string with inputs and workflow variables.",
        inputs=[],
        outputs=[_port("text", "string")],
        parameters=[_param("template", "string", "", required=True)],
        aliases=["string", "format"],
    ))
    registry.register(NodeExecutor(
        type="core.json.parse", name="JSON Parse", category="Core",
        security_class="read_only", handler=json_parse_handler,
        inputs=[_port("json", "string")],
        outputs=[_port("value", "json")],
    ))
    registry.register(NodeExecutor(
        type="core.json.stringify", name="JSON Stringify", category="Core",
        security_class="read_only", handler=json_stringify_handler,
        inputs=[_port("value", "any")],
        outputs=[_port("json", "string")],
        parameters=[_param("indent", "integer")],
    ))
    registry.register(NodeExecutor(
        type="core.list.length", name="List Length", category="Core",
        security_class="read_only", handler=list_length_handler,
        inputs=[_port("list", "list")],
        outputs=[_port("length", "integer")],
    ))
    registry.register(NodeExecutor(
        type="core.list.filter", name="Filter List", category="Core",
        security_class="read_only", handler=list_filter_handler,
        description="Filters a list of items by field comparison (equals, contains, gt, lt, exists, is_empty...).",
        inputs=[_port("list", "list")],
        outputs=[_port("items", "list"), _port("count", "integer")],
        parameters=[
            _param("field", "string", ""),
            _param("operation", "enum", "equals"),
            _param("value", "json"),
        ],
        aliases=["filter", "where"],
    ))
    registry.register(NodeExecutor(
        type="io.export_csv", name="Export CSV", category="Excel / Output",
        security_class="external_file", handler=export_csv_handler,
        description="Writes rows to a CSV file. Never overwrites silently: fails if file exists unless overwrite=true.",
        inputs=[_port("table", "list", required=False)],
        outputs=[_port("file", "file_path"), _port("rows", "integer")],
        parameters=[_param("path", "string", "", required=True), _param("overwrite", "boolean", False)],
    ))
    registry.register(NodeExecutor(
        type="workflow.report", name="Execution Report", category="Workflow",
        security_class="read_only", handler=report_handler,
        inputs=[_port("results", "any", required=False)],
        outputs=[_port("report", "json")],
    ))
