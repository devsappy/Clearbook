"""
Comprehensive tests for the production Shopify connector overhaul:
- Exact Decimal `to_poisha` pricing & BDT currency enforcement
- Shopify Admin GraphQL 2026-01 cursor pagination & multi-variant import
- Deleted product deactivation on full Admin sync
- Production ENV fallback guard (no sample catalog insertion when unreachable)
- Safe redirect-following & pagination for public `/products.json` fallback (`public_no_stock`)
- At-rest token encryption (`enc:v1:`) and separate `myshopify_domain` storage
- Shopify OAuth 2.0 `start` + HMAC-verified `callback`
- Shopify `products/create`, `products/update`, and `products/delete` webhooks signed with `SHOPIFY_CLIENT_SECRET`
"""
import base64
import hashlib
import hmac
import json
from decimal import Decimal
import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.db.session import open_db, one, all as db_all
from app.domain.merchants import create_merchant, create_user
from app.domain.products import stock_qty
from app.lib.dates import reset_clock
from app.lib.money import to_poisha
from app.lib.security import decrypt_secret

client = TestClient(app)


@pytest.fixture(autouse=True)
def setup_db():
    open_db(":memory:")
    reset_clock()


def _setup_owner():
    m_id = create_merchant({'name': 'Dhaka Threads', 'phone': '01722222222'})
    u_id = create_user(m_id, {
        'name': 'Owner',
        'email': 'shopify@dhakathreads.bd',
        'role': 'agency_owner',
        'password': 'password123',
    })
    assert client.post("/api/auth/login", json={'email': 'shopify@dhakathreads.bd', 'password': 'password123'}).status_code == 200
    return m_id, u_id


def test_decimal_poisha_precision():
    assert to_poisha("499.00") == 49900
    assert to_poisha("19.99") == 1999
    assert to_poisha(19.99) == 1999
    assert to_poisha("499.005") == 49901
    assert to_poisha(Decimal("1250.75")) == 125075


def test_encrypted_token_and_separate_myshopify_domain():
    m_id, _ = _setup_owner()
    res = client.post("/api/integrations/shopify", json={
        "myshopify_domain": "dhaka-threads.myshopify.com",
        "store_url": "https://dhakathreads.com.bd",
        "access_token": "shpat_super_secret_token_999",
        "webhook_secret": "shpss_manual_secret_888",
    })
    assert res.status_code == 200
    body = res.json()
    assert body["myshopify_domain"] == "dhaka-threads.myshopify.com"

    m_row = one("SELECT settings FROM merchants WHERE id = ?", m_id)
    cfg = json.loads(m_row["settings"]) if isinstance(m_row["settings"], str) else m_row["settings"]
    sh = cfg["integrations"]["shopify"]
    assert sh["myshopify_domain"] == "dhaka-threads.myshopify.com"
    assert sh["store_url"] == "https://dhakathreads.com.bd"
    assert sh["access_token"].startswith("enc:v1:")
    assert "shpat_super_secret_token_999" not in json.dumps(cfg)
    assert sh["webhook_secret"].startswith("enc:v1:")
    assert decrypt_secret(sh["access_token"]) == "shpat_super_secret_token_999"


def test_production_env_never_writes_sample_fallback(monkeypatch):
    monkeypatch.setenv("ENV", "production")
    m_id, _ = _setup_owner()
    # Connect store domain
    assert client.post("/api/integrations/shopify", json={
        "store_url": "https://nonexistent-store-domain-xyz.com",
    }).status_code == 200

    res = client.post("/api/integrations/shopify/sync")
    assert res.status_code == 502
    prods = db_all("SELECT * FROM products WHERE merchant_id = ?", m_id)
    assert len(prods) == 0, "Fake sample products must NEVER be inserted when ENV=production"


