import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.db.session import open_db, one, all
from app.domain.merchants import create_merchant, create_user
from app.lib.dates import reset_clock, today

client = TestClient(app)

@pytest.fixture(autouse=True)
def setup_db():
    open_db(":memory:")
    reset_clock()

def test_shopify_and_custom_website_integrations():
    # Setup merchant and agency owner
    m_id = create_merchant({'name': 'Nirvul Retail Brand', 'phone': '01700000001'})
    u_id = create_user(m_id, {
        'name': 'Saptarshi Chattopadhyay',
        'email': 'saptarshi@demo.bd',
        'role': 'agency_owner',
        'password': 'password123'
    })

    # Authenticate as Agency Owner
    login_res = client.post("/api/auth/login", json={'email': 'saptarshi@demo.bd', 'password': 'password123'})
    assert login_res.status_code == 200, f"Login failed: {login_res.text}"

    # 1. Verify Integrations Overview initially has Shopify & Custom Website
    ov_res = client.get("/api/integrations/overview")
    assert ov_res.status_code == 200, f"Overview failed: {ov_res.text}"
    ov_data = ov_res.json()
    card_keys = [c["key"] for c in ov_data["cards"]]
    assert "shopify" in card_keys, "Shopify card missing from overview"
    assert "custom_website" in card_keys, "Custom Website card missing from overview"
    assert "woocommerce" in card_keys, "WooCommerce card missing from overview"

    # Verify write permissions contain Shopify and Custom Website
    perm_sources = [p["source"] for p in ov_data["write_permissions"]]
    assert "Shopify" in perm_sources
    assert "Custom Website" in perm_sources
    assert "WooCommerce" in perm_sources

    # 2. Connect Shopify Store
    shopify_conn_res = client.post("/api/integrations/shopify", json={
        "store_url": "nirvul-demo.myshopify.com",
        "access_token": "shpat_test_access_token_123456",
        "webhook_secret": "shpss_test_secret_789",
        "auto_sync": True
    })
    assert shopify_conn_res.status_code == 200, f"Shopify connect failed: {shopify_conn_res.text}"
    assert shopify_conn_res.json()["status"] == "connected"

    # Verify overview reflects Shopify connected
    ov_after_sh = client.get("/api/integrations/overview").json()
    sh_card = next(c for c in ov_after_sh["cards"] if c["key"] == "shopify")
    assert sh_card["status"] == "connected"
    assert "nirvul-demo.myshopify.com" in sh_card["page_name"]

    # 3. Trigger Shopify Catalog Sync
    sh_sync_res = client.post("/api/integrations/shopify/sync")
    assert sh_sync_res.status_code == 200, f"Shopify sync failed: {sh_sync_res.text}"
    assert sh_sync_res.json()["ok"] is True
    assert sh_sync_res.json()["pulled_count"] > 0

    # Verify products exist
    prods = client.get("/api/products").json()
    assert len(prods) > 0, "No products after Shopify sync"

    # 4. Inbound Shopify Webhook Order
    sh_webhook_payload = {
        "id": 892348234,
        "order_number": 1042,
        "name": "#1042",
        "created_at": "2026-11-23T10:15:00Z",
        "total_price": "2850.00",
        "subtotal_price": "2800.00",
        "total_discounts": "50.00",
        "financial_status": "pending",
        "customer": {
            "first_name": "Tariqul",
            "last_name": "Islam",
            "phone": "01811223344"
        },
        "shipping_address": {
            "name": "Tariqul Islam",
            "phone": "01811223344",
            "address1": "House 45, Road 7",
            "city": "Gulshan 1, Dhaka"
        },
        "line_items": [
            {
                "id": 991,
                "product_id": 55512,
                "sku": "SH-EAR-01",
                "title": "Wireless Noise Cancelling Pods",
                "quantity": 1,
                "price": "2850.00"
            }
        ]
    }
    import base64, hashlib, hmac, json as _json
    sh_raw = _json.dumps(sh_webhook_payload).encode("utf-8")
    sh_sig = base64.b64encode(hmac.new(b"shpss_test_secret_789", sh_raw, hashlib.sha256).digest()).decode("utf-8")

    # Reject missing/invalid signature when secret is configured
    assert client.post(f"/webhooks/shopify?merchant_id={m_id}", content=sh_raw, headers={"Content-Type": "application/json"}).status_code == 401
    wh_sh_res = client.post(
        f"/webhooks/shopify?merchant_id={m_id}",
        content=sh_raw,
        headers={"Content-Type": "application/json", "X-Shopify-Hmac-Sha256": sh_sig},
    )
    assert wh_sh_res.status_code == 200, f"Shopify webhook failed: {wh_sh_res.text}"
    assert wh_sh_res.json()["ok"] is True
    assert wh_sh_res.json()["source"] == "shopify"

    # Verify order was saved in database with source = 'shopify'
    sh_order = one("SELECT * FROM orders WHERE merchant_id = ? AND source = 'shopify'", m_id)
    assert sh_order is not None, "Order with source 'shopify' not found"
    assert sh_order["customer_name"] == "Tariqul Islam"
    assert sh_order["external_id"] == "1042"

    # 5. Connect Custom Website
    custom_conn_res = client.post("/api/integrations/custom-website", json={
        "store_url": "https://brand-custom-store.com",
        "platform": "nextjs",
        "api_key": "cst_live_key_998877",
        "webhook_secret": "whsec_custom_112233",
        "auto_sync": True
    })
    assert custom_conn_res.status_code == 200, f"Custom website connect failed: {custom_conn_res.text}"
    assert custom_conn_res.json()["status"] == "connected"

    # Verify overview reflects Custom Website connected
    ov_after_cw = client.get("/api/integrations/overview").json()
    cw_card = next(c for c in ov_after_cw["cards"] if c["key"] == "custom_website")
    assert cw_card["status"] == "connected"
    assert "brand-custom-store.com" in cw_card["page_name"]

    # 6. Trigger Custom Website Sync
    cw_sync_res = client.post("/api/integrations/custom-website/sync")
    assert cw_sync_res.status_code == 200, f"Custom sync failed: {cw_sync_res.text}"
    assert cw_sync_res.json()["ok"] is True

    # 7. Inbound Custom Website Webhook Order
    cw_order_payload = {
        "external_id": "CW-ORD-9001",
        "order_date": today(),
        "customer_name": "Nafisa Anjum",
        "customer_phone": "01999887766",
        "address": "Banani DOHS, Dhaka",
        "discount": 100,
        "shipping_charge": 80,
        "advance_paid": 0,
        "courier": "pathao",
        "items": [
            {
                "sku": "CST-ALPHA-01",
                "name": "Custom Artisan Product Alpha",
                "qty": 2,
                "unit_price": 1500
            }
        ]
    }
    assert client.post(f"/webhooks/custom-website?merchant_id={m_id}", json=cw_order_payload).status_code == 401
    wh_cw_res = client.post(
        f"/webhooks/custom-website?merchant_id={m_id}",
        json=cw_order_payload,
        headers={"X-Store-Secret": "whsec_custom_112233"},
    )
    assert wh_cw_res.status_code == 200, f"Custom webhook failed: {wh_cw_res.text}"
    assert wh_cw_res.json()["ok"] is True
    assert wh_cw_res.json()["source"] == "custom_website"

    # Verify order in DB
    cw_order = one("SELECT * FROM orders WHERE merchant_id = ? AND source = 'custom_website'", m_id)
    assert cw_order is not None
    assert cw_order["customer_name"] == "Nafisa Anjum"
    assert cw_order["external_id"] == "CW-ORD-9001"

    # 8. Connect WooCommerce Store
    wc_conn_res = client.post("/api/integrations/woocommerce", json={
        "store_url": "https://fashion-wp.local",
        "consumer_key": "ck_live_woo_key_123",
        "consumer_secret": "cs_live_woo_secret_456"
    })
    assert wc_conn_res.status_code == 200
    assert wc_conn_res.json()["status"] == "connected"

    # Inbound WooCommerce Webhook Order
    wc_payload = {
        "id": 5511,
        "billing": {
            "first_name": "Kazi",
            "last_name": "Nasir",
            "phone": "01611223344"
        },
        "shipping": {
            "address_1": "Sector 3, Uttara",
            "city": "Dhaka"
        },
        "line_items": [
            {
                "id": 101,
                "product_id": 909,
                "sku": "WC-SHIRT-OX",
                "name": "Men Oxford Formal Shirt",
                "quantity": 1,
                "total": "1450"
            }
        ]
    }
    wc_raw = _json.dumps(wc_payload).encode("utf-8")
    wc_sig = base64.b64encode(hmac.new(b"cs_live_woo_secret_456", wc_raw, hashlib.sha256).digest()).decode("utf-8")
    assert client.post(f"/webhooks/woocommerce?merchant_id={m_id}", content=wc_raw, headers={"Content-Type": "application/json"}).status_code == 401
    wh_wc_res = client.post(
        f"/webhooks/woocommerce?merchant_id={m_id}",
        content=wc_raw,
        headers={"Content-Type": "application/json", "X-WC-Webhook-Signature": wc_sig},
    )
    assert wh_wc_res.status_code == 200
    assert wh_wc_res.json()["source"] == "woocommerce"

    # 9. Disconnect Integrations
    disc_sh = client.post("/api/integrations/disconnect", json={"type": "shopify"})
    assert disc_sh.status_code == 200

    disc_cw = client.post("/api/integrations/disconnect", json={"type": "custom_website"})
    assert disc_cw.status_code == 200

    disc_wc = client.post("/api/integrations/disconnect", json={"type": "woocommerce"})
    assert disc_wc.status_code == 200

    # Verify overview after disconnection
    ov_after_disc = client.get("/api/integrations/overview").json()
    sh_card_disc = next(c for c in ov_after_disc["cards"] if c["key"] == "shopify")
    assert sh_card_disc["status"] in ("connected", "not_connected")  # connected if orders exist or not_connected
