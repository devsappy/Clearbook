"""
Tests for Universal Integrations Registry, Connect/Test/Sync/Disconnect lifecycle,
secret encryption & masking, role authorization, SSRF validation, and inbound webhooks.
"""
import hashlib
import hmac
import json
import time
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.db.session import open_db, one
from app.domain.merchants import create_merchant, create_user, get_settings
from app.domain.products import upsert_product
from app.domain.entries import record_purchase, save_rate
from app.domain.orders import create_order, get_order
from app.lib.dates import reset_clock, today

client = TestClient(app)


@pytest.fixture(autouse=True)
def setup_db():
    open_db(":memory:")
    reset_clock()


def _setup_users(role: str = "agency_owner"):
    m_id = create_merchant({"name": "Global Store Co", "currency": "USD"})
    create_user(m_id, {
        "name": "Owner User",
        "email": "owner@global.test",
        "role": "agency_owner",
        "password": "password123",
    })
    create_user(m_id, {
        "name": "Accountant User",
        "email": "acc@global.test",
        "role": "accountant",
        "password": "password123",
    })
    email = "owner@global.test" if role == "agency_owner" else "acc@global.test"
    res = client.post("/api/auth/login", json={"email": email, "password": "password123"})
    assert res.status_code == 200
    return m_id


def test_universal_catalog_and_overview_expose_global_connectors():
    _setup_users("agency_owner")

    cat_res = client.get("/api/integrations/universal/catalog")
    assert cat_res.status_code == 200, cat_res.text
    cat = cat_res.json()
    keys = {c["key"] for c in cat["connectors"]}
    for expected in (
        "amazon", "ebay", "etsy", "tiktok_shop", "bigcommerce", "magento", "squarespace",
        "stripe", "paypal", "square", "razorpay", "wise", "payoneer", "adyen", "sslcommerz",
        "dhl", "fedex", "ups", "usps", "easypost", "shippo",
        "google_ads", "tiktok_ads", "snapchat_ads",
        "quickbooks", "xero", "whatsapp_cloud", "slack", "zapier_webhook",
    ):
        assert expected in keys, f"Missing universal connector {expected}"

    ov = client.get("/api/integrations/overview").json()
    ov_keys = {c["key"] for c in ov["cards"]}
    assert "shopify" in ov_keys
    assert "pathao" in ov_keys
    assert "stripe" in ov_keys
    assert "amazon" in ov_keys
    assert "dhl" in ov_keys
    assert "quickbooks" in ov_keys


def test_accountant_blocked_from_universal_mutations():
    _setup_users("accountant")
    assert client.post("/api/integrations/universal/stripe/connect", json={"values": {"secret_key": "sk_test_1"}}).status_code == 403
    assert client.post("/api/integrations/universal/stripe/sync", json={}).status_code == 403
    assert client.post("/api/integrations/universal/stripe/test", json={}).status_code == 403
    assert client.post("/api/integrations/universal/stripe/disconnect", json={}).status_code == 403


def test_stripe_secret_encryption_masking_and_signed_webhook():
    m_id = _setup_users("agency_owner")

    res = client.post("/api/integrations/universal/stripe/connect", json={
        "auto_create_account": True,
        "values": {
            "account_id": "acct_1GlobalTest",
            "publishable_key": "pk_live_abc",
            "secret_key": "sk_live_supersecret_999",
            "webhook_secret": "whsec_stripe_secret_123",
            "settlement_currency": "USD",
        },
    })
    assert res.status_code == 200, res.text
    assert res.json()["created_account"] == "Stripe Payouts"

    # Secrets must be encrypted in settings and masked in API responses
    raw_cfg = get_settings(m_id)["integrations"]["universal"]["stripe"]
    assert raw_cfg["secret_key"].startswith("enc:v1:")
    assert raw_cfg["webhook_secret"].startswith("enc:v1:")

    hub_text = json.dumps(client.get("/api/integrations").json())
    assert "sk_live_supersecret_999" not in hub_text
    assert "whsec_stripe_secret_123" not in hub_text

    # Re-saving non-secret field preserves existing secret_key
    res2 = client.post("/api/integrations/universal/stripe/connect", json={
        "values": {"account_id": "acct_1GlobalTest", "settlement_currency": "EUR"}
    })
    assert res2.status_code == 200
    assert res2.json()["connector"]["has_secrets"]["secret_key"] is True
    assert res2.json()["connector"]["values"]["settlement_currency"] == "EUR"

    # Verify Stripe webhook signature enforcement (t=...,v1=...)
    payload_bytes = json.dumps({"id": "evt_1", "type": "payout.paid"}).encode("utf-8")
    assert client.post(
        f"/webhooks/universal/stripe?merchant_id={m_id}",
        content=payload_bytes,
        headers={"Content-Type": "application/json"},
    ).status_code == 401

    ts = str(int(time.time()))
    sig = hmac.new(b"whsec_stripe_secret_123", f"{ts}.".encode("utf-8") + payload_bytes, hashlib.sha256).hexdigest()
    ok_wh = client.post(
        f"/webhooks/universal/stripe?merchant_id={m_id}",
        content=payload_bytes,
        headers={
            "Content-Type": "application/json",
            "Stripe-Signature": f"t={ts},v1={sig}",
            "X-Webhook-Id": "stripe-evt-1",
        },
    )
    assert ok_wh.status_code == 200, ok_wh.text
    assert ok_wh.json()["handled"] if "handled" in ok_wh.json() else ok_wh.json()["received"] is True

    # Replay / duplicate delivery id returns duplicate: True
    dup_wh = client.post(
        f"/webhooks/universal/stripe?merchant_id={m_id}",
        content=payload_bytes,
        headers={
            "Content-Type": "application/json",
            "Stripe-Signature": f"t={ts},v1={sig}",
            "X-Webhook-Id": "stripe-evt-1",
        },
    )
    assert dup_wh.status_code == 200
    assert dup_wh.json()["duplicate"] is True


