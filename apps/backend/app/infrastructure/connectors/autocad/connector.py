"""AutoCAD connector — IConnector implementation over the plugin bridge.

Keeps a lightweight status cache refreshed on demand (status()) and by the
execution engine before CAD nodes run. Multi-instance: explicit selection
via select_instance(); auto-failover happens in discover+status.
"""

from __future__ import annotations

import asyncio
import threading
import time
from typing import Any

from app.domain.ports import IConnector
from .transport import AutoCADTransport, BridgeError, autocad_process_running

REFRESH_INTERVAL_S = 2.0


class AutoCADConnector(IConnector):
    connector_id = "autocad"

    def __init__(self, transport: AutoCADTransport | None = None) -> None:
        self._transport = transport or AutoCADTransport()
        self._lock = threading.Lock()
        self._status: dict[str, Any] = {
            "connected": False,
            "cad_state": "unknown",
            "plugin_loaded": False,
            "active_document": "",
            "document_path": "",
            "active_layer": "",
            "selection_count": 0,
            "open_documents": [],
            "active_plugin_port": self._transport.active_port,
            "autocad_version": "",
            "instances": [],
            "autocad_running": autocad_process_running(),
            "error": "",
            "checked_at": None,
        }
        self._last_check = 0.0

    # ---------- IConnector ----------
    def is_available(self) -> bool:
        return bool(self._status.get("connected"))

    async def call(self, route: str, payload: dict[str, Any], timeout: float = 120.0) -> dict[str, Any]:
        # urllib is blocking → run in a worker thread.
        # route is relative to /v1/, e.g. "cad/document/stats".
        return await asyncio.to_thread(self._transport.post, f"v1/{route.lstrip('/')}", payload, timeout)

    async def call_get(self, route: str) -> dict[str, Any]:
        # route is relative to /v1/, e.g. "state" or "ping".
        return await asyncio.to_thread(self._transport.get, f"v1/{route.lstrip('/')}")

    async def close(self) -> None:
        return None

    # ---------- status / discovery ----------
    def refresh(self, force: bool = False) -> dict[str, Any]:
        with self._lock:
            if not force and time.monotonic() - self._last_check < REFRESH_INTERVAL_S:
                return dict(self._status)
            self._last_check = time.monotonic()

        instances = self._transport.discover_instances()
        selected = next((i for i in instances if i["is_selected"]), None)

        if selected is None and instances:
            # auto-select first healthy instance
            candidate = instances[0]
            try:
                self._transport.select(candidate["url"])
                snap = self._transport.fetch_state(base_url=candidate["url"])
                selected = {**candidate, **{k: snap.get(k) for k in (
                    "cad_state", "active_document", "document_path",
                    "active_layer", "selection_count", "is_saving",
                    "active_commands", "open_documents", "autocad_version",
                    "process_id", "exe_path")}}
            except BridgeError as err:
                selected = {**candidate, "error": str(err)}

        if selected is None:
            status = {
                "connected": False, "cad_state": "disconnected",
                "plugin_loaded": False, "active_document": "",
                "document_path": "", "active_layer": "", "selection_count": 0,
                "open_documents": [], "active_plugin_port": self._transport.active_port,
                "autocad_version": "", "instances": instances,
                "autocad_running": autocad_process_running(),
                "error": "Aucune instance AutoCAD connectée au bridge.",
                "checked_at": time.time(),
            }
        else:
            status = {
                "connected": True,
                "cad_state": str(selected.get("cad_state") or "ready"),
                "plugin_loaded": True,
                "active_document": str(selected.get("active_document") or ""),
                "document_path": str(selected.get("document_path") or ""),
                "active_layer": str(selected.get("active_layer") or ""),
                "selection_count": int(selected.get("selection_count") or 0),
                "open_documents": list(selected.get("open_documents") or []),
                "active_plugin_port": int(selected.get("port") or self._transport.active_port),
                "autocad_version": str(selected.get("autocad_version") or ""),
                "label": str(selected.get("label") or "AutoCAD"),
                "instances": [
                    {**i, "is_selected": i["port"] == int(selected.get("port") or -1)}
                    for i in instances
                ],
                "autocad_running": True,
                "error": "",
                "checked_at": time.time(),
            }

        with self._lock:
            self._status = status
        return dict(status)

    def status(self, force: bool = False) -> dict[str, Any]:
        return self.refresh(force=force)

    def select_instance(self, port_or_url: int | str) -> dict[str, Any]:
        url = self._transport.select(port_or_url)
        snap = self._transport.fetch_state(base_url=url)
        self.refresh(force=True)
        return {"selected": url, "state": snap}