def test_shopify_graphql_2026_01_pagination_all_variants_and_delete_sync(monkeypatch):
    monkeypatch.setenv("ENV", "production")
    monkeypatch.setenv("TOKEN_ENCRYPTION_KEY", "test-production-encryption-key-32b")
    m_id, _ = _setup_owner()
    assert client.post("/api/integrations/shopify", json={
        "myshopify_domain": "dhaka-threads.myshopify.com",
        "store_url": "https://dhakathreads.com.bd",
        "access_token": "shpat_live_token_123",
    }).status_code == 200

    # Mock DNS check as safe public IP and mock httpx AsyncClient responses
    monkeypatch.setattr("app.lib.shopify.is_safe_outbound_url", lambda u: True)
    monkeypatch.setattr("app.api.integrations.is_safe_outbound_url", lambda u: True)

    sync_round = {"n": 1}
    graphql_urls_hit = []

    class MockResp:
        def __init__(self, data, status_code=200):
            self._data = data
            self.status_code = status_code
            self.is_success = 200 <= status_code < 300
            self.headers = {"content-type": "application/json"}
            self.url = "https://dhaka-threads.myshopify.com"

        def json(self):
            return self._data

    class MockAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, json=None, headers=None):
            graphql_urls_hit.append((url, (json or {}).get("variables")))
            q = (json or {}).get("query", "")
            # Simulate bulkOperationRunQuery unavailable -> seamless cursor pagination fallback
            if "bulkOperationRunQuery" in q:
                return MockResp({"data": {"bulkOperationRunQuery": {"userErrors": [{"message": "use cursor"}]}}})

            after = ((json or {}).get("variables") or {}).get("after")
            if sync_round["n"] == 1:
                if after is None:
                    return MockResp({
                        "data": {
                            "shop": {
                                "currencyCode": "BDT",
                                "myshopifyDomain": "dhaka-threads.myshopify.com",
                                "primaryDomain": {"url": "https://dhakathreads.com.bd"},
                            },
                            "products": {
                                "pageInfo": {"hasNextPage": True, "endCursor": "cursor_p2"},
                                "edges": [{
                                    "node": {
                                        "id": "gid://shopify/Product/1001",
                                        "legacyResourceId": "1001",
                                        "title": "Premium Polo",
                                        "status": "ACTIVE",
                                        "featuredMedia": {"preview": {"image": {"url": "https://cdn.shopify.com/polo.jpg"}}},
                                        "variants": {
                                            "pageInfo": {"hasNextPage": False, "endCursor": None},
                                            "edges": [
                                                {"node": {
                                                    "id": "gid://shopify/ProductVariant/2001",
                                                    "legacyResourceId": "2001",
                                                    "title": "Black / M",
                                                    "sku": "POLO-BLK-M",
                                                    "price": "899.50",
                                                    "inventoryQuantity": 12,
                                                    "inventoryItem": {"unitCost": {"amount": "420.00", "currencyCode": "BDT"}},
                                                }},
                                                {"node": {
                                                    "id": "gid://shopify/ProductVariant/2002",
                                                    "legacyResourceId": "2002",
                                                    "title": "Black / L",
                                                    "sku": "POLO-BLK-L",
                                                    "price": "899.50",
                                                    "inventoryQuantity": 8,
                                                    "inventoryItem": {"unitCost": {"amount": "420.00", "currencyCode": "BDT"}},
                                                }},
                                            ],
                                        },
                                    }
                                }],
                            },
                        }
                    })
                else:
                    return MockResp({
                        "data": {
                            "shop": {"currencyCode": "BDT", "myshopifyDomain": "dhaka-threads.myshopify.com", "primaryDomain": {"url": "https://dhakathreads.com.bd"}},
                            "products": {
                                "pageInfo": {"hasNextPage": False, "endCursor": None},
                                "edges": [{
                                    "node": {
                                        "id": "gid://shopify/Product/1002",
                                        "legacyResourceId": "1002",
                                        "title": "Canvas Tote",
                                        "status": "ACTIVE",
                                        "variants": {
                                            "pageInfo": {"hasNextPage": False, "endCursor": None},
                                            "edges": [{
                                                "node": {
                                                    "id": "gid://shopify/ProductVariant/2003",
                                                    "legacyResourceId": "2003",
                                                    "title": "Default Title",
                                                    "sku": "TOTE-01",
                                                    "price": "499.00",
                                                    "inventoryQuantity": 15,
                                                }
                                            }],
                                        },
                                    }
                                }],
                            },
                        }
                    })
            else:
                # Sync round 2: Canvas Tote (1002) was deleted in Shopify, Polo Black/M stock updated from 12 -> 5
                return MockResp({
                    "data": {
                        "shop": {"currencyCode": "BDT", "myshopifyDomain": "dhaka-threads.myshopify.com", "primaryDomain": {"url": "https://dhakathreads.com.bd"}},
                        "products": {
                            "pageInfo": {"hasNextPage": False, "endCursor": None},
                            "edges": [{
                                "node": {
                                    "id": "gid://shopify/Product/1001",
                                    "legacyResourceId": "1001",
                                    "title": "Premium Polo",
                                    "status": "ACTIVE",
                                    "variants": {
                                        "pageInfo": {"hasNextPage": False, "endCursor": None},
                                        "edges": [{
                                            "node": {
                                                "id": "gid://shopify/ProductVariant/2001",
                                                "legacyResourceId": "2001",
                                                "title": "Black / M",
                                                "sku": "POLO-BLK-M",
                                                "price": "899.50",
                                                "inventoryQuantity": 5,
                                            }
                                        }],
                                    },
                                }
                            }],
                        },
                    }
                })

    monkeypatch.setattr("app.api.integrations.httpx.AsyncClient", MockAsyncClient)

    r1 = client.post("/api/integrations/shopify/sync")
    assert r1.status_code == 200, r1.text
    d1 = r1.json()
    assert d1["pulled_count"] == 3  # Both Polo variants + Canvas Tote across 2 pages!
    assert d1["data_quality"] == "admin_full"
    assert any("/admin/api/2026-01/graphql.json" in u for u, _ in graphql_urls_hit)
    # Admin request always targets myshopify.com domain, never custom domain
    assert all("dhaka-threads.myshopify.com" in u for u, _ in graphql_urls_hit)

    polo_m = one("SELECT * FROM products WHERE merchant_id = ? AND sku = 'POLO-BLK-M'", m_id)
    polo_l = one("SELECT * FROM products WHERE merchant_id = ? AND sku = 'POLO-BLK-L'", m_id)
    tote = one("SELECT * FROM products WHERE merchant_id = ? AND sku = 'TOTE-01'", m_id)
    assert polo_m is not None and polo_l is not None and tote is not None
    assert polo_m["selling_price"] == 89950
    assert stock_qty(polo_m["id"]) == 12
    assert stock_qty(polo_l["id"]) == 8
    assert tote["name"] == "Canvas Tote"

    # Sync round 2: verify deleted product + variant become inactive, and stock delta updates 12 -> 5
    sync_round["n"] = 2
    r2 = client.post("/api/integrations/shopify/sync")
    assert r2.status_code == 200
    assert r2.json()["deactivated_count"] == 2  # POLO-BLK-L and TOTE-01 missing -> deactivated
    tote_after = one("SELECT active FROM products WHERE id = ?", tote["id"])
    assert not bool(tote_after["active"])
    assert stock_qty(polo_m["id"]) == 5


