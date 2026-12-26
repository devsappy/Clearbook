"""
Tests for Clearbook Pay Self-Hosted Payment Gateway:
- Admin live gateway configuration via system_config (secret-safe)
- Merchant checkout session creation, NPCI UPI deep links, & USD->INR conversion
- Scoped HMAC checkout token verification for /pay
- Proof / UTR submission & cross-tenant duplicate-UTR fraud prevention
- Super Admin 1-click Approve / Reject & multi-tier order_limit preservation
- Automated HMAC-SHA256 webhook settlement (/webhooks/clearpay) + replay dedupe
"""
import hashlib
import hmac
import json
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi.testclient import TestClient

from app.api import billing as billing_mod
from app.db.session import one, open_db
from app.domain.merchants import create_merchant, create_user, get_merchant, get_settings
from app.main import app

client = TestClient(app)


@pytest.fixture(autouse=True)
def setup_self_hosted_db(monkeypatch):
    client.cookies.clear()
    open_db(":memory:")
    billing_mod._order_limiter._buckets.clear()
    billing_mod._verify_limiter._buckets.clear()
    for var in (
        "CLEARBOOK_PAY_UPI_ID",
        "CLEARBOOK_PAY_PAYEE_NAME",
        "CLEARBOOK_PAY_BANK_NAME",
        "CLEARBOOK_PAY_BANK_ACCOUNT",
        "CLEARBOOK_PAY_BANK_IFSC",
        "CLEARBOOK_PAY_WALLET_LABEL",
        "CLEARBOOK_PAY_WALLET_NUMBER",
        "CLEARBOOK_PAY_WEBHOOK_SECRET",
        "CLEARBOOK_PAY_SESSION_SECRET",
    ):
        monkeypatch.delenv(var, raising=False)


def _seed_merchant_and_users(email="owner@clearpay.test", name="Clearpay Store"):
    m_id = create_merchant({"name": name, "currency": "USD"})
    create_user(m_id, {
        "name": "Store Owner",
        "email": email,
        "role": "agency_owner",
        "password": "password123",
    })
    create_user(m_id, {
        "name": "Platform Admin",
        "email": f"admin_{email}",
        "role": "super_admin",
        "password": "password123",
    })
    return m_id


def _login(email: str):
    res = client.post("/api/auth/login", json={"email": email, "password": "password123"})
    assert res.status_code == 200


def test_self_hosted_gateway_config_and_secret_safety():
    _seed_merchant_and_users()

    # Owner cannot modify admin gateway config
    _login("owner@clearpay.test")
    assert client.put("/api/admin/billing/self-hosted-config", json={"upi_id": "bad@upi"}).status_code == 403

    # Initially unconfigured -> create-session fails cleanly with 503
    plans0 = client.get("/api/billing/plans")
    assert plans0.status_code == 200
    assert plans0.json()["self_hosted_gateway"]["enabled"] is False
    assert (
        client.post(
            "/api/billing/self-hosted/create-session",
            json={"plan_id": "pro", "billing_interval": "monthly", "tier_index": 0, "currency": "INR"},
        ).status_code
        == 503
    )

    # Super Admin configures UPI, Bank details, and Webhook Secret live
    _login("admin_owner@clearpay.test")
    cfg_res = client.put(
        "/api/admin/billing/self-hosted-config",
        json={
            "enabled": True,
            "upi_id": "clearbook@okicici",
            "payee_name": "Clearbook Technologies",
            "bank_name": "HDFC Bank",
            "bank_account": "50200099887766",
            "bank_ifsc": "HDFC0000123",
            "webhook_secret": "cp_super_secret_key_999",
        },
    )
    assert cfg_res.status_code == 200
    gw = cfg_res.json()["self_hosted_gateway"]
    assert gw["enabled"] is True
    assert gw["upi_id"] == "clearbook@okicici"
    assert gw["webhook_secret_configured"] is True
    assert "cp_super_secret_key_999" not in cfg_res.text

    # Merchant GET /api/billing/plans sees live public config without webhook secret
    _login("owner@clearpay.test")
    plans1 = client.get("/api/billing/plans")
    assert plans1.status_code == 200
    assert "cp_super_secret_key_999" not in plans1.text
    pub_gw = plans1.json()["self_hosted_gateway"]
    assert pub_gw["enabled"] is True
    assert pub_gw["supports_upi"] is True
    assert pub_gw["supports_bank"] is True


