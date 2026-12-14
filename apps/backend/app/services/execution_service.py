"""Execution manager — async jobs wrapping WorkflowEngine runs.

Each job runs in its own thread with its own asyncio loop. Clients poll
GET /v1/executions/<id> or (later) subscribe to pushed events.
"""

from __future__ import annotations

import asyncio
import threading
import time
import uuid
from dataclasses import dataclass, field
from typing import Any

from app.domain.workflow.engine import RunReport, WorkflowEngine
from app.domain.workflow.registry import NodeRegistry

JOB_RETENTION = 50
LOG_CAP = 500


@dataclass
class ExecutionJob:
    job_id: str
    workflow_id: str
    mode: str
    status: str = "queued"  # queued|running|success|error|cancelled
    created_at: float = field(default_factory=time.time)
    started_at: float | None = None
    finished_at: float | None = None
    results: list[dict] = field(default_factory=list)
    logs: list[dict] = field(default_factory=list)
    node_states: dict[str, dict] = field(default_factory=dict)
    error: str | None = None
    _cancel: threading.Event | None = None
    _thread: threading.Thread | None = None


class ExecutionManager:
    def __init__(self, registry: NodeRegistry, connectors: dict) -> None:
        self.engine = WorkflowEngine(registry)
        self.connectors = connectors
        self._jobs: dict[str, ExecutionJob] = {}
        self._lock = threading.Lock()

    # ---------- API ----------
    def submit(self, workflow: dict, mode: str = "manual", params: dict | None = None) -> str:
        job = ExecutionJob(
            job_id=uuid.uuid4().hex[:12],
            workflow_id=workflow.get("id", "untitled"),
            mode=mode,
        )
        job._cancel = threading.Event()
        with self._lock:
            self._jobs[job.job_id] = job
            self._evict()
        job._thread = threading.Thread(
            target=self._run, args=(job, workflow, mode, params or {}),
            daemon=True, name=f"kjl-exec-{job.job_id}",
        )
        job._thread.start()
        return job.job_id

    def status(self, job_id: str) -> dict | None:
        job = self._jobs.get(job_id)
        if job is None:
            return None
        return {
            "job_id": job.job_id,
            "workflow_id": job.workflow_id,
            "mode": job.mode,
            "status": job.status,
            "created_at": job.created_at,
            "started_at": job.started_at,
            "finished_at": job.finished_at,
            "progress": {
                "done": sum(1 for s in job.node_states.values() if s.get("state") in
                            ("success", "warning", "error", "skipped", "cancelled")),
                "total": len(job.node_states) or None,
            },
            "node_states": job.node_states,
            "results": job.results,
            "logs": job.logs[-200:],
            "error": job.error,
        }

    def cancel(self, job_id: str) -> bool:
        job = self._jobs.get(job_id)
        if job is None or job.status not in ("queued", "running"):
            return False
        if job._cancel is not None:
            # thread-safe set: asyncio.Event.set from another loop's thread
            job._cancel.set()
        return True

    def list_jobs(self) -> list[dict]:
        with self._lock:
            return [
                {"job_id": j.job_id, "workflow_id": j.workflow_id, "mode": j.mode,
                 "status": j.status, "created_at": j.created_at}
                for j in sorted(self._jobs.values(), key=lambda j: j.created_at, reverse=True)[:20]
            ]

    # ---------- internals ----------
    def _evict(self) -> None:
        if len(self._jobs) <= JOB_RETENTION:
            return
        done = sorted(
            (j for j in self._jobs.values() if j.status in ("success", "error", "cancelled")),
            key=lambda j: j.created_at,
        )
        for j in done[: len(self._jobs) - JOB_RETENTION]:
            self._jobs.pop(j.job_id, None)

    def _emit(self, job: ExecutionJob, event: dict) -> None:
        t = event.get("type")
        if t == "node_state":
            job.node_states[event["node_id"]] = {
                "state": event["state"], "preview": event.get("preview"),
            }
        elif t == "log":
            job.logs.append(event)
            if len(job.logs) > LOG_CAP:
                del job.logs[: len(job.logs) - LOG_CAP]

    def _run(self, job: ExecutionJob, workflow: dict, mode: str, params: dict) -> None:
        job.status = "running"
        job.started_at = time.time()
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        try:
            report: RunReport = loop.run_until_complete(
                self.engine.run(
                    workflow, mode=mode, connectors=self.connectors,
                    params=params, emit=lambda e: self._emit(job, e),
                    cancel_event=job._cancel,
                )
            )
            job.results = [
                {
                    "node_id": r.node_id, "node_type": r.node_type,
                    "state": r.state, "outputs": r.outputs,
                    "error": r.error, "duration_ms": round(r.duration_ms, 1),
                    "preview": r.preview,
                }
                for r in report.results
            ]
            if report.aborted:
                job.status = "cancelled"
            elif report.ok:
                job.status = "success"
            else:
                job.status = "error"
                errs = [r.error for r in report.results if r.state == "error" and r.error]
                job.error = "; ".join(errs[:3]) or "Execution failed"
        except Exception as err:  # noqa: BLE001 — job boundary
            job.status = "error"
            job.error = str(err) or err.__class__.__name__
            job.logs.append({"ts": time.time(), "level": "error",
                             "message": job.error, "node_id": None})
        finally:
            job.finished_at = time.time()
            loop.close()
