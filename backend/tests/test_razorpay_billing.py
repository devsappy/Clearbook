"""
Tests for Clearbook SaaS Razorpay Billing (plan catalog, server-side order creation,
HMAC signature + Razorpay payment verification, invoices, and webhooks).
"""
import hashlib
import hmac
import json
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.db.session import open_db, one
from app.domain.merchants import create_merchant, create_user, get_merchant, get_settings
from app.api import billing as billing_mod

client = TestClient(app)


@pytest.fixture(autouse=True)
def setup_billing_db(monkeypatch):
    client.cookies.clear()
    open_db(":memory:")
    billing_mod._order_limiter._buckets.clear()
    billing_mod._verify_limiter._buckets.clear()
    monkeypatch.delenv("RAZORPAY_KEY_ID", raising=False)
    monkeypatch.delenv("RAZORPAY_KEY_SECRET", raising=False)
    monkeypatch.delenv("RAZORPAY_WEBHOOK_SECRET", raising=False)


def _create_logged_in_owner(email: str = "owner@rzp.test", store_name: str = "Razorpay Store"):
    m_id = create_merchant({"name": store_name, "currency": "USD"})
    create_user(m_id, {
        "name": "Owner User",
        "email": email,
        "role": "agency_owner",
        "password": "password123",
    })
    create_user(m_id, {
        "name": "Accountant User",
        "email": f"acc_{email}",
        "role": "accountant",
        "password": "password123",
    })
    res = client.post("/api/auth/login", json={"email": email, "password": "password123"})
    assert res.status_code == 200
    return m_id


class _StubHttpResponse:
    def __init__(self, status_code: int, payload: dict):
        self.status_code = status_code
        self._payload = payload

    @property
    def is_success(self) -> bool:
        return 200 <= self.status_code < 300

    def json(self) -> dict:
        return self._payload


class _StubRazorpayClient:
    captured_posts = []

    def __init__(self, order_id="order_RzpTest123", payment_payload=None):
        self._order_id = order_id
        self._payment_payload = payment_payload

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return False

    async def post(self, url, auth=None, json=None, headers=None):
        _StubRazorpayClient.captured_posts.append({"url": url, "json": dict(json or {})})
        if url.endswith("/orders"):
            return _StubHttpResponse(200, {"id": self._order_id, "amount": (json or {}).get("amount"), "currency": (json or {}).get("currency")})
        return _StubHttpResponse(200, self._payment_payload or {})

    async def get(self, url, auth=None, headers=None):
        return _StubHttpResponse(200, self._payment_payload or {})


def test_billing_plans_rbac_and_secret_safety(monkeypatch):
    _create_logged_in_owner()

    # Accountant denied from billing mutations/catalog
    assert client.post("/api/auth/login", json={"email": "acc_owner@rzp.test", "password": "password123"}).status_code == 200
    assert client.get("/api/billing/plans").status_code == 403

    # Owner gets catalog; key_secret never leaked
    assert client.post("/api/auth/login", json={"email": "owner@rzp.test", "password": "password123"}).status_code == 200
    r0 = client.get("/api/billing/plans")
    assert r0.status_code == 200
    assert r0.json()["razorpay_configured"] is False
    assert len(r0.json()["plans"]) == 4

    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_Key123")
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", "rzp_super_secret_999")
    r1 = client.get("/api/billing/plans")
    assert r1.status_code == 200
    assert r1.json()["razorpay_configured"] is True
    assert r1.json()["razorpay_key_id"] == "rzp_test_Key123"
    assert "rzp_super_secret_999" not in json.dumps(r1.json())


def test_razorpay_create_order_verify_and_upgrade_plan(monkeypatch):
    m_id = _create_logged_in_owner()

    # 503 when keys missing
    r_unconf = client.post("/api/billing/razorpay/create-order", json={"plan_id": "pro", "billing_interval": "monthly", "currency": "INR"})
    assert r_unconf.status_code == 503

    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_Key123")
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", "rzp_super_secret_999")
    monkeypatch.setenv("RAZORPAY_USD_INR_RATE", "85")
    _StubRazorpayClient.captured_posts.clear()

    # Free plan rejected
    assert client.post("/api/billing/razorpay/create-order", json={"plan_id": "free"}).status_code == 400

    monkeypatch.setattr(
        billing_mod.httpx,
        "AsyncClient",
        lambda **kwargs: _StubRazorpayClient(order_id="order_ProYearly001"),
    )
    # Pro yearly: $21/mo * 12 = $252 * 85 INR = 21,420 INR -> 2,142,000 paise
    r_ord = client.post(
        "/api/billing/razorpay/create-order",
        json={"plan_id": "pro", "billing_interval": "yearly", "tier_index": 0, "currency": "INR"},
    )
    assert r_ord.status_code == 200, r_ord.text
    ord_data = r_ord.json()
    assert ord_data["order_id"] == "order_ProYearly001"
    assert ord_data["amount_minor"] == 2142000
    assert ord_data["currency"] == "INR"
    invoice_id = ord_data["invoice_id"]

    # Invalid signature rejected
    r_bad_sig = client.post(
        "/api/billing/razorpay/verify",
        json={
            "razorpay_order_id": "order_ProYearly001",
            "razorpay_payment_id": "pay_Test001",
            "razorpay_signature": "bad_sig_hex",
            "invoice_id": invoice_id,
        },
    )
    assert r_bad_sig.status_code == 400

    # Valid signature + captured payment verification upgrades merchant cleanly
    sig = hmac.new(
        b"rzp_super_secret_999",
        b"order_ProYearly001|pay_Test001",
        hashlib.sha256,
    ).hexdigest()

    monkeypatch.setattr(
        billing_mod.httpx,
        "AsyncClient",
        lambda **kwargs: _StubRazorpayClient(
            payment_payload={
                "id": "pay_Test001",
                "order_id": "order_ProYearly001",
                "amount": 2142000,
                "currency": "INR",
                "status": "captured",
                "method": "upi",
                "notes": {"billing_interval": "yearly", "order_limit": "20000"},
            }
        ),
    )
    r_ver = client.post(
        "/api/billing/razorpay/verify",
        json={
            "razorpay_order_id": "order_ProYearly001",
            "razorpay_payment_id": "pay_Test001",
            "razorpay_signature": sig,
            "invoice_id": invoice_id,
        },
    )
    assert r_ver.status_code == 200, r_ver.text
    assert r_ver.json()["plan_id"] == "pro"
    assert r_ver.json()["order_limit"] == 20000

    m = get_merchant(m_id)
    assert m["plan"] == "pro"
    assert m["order_limit"] == 20000
    assert get_settings(m_id)["subscription"]["payment_method"] == "Razorpay · UPI"

    inv = one("SELECT * FROM billing_invoices WHERE id = ?", invoice_id)
    assert inv["status"] == "paid"
    assert "pay_Test001" in inv["payment_details"]

    # Another merchant cannot verify merchant 1's invoice
    _create_logged_in_owner(email="other@rzp.test", store_name="Other Store")
    r_cross = client.post(
        "/api/billing/razorpay/verify",
        json={
            "razorpay_order_id": "order_ProYearly001",
            "razorpay_payment_id": "pay_Test001",
            "razorpay_signature": sig,
            "invoice_id": invoice_id,
        },
    )
    assert r_cross.status_code == 404