def test_self_hosted_checkout_utr_duplicate_guard_and_admin_approval():
    m1 = _seed_merchant_and_users("owner1@clearpay.test", "Tenant One")
    _seed_merchant_and_users("owner2@clearpay.test", "Tenant Two")

    # Configure gateway as admin
    _login("admin_owner1@clearpay.test")
    assert (
        client.put(
            "/api/admin/billing/self-hosted-config",
            json={"enabled": True, "upi_id": "pay@clearbook", "payee_name": "Clearbook Ops"},
        ).status_code
        == 200
    )

    # Tenant 1 creates a yearly Max (80k orders, tier_index=2) session in USD
    _login("owner1@clearpay.test")
    sess_res = client.post(
        "/api/billing/self-hosted/create-session",
        json={"plan_id": "max", "billing_interval": "yearly", "tier_index": 2, "currency": "USD"},
    )
    assert sess_res.status_code == 200
    sess = sess_res.json()
    inv_id = sess["invoice_id"]
    token = sess["session_token"]
    assert sess["ref_code"] == f"CBPAY-{inv_id}"
    assert sess["order_limit"] == 80000
    assert sess["currency"] == "USD"
    assert sess["upi_uri"].startswith("upi://pay?")
    parsed_q = parse_qs(urlparse(sess["upi_uri"]).query)
    assert parsed_q["pa"][0] == "pay@clearbook"
    assert parsed_q["cu"][0] == "INR"
    assert parsed_q["tr"][0] == f"CBPAY-{inv_id}"

    # Clear cookies so public /pay session access is tested without logged-in user
    client.cookies.clear()
    pub_get = client.get(f"/api/billing/self-hosted/session?invoice_id={inv_id}&token={token}")
    assert pub_get.status_code == 200
    assert pub_get.json()["ref_code"] == f"CBPAY-{inv_id}"

    # Tampered token rejected
    bad_get = client.get(f"/api/billing/self-hosted/session?invoice_id={inv_id}&token={token[:-4]}0000")
    assert bad_get.status_code == 403

    # Invalid short UTR rejected
    short_utr = client.post(
        "/api/billing/self-hosted/submit-proof",
        json={"invoice_id": inv_id, "token": token, "rail": "upi", "utr": "123"},
    )
    assert short_utr.status_code == 400

    # Valid UTR saved cleanly
    ok_utr = client.post(
        "/api/billing/self-hosted/submit-proof",
        json={
            "invoice_id": inv_id,
            "token": token,
            "rail": "upi",
            "utr": "426918472910",
            "payer_name": "Rafid Hasan",
        },
    )
    assert ok_utr.status_code == 200
    assert ok_utr.json()["proof_submitted"] is True
    assert ok_utr.json()["submitted_utr"] == "426918472910"

    # Tenant 2 tries reusing the exact same UTR on a new invoice -> 409 Conflict
    _login("owner2@clearpay.test")
    sess2 = client.post(
        "/api/billing/self-hosted/create-session",
        json={"plan_id": "basic", "billing_interval": "monthly", "tier_index": 0, "currency": "INR"},
    ).json()
    dup_res = client.post(
        "/api/billing/self-hosted/submit-proof",
        json={
            "invoice_id": sess2["invoice_id"],
            "token": sess2["session_token"],
            "rail": "upi",
            "utr": "426918472910",
        },
    )
    assert dup_res.status_code == 409

    # Super Admin sees invoice in pending_self_hosted and approves it
    _login("admin_owner1@clearpay.test")
    adm_b = client.get("/api/admin/billing")
    assert adm_b.status_code == 200
    pending_ids = [item["invoice_id"] for item in adm_b.json()["pending_self_hosted"]]
    assert inv_id in pending_ids

    app_res = client.post(f"/api/admin/billing/self-hosted/{inv_id}/approve")
    assert app_res.status_code == 200
    assert app_res.json()["plan_id"] == "max"
    assert app_res.json()["order_limit"] == 80000

    # Merchant 1 upgraded with preserved 80k tier limit
    m1_row = get_merchant(m1)
    assert m1_row["plan"] == "max"
    assert int(m1_row["order_limit"]) == 80000
    m1_sub = get_settings(m1).get("subscription") or {}
    assert m1_sub["plan"] == "max"
    assert m1_sub["payment_reference"] == "426918472910"

    # Cannot approve->reject already paid invoice
    assert client.post(f"/api/admin/billing/self-hosted/{inv_id}/reject", json={"reason": "test"}).status_code == 400

    # Rejecting unpaid tenant 2 invoice marks it failed cleanly
    rej2 = client.post(f"/api/admin/billing/self-hosted/{sess2['invoice_id']}/reject", json={"reason": "Mismatch"})
    assert rej2.status_code == 200
    inv2_db = one("SELECT status FROM billing_invoices WHERE id = ?", sess2["invoice_id"])
    assert inv2_db["status"] == "failed"


