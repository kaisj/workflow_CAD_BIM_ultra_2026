"""HTTP transport to the in-process AutoCAD .NET plugin (KJLBridge).

Wire contract (versioned /v1):
- plugin binds 127.0.0.1 on a dynamic port in 5055..5070
- per-session token in %LOCALAPPDATA%/KJLBridge/bridge_token_{port}.txt
  (legacy KJLProTools folder is still scanned for backward compatibility)
- header X-KJL-Token required on every route
- no system proxy for loopback calls
"""

from __future__ import annotations

import json
import os
import platform
import threading
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

DEFAULT_PORT = int(os.environ.get("KJL_CAD_PLUGIN_PORT", "5055") or "5055")
PORT_RANGE = range(5055, 5071)
PROBE_TIMEOUT = 0.35

_VERSION_YEAR_FALLBACK = {
    "26.0": "2027", "25.1": "2026", "25.0": "2025", "24.3": "2024",
    "24.2": "2023", "24.1": "2022", "24.0": "2021", "23.1": "2020",
    "23.0": "2019", "22.0": "2018", "21.0": "2017", "20.1": "2016",
    "20.0": "2015",
}


class BridgeError(RuntimeError):
    def __init__(self, message: str, status_code: int = 503):
        super().__init__(message)
        self.status_code = status_code


