import pytest

import db as dbmod
import seed
from fake_data import seed_fake_data
from app import create_app


@pytest.fixture
def app(tmp_path):
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "test.db"), "SECRET_KEY": "test-key"})
    with app.app_context():
        dbmod.init_db()
        seed_fake_data(dbmod.get_db())
        seed.create_admin(dbmod.get_db(), "admin", "secret123")
    return app


@pytest.fixture
def client(app):
    return app.test_client()


@pytest.fixture
def admin(client):
    r = client.post("/api/auth/login", json={"username": "admin", "password": "secret123"})
    assert r.status_code == 200
    return client
