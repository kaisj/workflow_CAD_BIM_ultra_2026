"""Entry point: `python -m app` from apps/backend."""

from __future__ import annotations

from app.core.config import Settings
from app.main import create_app

if __name__ == "__main__":
    settings = Settings.from_env()
    app = create_app(settings)
    app.run(host=settings.host, port=settings.port, debug=settings.debug)
