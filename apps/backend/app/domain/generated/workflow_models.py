"""GENERATED from packages/shared/schemas/workflow.schema.json — do not edit.
Regenerate: npm run build:shared"""
from __future__ import annotations
from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field

class NodeInstancePosition(BaseModel):
    x: float
    y: float
    model_config = ConfigDict(extra="forbid")

class NodeInstance(BaseModel):
    nodeId: str = Field(alias="node_id")
    type: str
    label: str | None = None
    position: NodeInstancePosition
    parameters: dict[str, Any] | None = None
    state: Literal["idle", "ready", "running", "success", "warning", "error", "skipped", "waiting_for_user", "cancelled"] | None = None
    model_config = ConfigDict(extra="forbid")

class PortRef(BaseModel):
    nodeId: str = Field(alias="node_id")
    port: str
    model_config = ConfigDict(extra="forbid")

class Connection(BaseModel):
    id: str
    source: PortRef
    target: PortRef
    dataType: str | None = Field(default=None, alias="data_type")
    model_config = ConfigDict(extra="forbid")

class KJLWorkflowExecutionSettings(BaseModel):
    mode: Literal["manual", "auto", "simulation", "batch"] | None = None
    cancelOnError: bool | None = Field(default=None, alias="cancel_on_error")
    model_config = ConfigDict(extra="forbid")

class KJLWorkflow(BaseModel):
    id: str
    name: str
    description: str | None = None
    formatVersion: Literal["1.0"] = Field(alias="format_version")
    engineCompatibility: str | None = Field(default=None, alias="engine_compatibility")
    createdAt: str | None = Field(default=None, alias="created_at")
    updatedAt: str | None = Field(default=None, alias="updated_at")
    variables: dict[str, Any] | None = None
    parameters: dict[str, Any] | None = None
    nodes: list[NodeInstance]
    connections: list[Connection]
    executionSettings: KJLWorkflowExecutionSettings | None = Field(default=None, alias="execution_settings")
    model_config = ConfigDict(extra="forbid")