def test_amazon_order_webhook_dhl_tracking_webhook_and_quickbooks_export():
    m_id = _setup_users("agency_owner")

    # SSRF guard blocks localhost URLs
    assert client.post("/api/integrations/universal/slack/connect", json={
        "values": {"channel_name": "#alerts", "webhook_url": "http://127.0.0.1:9000/hook"}
    }).status_code == 400

    # Connect Amazon + DHL + Google Ads + QuickBooks
    assert client.post("/api/integrations/universal/amazon/connect", json={
        "values": {
            "seller_id": "AMZ-MERCH-1",
            "lwa_client_id": "amzn1.client",
            "lwa_client_secret": "amzn_secret",
            "webhook_secret": "amz_wh_secret",
        }
    }).status_code == 200

    assert client.post("/api/integrations/universal/dhl/connect", json={
        "values": {
            "account_number": "950011223",
            "api_key": "dhl_key_1",
            "api_secret": "dhl_sec_1",
            "webhook_secret": "dhl_wh_secret",
        }
    }).status_code == 200

    # Seed product and send Amazon signed order webhook
    p_id = upsert_product(m_id, {"name": "Global Backpack", "sku": "AMZ-BAG-01", "selling_price": 8000}, {"source": "manual", "actor": "test"})
    record_purchase(m_id, {"product_id": p_id, "qty": 5, "unit_cost": 4000, "paid_via": "cash"}, {"source": "manual", "actor": "test"})

    amz_payload = {
        "external_id": "AMZ-ORD-7788",
        "customer_name": "Claire Bennett",
        "customer_phone": "+14155550199",
        "address": "Seattle, WA",
        "courier": "dhl",
        "consignment_id": "DHL-AWB-5544",
        "items": [{"sku": "AMZ-BAG-01", "name": "Global Backpack", "qty": 1, "unit_price": 8000}],
    }
    assert client.post(
        f"/webhooks/universal/amazon?merchant_id={m_id}",
        json=amz_payload,
        headers={"X-Webhook-Secret": "amz_wh_secret"},
    ).status_code == 200

    amz_order = one("SELECT * FROM orders WHERE merchant_id = ? AND source = 'amazon'", m_id)
    assert amz_order is not None
    assert amz_order["external_id"] == "AMZ-ORD-7788"

    # DHL webhook marks the shipment delivered (triggers double-entry sale journal!)
    dhl_wh = client.post(
        f"/webhooks/universal/dhl?merchant_id={m_id}",
        json={"tracking_number": "DHL-AWB-5544", "status": "delivered"},
        headers={"X-Webhook-Secret": "dhl_wh_secret"},
    )
    assert dhl_wh.status_code == 200, dhl_wh.text
    assert get_order(m_id, amz_order["id"])["status"] == "delivered"

    # Sync Amazon & DHL
    assert client.post("/api/integrations/universal/amazon/sync", json={}).status_code == 200
    assert client.post("/api/integrations/universal/dhl/sync", json={}).status_code == 200

    # Connect Google Ads & sync USD spend
    assert client.post("/api/integrations/universal/google_ads/connect", json={
        "values": {"customer_id": "123-456-7890", "developer_token": "gads_dev_1", "currency": "USD"}
    }).status_code == 200
    save_rate(m_id, "USD", today(), "1.0", {"source": "manual", "actor": "test"})
    g_sync = client.post("/api/integrations/universal/google_ads/sync", json={"spend_amount": 45.0, "currency": "USD", "rate": 1.0})
    assert g_sync.status_code == 200

    # Connect QuickBooks & verify balanced journal export
    assert client.post("/api/integrations/universal/quickbooks/connect", json={
        "values": {"realm_id": "91303500", "client_id": "qbo_cid", "client_secret": "qbo_csec"}
    }).status_code == 200
    qb_sync = client.post("/api/integrations/universal/quickbooks/sync", json={})
    assert qb_sync.status_code == 200
    assert qb_sync.json()["details"]["balanced"] is True

    exp = client.get("/api/integrations/universal/quickbooks/export").json()
    assert exp["lines_count"] > 0

    # Disconnect works cleanly via both endpoints
    assert client.post("/api/integrations/universal/dhl/disconnect", json={}).status_code == 200
    assert client.post("/api/integrations/disconnect", json={"type": "amazon"}).status_code == 200
    assert get_settings(m_id)["integrations"]["universal"]["amazon"]["connected"] is False