def _token_dirs() -> list[Path]:
    if platform.system() == "Windows":
        base = Path(os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local"))
    else:
        base = Path.home() / ".local" / "share"
    # New plugin first, legacy plugin folder kept for backward compatibility.
    return [base / "KJLBridge", base / "KJLProTools"]


def _read_token(port: int) -> str | None:
    for d in _token_dirs():
        try:
            f = d / f"bridge_token_{port}.txt"
            if f.is_file():
                token = f.read_text(encoding="utf-8").strip()
                if token:
                    return token
        except OSError:
            continue
    return None


def _token_ports() -> list[int]:
    ports = []
    for d in _token_dirs():
        try:
            for f in d.glob("bridge_token_*.txt"):
                try:
                    ports.append(int(f.stem.rsplit("_", 1)[-1]))
                except ValueError:
                    continue
        except OSError:
            continue
    return sorted(set(p for p in ports if p > 0))


def _port_of(url: str, fallback: int = DEFAULT_PORT) -> int:
    try:
        return int(urllib.parse.urlparse(url).port or fallback)
    except Exception:
        return fallback


def _derive_label(exe_path: str, version: str) -> str:
    parts = [p for p in (exe_path or "").replace("\\", "/").split("/") if p]
    if len(parts) >= 2:
        folder = parts[-2].lower()
        if any(t in folder for t in ("autocad", "civil", "autodesk", "map", "architecture")):
            return parts[-2]
    major_minor = ".".join((version or "").split(".")[:2])
    year = _VERSION_YEAR_FALLBACK.get(major_minor)
    is_lt = (exe_path or "").lower().endswith("/acadlt.exe")
    if year:
        return f"AutoCAD {'LT ' if is_lt else ''}{year}"
    return f"AutoCAD ({version})" if version else "AutoCAD"


def autocad_process_running() -> bool:
    if platform.system() != "Windows":
        return False
    try:
        import subprocess
        out = subprocess.check_output(
            ["tasklist", "/FI", "IMAGENAME eq acad.exe", "/NH"],
            stderr=subprocess.DEVNULL, text=True, timeout=2.0,
        )
        return "acad.exe" in out.lower()
    except Exception:
        return False


class AutoCADTransport:
    """Thread-safe client for one or more AutoCAD plugin instances."""

    def __init__(self, default_port: int = DEFAULT_PORT):
        self._lock = threading.Lock()
        self._active_port = default_port
        self._active_url = f"http://127.0.0.1:{default_port}"
        self._opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    # ---------- instance selection ----------
    @property
    def active_url(self) -> str:
        with self._lock:
            return self._active_url

    @property
    def active_port(self) -> int:
        with self._lock:
            return self._active_port

    def select(self, port_or_url: int | str) -> str:
        with self._lock:
            if isinstance(port_or_url, int) or str(port_or_url).strip().isdigit():
                port = int(port_or_url)
                url = f"http://127.0.0.1:{port}"
            else:
                raw = str(port_or_url).strip().rstrip("/")
                if not raw:
                    return self._active_url
                if not raw.startswith(("http://", "https://")):
                    raw = f"http://{raw}"
                port = _port_of(raw, self._active_port)
                url = raw
            self._active_port, self._active_url = port, url
            return url

    # ---------- low-level ----------
    def _request(self, url: str, payload: dict | None, method: str, timeout: float) -> dict:
        port = _port_of(url, self.active_port)
        headers = {"Accept": "application/json"}
        token = _read_token(port)
        if token:
            headers["X-KJL-Token"] = token
        data = None
        if method.upper() == "POST":
            data = json.dumps(payload or {}, ensure_ascii=False).encode("utf-8")
            headers["Content-Type"] = "application/json; charset=utf-8"
        req = urllib.request.Request(url, data=data, headers=headers, method=method.upper())
        try:
            with self._opener.open(req, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as err:
            raw_err = ""
            try:
                parsed = json.loads(err.read().decode("utf-8", errors="replace"))
                msg = parsed.get("error") or parsed.get("message") or str(parsed)
            except Exception:
                msg = raw_err or str(err)
            if err.code == 401:
                msg = (
                    f"Bridge AutoCAD sur le port {port} rejette le token local. "
                    "Dans AutoCAD, lancez KJLBRIDGE pour resynchroniser."
                )
            if err.code == 404:
                msg = (f"Route bridge inconnue sur le port {port} ({url}) — "
                       "fonction non implémentée dans cette version du plugin ou plugin obsolète.")
            raise BridgeError(str(msg), status_code=err.code) from err
        except urllib.error.URLError as err:
            reason = getattr(err, "reason", err)
            hint = (
                "AutoCAD est ouvert mais le bridge ne répond pas — vérifiez KJLBridge."
                if autocad_process_running()
                else "AutoCAD/bridge injoignable — plugin non chargé (NETLOAD KJLBridge.dll) ?"
            )
            raise BridgeError(f"{hint} ({reason})", status_code=503) from err
        except Exception as err:
            raise BridgeError(f"Erreur transport bridge AutoCAD : {err}", status_code=503) from err

    def get(self, route: str, timeout: float = 30.0, base_url: str | None = None) -> dict:
        base = (base_url or self.active_url).rstrip("/")
        return self._request(f"{base}/{route.lstrip('/')}", None, "GET", timeout)

    def post(self, route: str, payload: dict | None = None, timeout: float = 120.0,
             base_url: str | None = None) -> dict:
        base = (base_url or self.active_url).rstrip("/")
        return self._request(f"{base}/{route.lstrip('/')}", payload, "POST", timeout)

    # ---------- discovery ----------
    def fetch_state(self, base_url: str | None = None, timeout: float = 2.0) -> dict:
        return self.get("v1/state", timeout=timeout, base_url=base_url)

    def discover_instances(self, timeout: float = PROBE_TIMEOUT) -> list[dict]:
        ports = sorted({DEFAULT_PORT, self.active_port, *PORT_RANGE, *_token_ports()})
        found: list[dict] = []

        def probe(port: int) -> dict | None:
            url = f"http://127.0.0.1:{port}"
            try:
                snap = self.fetch_state(base_url=url, timeout=timeout)
            except Exception:
                return None
            if not isinstance(snap, dict):
                return None
            resolved = int(snap.get("port") or port)
            exe = str(snap.get("exe_path") or "")
            ver = str(snap.get("autocad_version") or "")
            return {
                "port": resolved,
                "url": f"http://127.0.0.1:{resolved}",
                "pid": int(snap.get("process_id") or 0),
                "exe_path": exe,
                "autocad_version": ver,
                "label": _derive_label(exe, ver),
                "cad_state": str(snap.get("cad_state") or "ready"),
                "active_document": str(snap.get("active_document") or ""),
                "document_path": str(snap.get("document_path") or ""),
                "active_layer": str(snap.get("active_layer") or ""),
                "selection_count": int(snap.get("selection_count") or 0),
                "is_saving": bool(snap.get("is_saving", False)),
                "active_commands": list(snap.get("active_commands") or []),
                "open_documents": list(snap.get("open_documents") or []),
                "is_selected": resolved == self.active_port,
            }

        with ThreadPoolExecutor(max_workers=min(8, len(ports))) as ex:
            for fut in as_completed([ex.submit(probe, p) for p in ports]):
                item = fut.result()
                if item:
                    found.append(item)
        found.sort(key=lambda i: i["port"])
        return found
