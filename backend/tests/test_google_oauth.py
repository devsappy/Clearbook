"""
Tests for Direct Google OAuth 2.0 + PKCE SSO flow (/api/auth/sso/google).
"""
from urllib.parse import urlparse, parse_qs
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.db.session import open_db, one, all as db_all
from app.domain.merchants import create_merchant, create_user, create_cash_account
from app.api import auth as auth_mod


client = TestClient(app)


@pytest.fixture(autouse=True)
def setup_oauth_test_db(monkeypatch):
    client.cookies.clear()
    open_db(":memory:")
    auth_mod._sso_limiter._buckets.clear()
    monkeypatch.delenv("GOOGLE_CLIENT_ID", raising=False)
    monkeypatch.delenv("GOOGLE_CLIENT_SECRET", raising=False)
    monkeypatch.delenv("GOOGLE_REDIRECT_URI", raising=False)


class _StubHttpResponse:
    def __init__(self, status_code: int, payload: dict):
        self.status_code = status_code
        self._payload = payload

    @property
    def is_success(self) -> bool:
        return 200 <= self.status_code < 300

    def json(self) -> dict:
        return self._payload


class _StubAsyncClient:
    captured_token_posts = []

    def __init__(self, token_payload=None, userinfo_payload=None, token_status=200, userinfo_status=200):
        self._token_payload = token_payload or {"access_token": "goog_access_tok_123"}
        self._userinfo_payload = userinfo_payload or {
            "sub": "google-sub-999",
            "email": "elena@example.com",
            "email_verified": True,
            "name": "Elena Vance",
        }
        self._token_status = token_status
        self._userinfo_status = userinfo_status

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return False

    async def post(self, url, data=None, headers=None):
        _StubAsyncClient.captured_token_posts.append({"url": url, "data": dict(data or {})})
        return _StubHttpResponse(self._token_status, self._token_payload)

    async def get(self, url, headers=None):
        return _StubHttpResponse(self._userinfo_status, self._userinfo_payload)


def test_providers_endpoint_and_unconfigured_redirect(monkeypatch):
    r0 = client.get("/api/auth/providers")
    assert r0.status_code == 200
    assert r0.json() == {"google": False, "apple": False}

    r_go = client.get("/api/auth/sso/google?mode=register", follow_redirects=False)
    assert r_go.status_code == 302
    loc = r_go.headers["location"]
    assert "/signup" in loc
    assert "auth_error=google_not_configured" in loc

    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-client-id.apps.googleusercontent.com")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "test-client-secret-xyz")
    r1 = client.get("/api/auth/providers")
    assert r1.status_code == 200
    assert r1.json() == {"google": True, "apple": False}


def test_google_sso_start_sets_pkce_and_trusted_origin(monkeypatch):
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-client-id.apps.googleusercontent.com")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "test-client-secret-xyz")

    r = client.get(
        "/api/auth/sso/google?mode=signin&next=//evil.attacker.com",
        headers={"x-forwarded-host": "localhost:3000", "x-forwarded-proto": "http"},
        follow_redirects=False,
    )
    assert r.status_code == 302
    loc = r.headers["location"]
    parsed = urlparse(loc)
    assert parsed.netloc == "accounts.google.com"
    qs = parse_qs(parsed.query)
    assert qs["client_id"] == ["test-client-id.apps.googleusercontent.com"]
    assert qs["redirect_uri"] == ["http://localhost:3000/api/auth/sso/google/callback"]
    assert qs["code_challenge_method"] == ["S256"]
    assert qs["scope"] == ["openid email profile"]
    assert auth_mod.GOOGLE_STATE_COOKIE in r.cookies

    # Untrusted X-Forwarded-Host must be ignored
    r_spoof = client.get(
        "/api/auth/sso/google",
        headers={"x-forwarded-host": "evil.attacker.com", "x-forwarded-proto": "https"},
        follow_redirects=False,
    )
    qs_spoof = parse_qs(urlparse(r_spoof.headers["location"]).query)
    assert "evil.attacker.com" not in qs_spoof["redirect_uri"][0]
    assert qs_spoof["redirect_uri"][0].endswith("://testserver/api/auth/sso/google/callback")