def test_public_storefront_redirect_pagination_and_no_fake_stock(monkeypatch):
    monkeypatch.setenv("ENV", "production")
    monkeypatch.setenv("TOKEN_ENCRYPTION_KEY", "test-production-encryption-key-32b")
    m_id, _ = _setup_owner()
    assert client.post("/api/integrations/shopify", json={
        "store_url": "https://dhaka-threads.myshopify.com",
    }).status_code == 200

    monkeypatch.setattr("app.lib.shopify.is_safe_outbound_url", lambda u: True)
    monkeypatch.setattr("app.api.integrations.is_safe_outbound_url", lambda u: True)

    class MockResp:
        def __init__(self, status_code, data=None, location=None, url="https://dhakathreads.com.bd/products.json"):
            self.status_code = status_code
            self._data = data
            self.headers = {"content-type": "application/json"}
            if location:
                self.headers["location"] = location
            self.is_success = 200 <= status_code < 300
            self.url = url

        def json(self):
            return self._data

    class MockAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def get(self, url):
            if "dhaka-threads.myshopify.com" in url:
                return MockResp(301, location="https://dhakathreads.com.bd/products.json?limit=250&page=1")
            if "page=1" in url:
                return MockResp(200, {
                    "products": [{
                        "id": 777,
                        "title": "Linen Shirt",
                        "variants": [
                            {"id": 11, "title": "S", "sku": "LIN-S", "price": "1200.00"},
                            {"id": 12, "title": "M", "sku": "LIN-M", "price": "1250.00"},
                        ],
                    }]
                })
            return MockResp(200, {"products": []})

    monkeypatch.setattr("app.api.integrations.httpx.AsyncClient", MockAsyncClient)

    res = client.post("/api/integrations/shopify/sync")
    assert res.status_code == 200, res.text
    d = res.json()
    assert d["pulled_count"] == 2
    assert d["data_quality"] == "public_no_stock"
    assert "no inventory stock" in d["notice"].lower()

    lin_s = one("SELECT * FROM products WHERE merchant_id = ? AND sku = 'LIN-S'", m_id)
    assert lin_s is not None
    assert stock_qty(lin_s["id"]) == 0  # Public fallback must NOT invent fake stock!

    ov = client.get("/api/integrations/overview").json()
    sh_card = next(c for c in ov["cards"] if c["key"] == "shopify")
    assert sh_card["data_quality"] == "public_no_stock"


