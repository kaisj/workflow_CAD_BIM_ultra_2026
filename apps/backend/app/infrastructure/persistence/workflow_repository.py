"""SQLite-backed workflow repository."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path


class SQLiteWorkflowRepository:
    def __init__(self, db_path: str | Path = "kjl_studio.db") -> None:
        self._path = Path(db_path)
        self._path.parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(self._path, check_same_thread=False)
        self._conn.execute(
            "CREATE TABLE IF NOT EXISTS workflows ("
            "id TEXT PRIMARY KEY, name TEXT NOT NULL, "
            "data TEXT NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)"
        )
        self._conn.commit()

    def save(self, workflow: dict) -> None:
        wid = workflow["id"]
        self._conn.execute(
            "INSERT INTO workflows (id, name, data) VALUES (?, ?, ?) "
            "ON CONFLICT(id) DO UPDATE SET name=excluded.name, "
            "data=excluded.data, updated_at=CURRENT_TIMESTAMP",
            (wid, workflow.get("name", wid), json.dumps(workflow)),
        )
        self._conn.commit()

    def load(self, workflow_id: str) -> dict | None:
        row = self._conn.execute(
            "SELECT data FROM workflows WHERE id=?", (workflow_id,)
        ).fetchone()
        return json.loads(row[0]) if row else None

    def list_ids(self) -> list[str]:
        return [
            r[0]
            for r in self._conn.execute(
                "SELECT id FROM workflows ORDER BY updated_at DESC"
            )
        ]