def test_google_callback_rejects_invalid_state_cancelled_or_unverified(monkeypatch):
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-client-id.apps.googleusercontent.com")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "test-client-secret-xyz")

    # Missing cookie / bad state
    r_bad = client.get("/api/auth/sso/google/callback?code=abc&state=tampered", follow_redirects=False)
    assert r_bad.status_code == 302
    assert "auth_error=google_state_invalid" in r_bad.headers["location"]
    assert "gm_session" not in r_bad.cookies

    # User cancelled at Google consent
    r_cancel = client.get("/api/auth/sso/google/callback?error=access_denied", follow_redirects=False)
    assert r_cancel.status_code == 302
    assert "auth_error=google_cancelled" in r_cancel.headers["location"]

    # Unverified email rejected
    r_start = client.get("/api/auth/sso/google", follow_redirects=False)
    state = parse_qs(urlparse(r_start.headers["location"]).query)["state"][0]
    monkeypatch.setattr(
        auth_mod.httpx,
        "AsyncClient",
        lambda **kwargs: _StubAsyncClient(
            userinfo_payload={"sub": "sub1", "email": "unv@example.com", "email_verified": False, "name": "Unv"}
        ),
    )
    client.cookies.set(auth_mod.GOOGLE_STATE_COOKIE, r_start.cookies[auth_mod.GOOGLE_STATE_COOKIE])
    r_unv = client.get(
        f"/api/auth/sso/google/callback?code=good_code&state={state}",
        follow_redirects=False,
    )
    assert r_unv.status_code == 302
    assert "auth_error=google_email_unverified" in r_unv.headers["location"]
    assert "gm_session" not in r_unv.cookies


def test_google_callback_creates_new_merchant_and_user_and_blocks_open_redirect(monkeypatch):
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-client-id.apps.googleusercontent.com")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "test-client-secret-xyz")
    _StubAsyncClient.captured_token_posts.clear()

    r_start = client.get("/api/auth/sso/google?mode=register&next=//evil.com", follow_redirects=False)
    state = parse_qs(urlparse(r_start.headers["location"]).query)["state"][0]

    monkeypatch.setattr(
        auth_mod.httpx,
        "AsyncClient",
        lambda **kwargs: _StubAsyncClient(
            userinfo_payload={
                "sub": "sub-new-77",
                "email": "FreshOwner@Gmail.com",
                "email_verified": True,
                "name": "Fresh Owner",
            }
        ),
    )
    client.cookies.set(auth_mod.GOOGLE_STATE_COOKIE, r_start.cookies[auth_mod.GOOGLE_STATE_COOKIE])
    r_cb = client.get(
        f"/api/auth/sso/google/callback?code=auth_code_99&state={state}",
        follow_redirects=False,
    )
    assert r_cb.status_code == 302
    assert r_cb.headers["location"] == "http://testserver/dashboard"
    assert "gm_session" in r_cb.cookies
    assert len(_StubAsyncClient.captured_token_posts) == 1
    assert _StubAsyncClient.captured_token_posts[0]["data"]["code_verifier"]

    u = one("SELECT * FROM users WHERE email = ?", "freshowner@gmail.com")
    assert u is not None
    assert u["role"] == "agency_owner"
    assert u["password_hash"] is None

    m = one("SELECT * FROM merchants WHERE id = ?", u["merchant_id"])
    assert m is not None and m["name"] == "Fresh Owner's Store"

    ca = one("SELECT * FROM cash_accounts WHERE merchant_id = ? AND is_default = TRUE", m["id"])
    assert ca is not None

    client.cookies.clear()
    client.cookies.set("gm_session", r_cb.cookies["gm_session"])
    me_res = client.get("/api/me")
    assert me_res.status_code == 200
    assert me_res.json()["user"]["email"] == "freshowner@gmail.com"


def test_google_callback_links_existing_user_without_creating_duplicate_merchant(monkeypatch):
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-client-id.apps.googleusercontent.com")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "test-client-secret-xyz")

    m_id = create_merchant({"name": "Chatterify"})
    create_cash_account(m_id, {"name": "Main Cash", "kind": "cash", "is_default": True, "opening_balance": 0}, actor="seed")
    uid = create_user(
        m_id,
        {"name": "Saptarshi", "email": "saph.6869@gmail.com", "password": "oldpassword", "role": "agency_owner"},
    )

    r_start = client.get("/api/auth/sso/google", follow_redirects=False)
    state = parse_qs(urlparse(r_start.headers["location"]).query)["state"][0]

    monkeypatch.setattr(
        auth_mod.httpx,
        "AsyncClient",
        lambda **kwargs: _StubAsyncClient(
            userinfo_payload={
                "sub": "sub-existing-11",
                "email": "saph.6869@gmail.com",
                "email_verified": True,
                "name": "Saptarshi Chattopadhyay",
            }
        ),
    )
    client.cookies.set(auth_mod.GOOGLE_STATE_COOKIE, r_start.cookies[auth_mod.GOOGLE_STATE_COOKIE])
    r_cb = client.get(
        f"/api/auth/sso/google/callback?code=code_ok&state={state}",
        follow_redirects=False,
    )
    assert r_cb.status_code == 302
    assert r_cb.headers["location"] == "http://testserver/dashboard"
    assert "gm_session" in r_cb.cookies

    merchants = db_all("SELECT id FROM merchants")
    assert len(merchants) == 1
    client.cookies.clear()
    client.cookies.set("gm_session", r_cb.cookies["gm_session"])
    me_res = client.get("/api/me")
    assert me_res.status_code == 200
    assert me_res.json()["user"]["id"] == uid
    assert me_res.json()["merchant"]["name"] == "Chatterify"