def test_shopify_oauth_and_product_webhooks_with_client_secret(monkeypatch):
    monkeypatch.setenv("SHOPIFY_CLIENT_ID", "sh_client_123")
    monkeypatch.setenv("SHOPIFY_CLIENT_SECRET", "sh_client_secret_xyz")
    monkeypatch.setattr("app.lib.shopify.is_safe_outbound_url", lambda u: True)
    monkeypatch.setattr("app.api.integrations.is_safe_outbound_url", lambda u: True)

    m_id, _ = _setup_owner()

    # 1. Start OAuth flow
    start_res = client.get("/api/integrations/shopify/oauth/start?shop=dhaka-threads.myshopify.com")
    assert start_res.status_code == 200
    state = start_res.json()["state"]
    assert "dhaka-threads.myshopify.com/admin/oauth/authorize" in start_res.json()["authorize_url"]

    # Mock token exchange & webhook registration
    class MockResp:
        def __init__(self, data):
            self._data = data
            self.status_code = 200
            self.is_success = True

        def json(self):
            return self._data

    class MockAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, json=None, headers=None):
            if "access_token" in url:
                return MockResp({"access_token": "shpat_oauth_final_token", "scope": "read_products,read_orders,read_inventory"})
            return MockResp({"data": {"webhookSubscriptionCreate": {"webhookSubscription": {"id": "wh1", "topic": "ORDERS_CREATE"}, "userErrors": []}}})

    monkeypatch.setattr("app.api.integrations.httpx.AsyncClient", MockAsyncClient)
    monkeypatch.setattr("app.lib.shopify.httpx.AsyncClient", MockAsyncClient)

    cb_params = {"code": "auth_code_1", "shop": "dhaka-threads.myshopify.com", "state": state, "timestamp": "1764000000"}
    msg = "&".join(f"{k}={cb_params[k]}" for k in sorted(cb_params))
    cb_hmac = hmac.new(b"sh_client_secret_xyz", msg.encode("utf-8"), hashlib.sha256).hexdigest()

    # Bad HMAC rejected
    assert client.get(f"/api/integrations/shopify/oauth/callback?{msg}&hmac=deadbeef").status_code == 401
    # Valid HMAC succeeds and stores encrypted OAuth token
    ok_cb = client.get(
        f"/api/integrations/shopify/oauth/callback?{msg}&hmac={cb_hmac}",
        headers={"Accept": "application/json"},
    )
    assert ok_cb.status_code == 200
    assert ok_cb.json()["connected"] is True

    # 2. Product create/update/delete webhooks signed with SHOPIFY_CLIENT_SECRET
    prod_payload = {
        "id": 9001,
        "title": "Silk Panjabi",
        "status": "active",
        "variants": [
            {"id": 91, "title": "M", "sku": "PAN-M", "price": "1950.00", "inventory_quantity": 20},
            {"id": 92, "title": "L", "sku": "PAN-L", "price": "1950.00", "inventory_quantity": 10},
        ],
    }
    raw_prod = json.dumps(prod_payload).encode("utf-8")
    sig_prod = base64.b64encode(hmac.new(b"sh_client_secret_xyz", raw_prod, hashlib.sha256).digest()).decode("utf-8")

    w_upd = client.post(
        "/webhooks/shopify",
        content=raw_prod,
        headers={
            "Content-Type": "application/json",
            "X-Shopify-Shop-Domain": "dhaka-threads.myshopify.com",
            "X-Shopify-Topic": "products/update",
            "X-Shopify-Hmac-Sha256": sig_prod,
        },
    )
    assert w_upd.status_code == 200
    assert w_upd.json()["updated_count"] == 2
    pan_m = one("SELECT * FROM products WHERE merchant_id = ? AND sku = 'PAN-M'", m_id)
    assert pan_m is not None and pan_m["selling_price"] == 195000

    # Product delete webhook deactivates both variants
    del_raw = json.dumps({"id": 9001}).encode("utf-8")
    del_sig = base64.b64encode(hmac.new(b"sh_client_secret_xyz", del_raw, hashlib.sha256).digest()).decode("utf-8")
    w_del = client.post(
        "/webhooks/shopify",
        content=del_raw,
        headers={
            "Content-Type": "application/json",
            "X-Shopify-Shop-Domain": "dhaka-threads.myshopify.com",
            "X-Shopify-Topic": "products/delete",
            "X-Shopify-Hmac-Sha256": del_sig,
        },
    )
    assert w_del.status_code == 200
    assert w_del.json()["deactivated_count"] == 2
    assert not bool(one("SELECT active FROM products WHERE id = ?", pan_m["id"])["active"])


