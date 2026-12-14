"""GENERATED from packages/shared/schemas/node-descriptor.schema.json — do not edit.
Regenerate: npm run build:shared"""
from __future__ import annotations
from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field

class PortSpec(BaseModel):
    name: str
    dataType: str = Field(alias="data_type")
    required: bool | None = None
    description: str | None = None
    model_config = ConfigDict(extra="forbid")

class ParameterSpec(BaseModel):
    name: str
    dataType: str = Field(alias="data_type")
    default: Any | None = None
    required: bool | None = None
    description: str | None = None
    model_config = ConfigDict(extra="forbid")

class KJLNodeDescriptor(BaseModel):
    type: str
    name: str
    description: str | None = None
    category: str
    icon: str | None = None
    aliases: list[str] | None = None
    securityClass: Literal["read_only", "write", "destructive", "external_file", "script", "native_code"] = Field(alias="security_class")
    inputs: list[PortSpec]
    outputs: list[PortSpec]
    parameters: list[ParameterSpec] | None = None
    mocked: bool | None = None
    model_config = ConfigDict(extra="forbid")
