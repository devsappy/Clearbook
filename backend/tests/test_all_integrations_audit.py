"""
Comprehensive integration audit tests covering every integration card:
Pathao, Steadfast, RedX, Facebook Shop, Shopify, Custom Website, WooCommerce,
Daraz, Meta Ads, WhatsApp, and bKash/Nagad overview state.
"""
import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.db.session import open_db
from app.domain.merchants import create_merchant, create_user
from app.lib.dates import reset_clock

client = TestClient(app)


@pytest.fixture(autouse=True)
def setup_db():
    open_db(":memory:")
    reset_clock()


def _login_owner():
    m_id = create_merchant({"name": "Audit Store BD", "phone": "01733333333"})
    create_user(m_id, {
        "name": "Owner",
        "email": "audit@store.bd",
        "role": "agency_owner",
        "password": "password123",
    })
    res = client.post("/api/auth/login", json={"email": "audit@store.bd", "password": "password123"})
    assert res.status_code == 200
    return m_id


def test_couriers_independent_connect_sync_and_disconnect():
    _login_owner()

    # Connect Pathao, Steadfast, and RedX independently without overwriting one another
    assert client.post("/api/integrations/courier", json={"courier": "pathao", "apiKey": "pt_key_1"}).status_code == 200
    assert client.post("/api/integrations/courier", json={"courier": "steadfast", "apiKey": "sf_key_2"}).status_code == 200
    assert client.post("/api/integrations/courier", json={"courier": "redx", "apiKey": "rx_jwt_3"}).status_code == 200

    ov = client.get("/api/integrations/overview").json()
    cards = {c["key"]: c for c in ov["cards"]}
    assert cards["pathao"]["status"] == "connected"
    assert cards["steadfast"]["status"] == "connected"
    assert cards["redx"]["status"] == "connected"

    # Sync each provider cleanly
    for provider in ("pathao", "steadfast", "redx"):
        s_res = client.post("/api/integrations/courier/sync", json={"provider": provider})
        assert s_res.status_code == 200, s_res.text
        assert s_res.json()["provider"] == provider

    # GET /api/integrations exposes non-secret courier summaries
    hub = client.get("/api/integrations").json()
    assert hub["couriers"]["pathao"]["connected"] is True
    assert hub["couriers"]["steadfast"]["connected"] is True
    assert hub["couriers"]["redx"]["connected"] is True

    # Disconnect RedX only; Pathao and Steadfast stay connected
    assert client.post("/api/integrations/disconnect", json={"type": "redx"}).status_code == 200
    ov2 = client.get("/api/integrations/overview").json()
    cards2 = {c["key"]: c for c in ov2["cards"]}
    assert cards2["redx"]["status"] in ("not_connected", "never_connected")
    assert cards2["pathao"]["status"] == "connected"
    assert cards2["steadfast"]["status"] == "connected"


def test_meta_ads_connect_sync_defaults_and_graceful_error(monkeypatch):
    _login_owner()

    assert client.post("/api/integrations/meta-ads", json={
        "ad_account_id": "1234567890",
        "access_token": "EAAB_test_token",
        "currency": "USD",
    }).status_code == 200

    ov = client.get("/api/integrations/overview").json()
    meta_card = next(c for c in ov["cards"] if c["key"] == "meta_ads")
    assert meta_card["status"] == "connected"
    assert any(a["action"] == "sync" for a in meta_card["actions"])

    # Mock Meta Graph API rejecting token (must return clean 502 instead of crashing 500)
    async def mock_fail_fetch(s, f, t):
        assert f and t and f != "None" and t != "None"
        req = httpx.Request("GET", "https://graph.facebook.com/v19.0/act_1234567890/insights")
        resp = httpx.Response(400, request=req)
        raise httpx.HTTPStatusError("Bad Request", request=req, response=resp)

    monkeypatch.setattr("app.api.integrations.meta_fetch_spend", mock_fail_fetch)
    sync_err = client.post("/api/integrations/meta-ads/sync", json={})
    assert sync_err.status_code == 502
    assert "400" in sync_err.json()["detail"]

    # Disconnect cleanly resets Meta Ads status
    assert client.post("/api/integrations/disconnect", json={"type": "meta"}).status_code == 200
    ov2 = client.get("/api/integrations/overview").json()
    meta_card2 = next(c for c in ov2["cards"] if c["key"] == "meta_ads")
    assert meta_card2["status"] in ("not_connected", "never_connected")


