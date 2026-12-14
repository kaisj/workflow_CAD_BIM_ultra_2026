"""JSON serializer for portable workflow files (.kjlflow.json)."""

from __future__ import annotations

import json
from typing import Any

from app.domain.ports import IDataSerializer

WORKFLOW_FORMAT_VERSION = "1.0"


class JsonWorkflowSerializer(IDataSerializer):
    def serialize(self, obj: Any) -> str:
        return json.dumps(obj, ensure_ascii=False, indent=2)

    def deserialize(self, raw: str) -> Any:
        return json.loads(raw)
