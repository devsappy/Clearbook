"""
Serverless & PostgreSQL DSN normalization tests for Vercel + Supabase deployments.
"""
from fastapi.testclient import TestClient

import app.db.session as db_session
from app.main import app, _mask_dsn_secrets


def test_normalize_pg_dsn_handles_unencoded_at_in_password():
    raw = "postgresql://postgres.ref:pass@word123@aws-1-ap-northeast-2.pooler.supabase.com:6543/postgres?sslmode=require"
    expected = "postgresql://postgres.ref:pass%40word123@aws-1-ap-northeast-2.pooler.supabase.com:6543/postgres?sslmode=require"
    assert db_session._normalize_pg_dsn(raw) == expected

    already_encoded = "postgresql://postgres.ref:pass%40word123@aws-1-ap-northeast-2.pooler.supabase.com:6543/postgres"
    assert db_session._normalize_pg_dsn(already_encoded) == already_encoded


def test_mask_dsn_secrets_redacts_password():
    leaked = "could not connect to postgresql://postgres.ref:my_secret@db.host:5432/postgres"
    masked = _mask_dsn_secrets(leaked)
    assert "my_secret" not in masked
    assert "postgresql://postgres.ref:***@" in masked


def test_degraded_lifespan_returns_health_and_503_json_instead_of_crashing(monkeypatch):
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.setenv("REQUIRE_SUPABASE", "true")
    for k in ("DATABASE_URL", "SUPABASE_DB_URL", "SUPABASE_POSTGRES_URL", "DB_FILE"):
        monkeypatch.delenv(k, raising=False)

    monkeypatch.setattr(db_session, "_pg_pool", None)
    monkeypatch.setattr(db_session, "_db_conn", None)
    monkeypatch.setattr(db_session, "_is_postgres", False)

    try:
        with TestClient(app) as client:
            h1 = client.get("/health")
            h2 = client.get("/api/health")
            assert h1.status_code == 200
            assert h2.status_code == 200
            assert h1.json()["db_connected"] is False
            assert h1.json()["status"] == "degraded"

            res = client.post("/api/auth/login", json={"email": "x@y.com", "password": "secret"})
            assert res.status_code == 503
            assert "DATABASE_URL" in res.json()["detail"]
    finally:
        db_session.open_db(":memory:")