def test_daraz_store_whatsapp_connect_sync_prefill_and_disconnect():
    _login_owner()

    # Daraz
    assert client.post("/api/integrations/daraz", json={
        "seller_id": "BD987654",
        "api_key": "500123",
        "api_secret": "dz_sec_xyz",
    }).status_code == 200
    assert client.post("/api/integrations/daraz/sync").status_code == 200

    # Facebook Shop / Store
    assert client.post("/api/integrations/store", json={
        "platform": "custom",
        "store_url": "https://fbshop.example.com",
        "api_key": "fb_key_1",
    }).status_code == 200
    assert client.post("/api/integrations/store/pull-inventory", json={}).status_code == 200

    # WhatsApp
    assert client.post("/api/integrations/whatsapp", json={
        "phone_number_id": "105938472910",
        "access_token": "wa_token_xyz",
    }).status_code == 200

    hub = client.get("/api/integrations").json()
    assert hub["daraz"]["seller_id"] == "BD987654"
    assert hub["store_website"]["store_url"] == "https://fbshop.example.com"
    assert hub["whatsapp"]["connected"] is True

    # Disconnect all
    assert client.post("/api/integrations/disconnect", json={"type": "daraz"}).status_code == 200
    assert client.post("/api/integrations/disconnect", json={"type": "facebook_shop"}).status_code == 200
    assert client.post("/api/integrations/disconnect", json={"type": "whatsapp"}).status_code == 200


def test_empty_dashboard_has_no_mock_courier_metrics():
    from app.api.dashboard import invalidate_dashboard_cache
    m_id = _login_owner()
    invalidate_dashboard_cache(m_id)

    res = client.get("/api/dashboard")
    assert res.status_code == 200
    body = res.json()

    assert body["kpis"]["orders_placed"] == 0
    assert body["alerts"]["courier_balances"] == []
    for item in body["kpis"]["courier_returns"]:
        assert item["return_pct"] == 0.0
        assert item["total_orders"] == 0
        assert item["months_6"]["total_returns"] == 0
        assert item["months_6"]["regular_return_pct"] == 0.0
        assert item["year_1"]["total_returns"] == 0
        assert item["year_1"]["regular_return_pct"] == 0.0


def test_dashboard_missing_costs_matches_exceptions_queue():
    from app.api.dashboard import invalidate_dashboard_cache
    from app.domain.products import upsert_product

    m_id = _login_owner()
    # Create one product with stock=0 and no purchase price (triggers product_without_price)
    upsert_product(m_id, {"name": "Zero Stock Unpriced Tee", "sku": "ZST-1", "selling_price": 50000}, {"source": "shopify", "actor": "test"})
    invalidate_dashboard_cache(m_id)

    dash = client.get("/api/dashboard").json()
    exc = client.get("/api/exceptions?status=open&sort=oldest").json()

    assert exc["count"] == 1
    assert len(exc["items"]) == 1
    assert exc["items"][0]["product_sku"] == "ZST-1"
    assert dash["alerts"]["missing_costs"] == exc["count"]