def test_razorpay_webhooks_verify_x_razorpay_signature_and_reconcile(monkeypatch):
    m_id = _create_logged_in_owner()
    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_Key123")
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", "rzp_super_secret_999")
    monkeypatch.setenv("RAZORPAY_WEBHOOK_SECRET", "rzp_wh_secret_abc")

    # 1. Create pending Max Tier 2 USD order ($135/mo = 13500 cents, 80,000 orders)
    monkeypatch.setattr(
        billing_mod.httpx,
        "AsyncClient",
        lambda **kwargs: _StubRazorpayClient(order_id="order_MaxWebhook99"),
    )
    r_ord = client.post(
        "/api/billing/razorpay/create-order",
        json={"plan_id": "max", "billing_interval": "monthly", "tier_index": 2, "currency": "USD"},
    )
    assert r_ord.status_code == 200
    inv_id = r_ord.json()["invoice_id"]

    # Unsigned webhook rejected
    wh_payload = json.dumps({
        "event": "payment.captured",
        "payload": {
            "payment": {
                "entity": {
                    "id": "pay_HookCap99",
                    "order_id": "order_MaxWebhook99",
                    "method": "card",
                    "notes": {
                        "merchant_id": str(m_id),
                        "invoice_id": str(inv_id),
                        "billing_interval": "monthly",
                        "order_limit": "80000",
                    },
                }
            }
        },
    }).encode("utf-8")
    assert client.post("/webhooks/razorpay", content=wh_payload, headers={"Content-Type": "application/json"}).status_code == 401

    # Valid X-Razorpay-Signature reconciles plan upgrade idempotently
    wh_sig = hmac.new(b"rzp_wh_secret_abc", wh_payload, hashlib.sha256).hexdigest()
    r_wh = client.post(
        "/webhooks/razorpay",
        content=wh_payload,
        headers={
            "Content-Type": "application/json",
            "X-Razorpay-Signature": wh_sig,
            "X-Razorpay-Event-Id": "evt_rzp_1001",
        },
    )
    assert r_wh.status_code == 200, r_wh.text
    assert r_wh.json()["plan_id"] == "max"
    assert get_merchant(m_id)["order_limit"] == 80000
    assert one("SELECT status FROM billing_invoices WHERE id = ?", inv_id)["status"] == "paid"

    # Replay same X-Razorpay-Event-Id returns duplicate: True
    r_dup = client.post(
        "/webhooks/razorpay",
        content=wh_payload,
        headers={
            "Content-Type": "application/json",
            "X-Razorpay-Signature": wh_sig,
            "X-Razorpay-Event-Id": "evt_rzp_1001",
        },
    )
    assert r_dup.status_code == 200
    assert r_dup.json()["duplicate"] is True

    # Universal Razorpay gateway webhook also enforces X-Razorpay-Signature cleanly
    assert client.post(
        "/api/integrations/universal/razorpay/connect",
        json={"values": {"key_id": "rzp_live_1", "key_secret": "rzp_sec_1", "webhook_secret": "uni_rzp_wh_1"}},
    ).status_code == 200

    uni_bytes = json.dumps({"event": "settlement.processed"}).encode("utf-8")
    assert client.post(f"/webhooks/universal/razorpay?merchant_id={m_id}", content=uni_bytes).status_code == 401
    uni_sig = hmac.new(b"uni_rzp_wh_1", uni_bytes, hashlib.sha256).hexdigest()
    r_uni = client.post(
        f"/webhooks/universal/razorpay?merchant_id={m_id}",
        content=uni_bytes,
        headers={"Content-Type": "application/json", "X-Razorpay-Signature": uni_sig},
    )
    assert r_uni.status_code == 200
    assert r_uni.json()["received"] is True
