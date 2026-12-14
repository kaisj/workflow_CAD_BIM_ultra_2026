import os
import sys
import tempfile

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import pytest
from app.core.config import Settings
from app.main import create_app


@pytest.fixture()
def app(tmp_path):
    settings = Settings(
        database_url=f"sqlite:///{tmp_path / 'test.db'}", log_level="WARNING"
    )
    return create_app(settings)


@pytest.fixture()
def client(app):
    return app.test_client()