def test_clearpay_webhook_auto_settlement_and_replay_dedupe():
    m_id = _seed_merchant_and_users("hook@clearpay.test", "Webhook Store")
    _login("admin_hook@clearpay.test")
    webhook_secret = "whsec_clearpay_test_777"
    assert (
        client.put(
            "/api/admin/billing/self-hosted-config",
            json={
                "enabled": True,
                "upi_id": "clearbook@hdfcbank",
                "webhook_secret": webhook_secret,
            },
        ).status_code
        == 200
    )

    _login("hook@clearpay.test")
    sess = client.post(
        "/api/billing/self-hosted/create-session",
        json={"plan_id": "business", "billing_interval": "monthly", "tier_index": 2, "currency": "INR"},
    ).json()
    ref_code = sess["ref_code"]

    # Bad signature -> 401
    bad_body = json.dumps({"event": "payment.captured", "ref_code": ref_code, "utr": "HDFC99887766"}).encode("utf-8")
    assert (
        client.post(
            "/webhooks/clearpay",
            content=bad_body,
            headers={"Content-Type": "application/json", "X-Clearpay-Signature": "deadbeef"},
        ).status_code
        == 401
    )

    # Underpaid amount -> 400
    low_body = json.dumps({
        "event": "payment.captured",
        "ref_code": ref_code,
        "utr": "HDFC99887766",
        "amount_minor": 100,
    }).encode("utf-8")
    low_sig = "sha256=" + hmac.new(webhook_secret.encode("utf-8"), low_body, hashlib.sha256).hexdigest()
    assert (
        client.post(
            "/webhooks/clearpay",
            content=low_body,
            headers={"Content-Type": "application/json", "X-Clearpay-Signature": low_sig, "X-Clearpay-Event-Id": "evt_low"},
        ).status_code
        == 400
    )

    # Valid settlement webhook activates Business 80k tier
    ok_body = json.dumps({
        "event": "payment.captured",
        "ref_code": ref_code,
        "utr": "HDFC99887766",
        "rail": "UPI",
        "amount_minor": sess["amount_minor"],
    }).encode("utf-8")
    ok_sig = "sha256=" + hmac.new(webhook_secret.encode("utf-8"), ok_body, hashlib.sha256).hexdigest()
    wh_headers = {
        "Content-Type": "application/json",
        "X-Clearpay-Signature": ok_sig,
        "X-Clearpay-Event-Id": "evt_cp_001",
    }
    w1 = client.post("/webhooks/clearpay", content=ok_body, headers=wh_headers)
    assert w1.status_code == 200
    assert w1.json()["plan_id"] == "business"
    assert w1.json()["order_limit"] == 80000

    # Merchant upgraded cleanly
    m_row = get_merchant(m_id)
    assert m_row["plan"] == "business"
    assert int(m_row["order_limit"]) == 80000

    # Replay delivery deduplicated cleanly
    w2 = client.post("/webhooks/clearpay", content=ok_body, headers=wh_headers)
    assert w2.status_code == 200
    assert w2.json()["duplicate"] is True