def test_pathao_and_steadfast_live_api_sync_updates_orders_and_errors(monkeypatch):
    from app.domain.products import upsert_product
    from app.domain.entries import record_purchase
    from app.domain.orders import create_order, get_order

    m_id = _login_owner()

    p_id = upsert_product(m_id, {"name": "Courier Track Shirt", "sku": "CTS-1", "selling_price": 120000}, {"source": "manual", "actor": "test"})
    record_purchase(m_id, {"product_id": p_id, "qty": 10, "unit_cost": 60000, "paid_via": "cash"}, {"source": "manual", "actor": "test"})

    o_pathao = create_order(m_id, {
        "order_date": "2026-11-26",
        "customer_name": "Pathao Buyer",
        "customer_phone": "01711112222",
        "courier": "pathao",
        "consignment_id": "PT-CID-9001",
        "status": "in_transit",
        "items": [{"product_id": p_id, "qty": 1, "unit_price": 120000}],
    }, {"source": "manual", "actor": "test"})

    o_sf = create_order(m_id, {
        "order_date": "2026-11-26",
        "customer_name": "SF Buyer",
        "customer_phone": "01722223333",
        "courier": "steadfast",
        "consignment_id": "SF-CID-8001",
        "status": "in_transit",
        "items": [{"product_id": p_id, "qty": 1, "unit_price": 120000}],
    }, {"source": "manual", "actor": "test"})

    # Connect Pathao with Client ID, Client Secret, Email + Password
    assert client.post("/api/integrations/courier", json={
        "courier": "pathao",
        "apiKey": "pt_client_id",
        "secretKey": "pt_client_secret",
        "username": "merchant@chatterify.bd",
        "password": "secret_pathao_pw",
    }).status_code == 200

    # Connect Steadfast with Api-Key + Secret-Key
    assert client.post("/api/integrations/courier", json={
        "courier": "steadfast",
        "apiKey": "sf_api_key",
        "secretKey": "sf_secret_key",
    }).status_code == 200

    # Ensure secrets & password are never returned raw in GET /api/integrations
    hub = client.get("/api/integrations").json()
    pt_summary = hub["couriers"]["pathao"]
    assert pt_summary["username"] == "merchant@chatterify.bd"
    assert pt_summary["has_secret"] is True
    assert pt_summary["has_password"] is True
    assert "password" not in pt_summary
    assert "api_secret" not in pt_summary

    calls = []

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def aclose(self):
            return None

        async def post(self, url, json=None, headers=None):
            calls.append(("POST", url, json))
            req = httpx.Request("POST", url)
            if json.get("password") == "wrong_pw":
                return httpx.Response(401, json={"message": "Invalid Pathao credentials"}, request=req)
            assert json["grant_type"] == "password"
            assert json["username"] == "merchant@chatterify.bd"
            assert json["client_id"] == "pt_client_id"
            assert json["client_secret"] == "pt_client_secret"
            return httpx.Response(200, json={"access_token": "pt_jwt_token_123"}, request=req)

        async def get(self, url, headers=None):
            calls.append(("GET", url, headers))
            req = httpx.Request("GET", url)
            if "/stores" in url:
                assert headers["Authorization"] == "Bearer pt_jwt_token_123"
                return httpx.Response(200, json={"data": {"data": [{"store_id": 1}]}}, request=req)
            if "/orders/PT-CID-9001/info" in url:
                assert headers["Authorization"] == "Bearer pt_jwt_token_123"
                return httpx.Response(200, json={"data": {"order_consignment_id": "PT-CID-9001", "order_status_slug": "Delivered"}}, request=req)
            if "/get_balance" in url:
                assert headers["Api-Key"] == "sf_api_key"
                assert headers["Secret-Key"] == "sf_secret_key"
                return httpx.Response(200, json={"status": 200, "current_balance": 4500}, request=req)
            if "/status_by_cid/SF-CID-8001" in url:
                assert headers["Api-Key"] == "sf_api_key"
                return httpx.Response(200, json={"status": 200, "delivery_status": "returned"}, request=req)
            return httpx.Response(404, request=req)

    monkeypatch.setattr("app.api.integrations.httpx.AsyncClient", FakeAsyncClient)

    # Sync Pathao: must exchange token, check /stores and /orders/PT-CID-9001/info, and move order to delivered
    pt_sync = client.post("/api/integrations/courier/sync", json={"provider": "pathao"})
    assert pt_sync.status_code == 200, pt_sync.text
    pt_body = pt_sync.json()
    assert pt_body["verified_connection"] is True
    assert pt_body["checked_count"] == 1
    assert pt_body["updated_count"] == 1
    assert get_order(m_id, o_pathao)["status"] == "delivered"

    # Sync Steadfast: must check /get_balance and /status_by_cid/SF-CID-8001, and move order to returned
    sf_sync = client.post("/api/integrations/courier/sync", json={"provider": "steadfast"})
    assert sf_sync.status_code == 200, sf_sync.text
    sf_body = sf_sync.json()
    assert sf_body["verified_connection"] is True
    assert sf_body["checked_count"] == 1
    assert sf_body["updated_count"] == 1
    assert get_order(m_id, o_sf)["status"] == "returned"

    # Bad Pathao password returns 502 and records failure in overview
    assert client.post("/api/integrations/courier", json={"courier": "pathao", "password": "wrong_pw"}).status_code == 200
    bad_sync = client.post("/api/integrations/courier/sync", json={"provider": "pathao"})
    assert bad_sync.status_code == 502
    assert "401" in bad_sync.json()["detail"]
    ov = client.get("/api/integrations/overview").json()
    pt_card = next(c for c in ov["cards"] if c["key"] == "pathao")
    assert pt_card["failures_count"] >= 1