def test_shopify_sync_pulls_orders_and_links_inventory(monkeypatch):
    m_id, _ = _setup_owner()
    assert client.post("/api/integrations/shopify", json={
        "myshopify_domain": "dhaka-threads.myshopify.com",
        "access_token": "shpat_orders_test_123",
    }).status_code == 200

    monkeypatch.setattr("app.lib.shopify.is_safe_outbound_url", lambda u: True)
    monkeypatch.setattr("app.api.integrations.is_safe_outbound_url", lambda u: True)

    class MockResp:
        def __init__(self, data):
            self.status_code = 200
            self.is_success = True
            self._data = data

        def json(self):
            return self._data

    class MockAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, json=None, headers=None):
            query = (json or {}).get("query") or ""
            if "PullOrdersPage" in query:
                return MockResp({
                    "data": {
                        "shop": {"currencyCode": "BDT", "myshopifyDomain": "dhaka-threads.myshopify.com"},
                        "orders": {
                            "pageInfo": {"hasNextPage": False, "endCursor": None},
                            "edges": [
                                {
                                    "node": {
                                        "id": "gid://shopify/Order/5001",
                                        "legacyResourceId": "5001",
                                        "name": "#1407",
                                        "createdAt": "2026-11-26T10:00:00Z",
                                        "cancelledAt": None,
                                        "displayFulfillmentStatus": "FULFILLED",
                                        "displayFinancialStatus": "PAID",
                                        "phone": "+8801711111111",
                                        "subtotalPriceSet": {"shopMoney": {"amount": "1500.00", "currencyCode": "BDT"}},
                                        "totalDiscountsSet": {"shopMoney": {"amount": "0.00"}},
                                        "totalShippingPriceSet": {"shopMoney": {"amount": "60.00"}},
                                        "totalPriceSet": {"shopMoney": {"amount": "1560.00", "currencyCode": "BDT"}},
                                        "shippingAddress": {
                                            "name": "Nadia Rahman",
                                            "phone": "+8801711111111",
                                            "address1": "Road 12, Banani",
                                            "city": "Dhaka",
                                        },
                                        "lineItems": {
                                            "edges": [
                                                {
                                                    "node": {
                                                        "title": "BigFit Hoodie",
                                                        "variantTitle": "Black / L",
                                                        "quantity": 1,
                                                        "sku": "BF-HD-L",
                                                        "product": {"legacyResourceId": "3001"},
                                                        "variant": {"legacyResourceId": "3011", "sku": "BF-HD-L"},
                                                        "originalUnitPriceSet": {"shopMoney": {"amount": "1500.00", "currencyCode": "BDT"}},
                                                    }
                                                }
                                            ]
                                        },
                                    }
                                }
                            ],
                        },
                    }
                })
            return MockResp({
                "data": {
                    "shop": {
                        "currencyCode": "BDT",
                        "myshopifyDomain": "dhaka-threads.myshopify.com",
                        "primaryDomain": {"url": "https://dhakathreads.com.bd"},
                    },
                    "products": {
                        "pageInfo": {"hasNextPage": False, "endCursor": None},
                        "edges": [
                            {
                                "node": {
                                    "id": "gid://shopify/Product/3001",
                                    "legacyResourceId": "3001",
                                    "title": "BigFit Hoodie",
                                    "status": "ACTIVE",
                                    "variants": {
                                        "pageInfo": {"hasNextPage": False, "endCursor": None},
                                        "edges": [
                                            {
                                                "node": {
                                                    "id": "gid://shopify/ProductVariant/3011",
                                                    "legacyResourceId": "3011",
                                                    "title": "Black / L",
                                                    "sku": "BF-HD-L",
                                                    "price": "1500.00",
                                                    "inventoryQuantity": 14,
                                                }
                                            }
                                        ],
                                    },
                                }
                            }
                        ],
                    },
                }
            })

    monkeypatch.setattr("app.api.integrations.httpx.AsyncClient", MockAsyncClient)

    res = client.post("/api/integrations/shopify/sync")
    assert res.status_code == 200, res.text
    d = res.json()
    assert d["pulled_count"] == 1
    assert d["orders_pulled_count"] == 1

    # Stock must reflect Shopify's authoritative inventoryQuantity (14), NOT double-deducted by fulfilled order
    hoodie = one("SELECT * FROM products WHERE merchant_id = ? AND sku = 'BF-HD-L'", m_id)
    assert hoodie is not None
    assert hoodie["source"] == "shopify"
    assert stock_qty(hoodie["id"]) == 14

    ord_row = one("SELECT * FROM orders WHERE merchant_id = ? AND external_id = '#1407'", m_id)
    assert ord_row is not None
    assert ord_row["source"] == "shopify"
    assert ord_row["status"] == "delivered"

    # Inventory listing links the Shopify product directly to order #1407
    prods_res = client.get("/api/products?source=shopify")
    assert prods_res.status_code == 200
    items = prods_res.json()
    assert len(items) == 1
    assert items[0]["order_count"] == 1
    assert items[0]["order_refs"][0]["label"] == "#1407"

    # Re-syncing is idempotent (no duplicate #1407)
    res2 = client.post("/api/integrations/shopify/sync")
    assert res2.status_code == 200
    assert res2.json()["orders_pulled_count"] == 0
    assert len(db_all("SELECT id FROM orders WHERE merchant_id = ? AND external_id = '#1407'", m_id)) == 1
