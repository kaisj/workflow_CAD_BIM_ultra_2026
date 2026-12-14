"""Application configuration (environment-driven, no secrets in code)."""

from __future__ import annotations

import os
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Settings:
    host: str = "127.0.0.1"
    port: int = 8765
    debug: bool = False
    database_url: str = field(
        default_factory=lambda: os.environ.get(
            "KJL_DATABASE_URL", "sqlite:///kjl_studio.db"
        )
    )
    log_level: str = field(
        default_factory=lambda: os.environ.get("KJL_LOG_LEVEL", "INFO").upper()
    )
    cad_bridge_timeout_s: float = 30.0

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            host=os.environ.get("KJL_HOST", "127.0.0.1"),
            port=int(os.environ.get("KJL_PORT", "8765")),
            debug=os.environ.get("KJL_DEBUG", "") == "1",
            database_url=os.environ.get(
                "KJL_DATABASE_URL", "sqlite:///kjl_studio.db"
            ),
            log_level=os.environ.get("KJL_LOG_LEVEL", "INFO").upper(),
        )
