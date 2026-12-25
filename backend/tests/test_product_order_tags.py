"""
Tests for product origin tags, linked order reference badges, and order line-item product source metadata.
"""
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.db.session import open_db, insert
from app.domain.merchants import create_merchant, create_user
from app.domain.orders import create_order
from app.domain.products import upsert_product
from app.lib.dates import reset_clock

client = TestClient(app)


@pytest.fixture(autouse=True)
def setup_db():
    open_db(":memory:")
    reset_clock()


def _login_owner():
    m_id = create_merchant({"name": "BigFit Store", "phone": "01711111111"})
    create_user(m_id, {
        "name": "Owner",
        "email": "tags@bigfit.bd",
        "role": "agency_owner",
        "password": "password123",
    })
    res = client.post("/api/auth/login", json={
        "email": "tags@bigfit.bd",
        "password": "password123",
    })
    assert res.status_code == 200
    return m_id, {}


def test_products_include_source_and_linked_order_tags():
    m_id, headers = _login_owner()

    p_courier = upsert_product(
        m_id,
        {"name": "Deshi mart. ck 2p,XL", "sku": "SKU-0730", "selling_price": 0, "purchase_price": 25000},
        {"source": "courier_import", "actor": "importer"},
    )
    p_shopify = upsert_product(
        m_id,
        {"name": "BigFit Tee L", "sku": "BF-TEE-L", "selling_price": 120000, "purchase_price": 60000},
        {"source": "shopify", "actor": "shopify_sync"},
    )

    o1 = create_order(
        m_id,
        {
            "external_id": "RD041126WX57HJ",
            "courier": "pathao",
            "consignment_id": "RD041126WX57HJ",
            "items": [{"product_id": p_courier, "qty": 1, "unit_price": 100000}],
        },
        {"source": "courier_sheet_upload", "actor": "importer"},
    )
    o2 = create_order(
        m_id,
        {
            "external_id": "SHP-1042",
            "courier": "steadfast",
            "items": [
                {"product_id": p_courier, "qty": 1, "unit_price": 100000},
                {"product_id": p_shopify, "qty": 2, "unit_price": 120000},
            ],
        },
        {"source": "shopify", "actor": "shopify_sync"},
    )

    res = client.get("/api/products", headers=headers)
    assert res.status_code == 200
    by_id = {row["id"]: row for row in res.json()}

    c_row = by_id[p_courier]
    assert c_row["source"] == "courier_import"
    assert c_row["order_count"] == 2
    assert c_row["origin_couriers"] == ["pathao", "steadfast"]
    assert [r["id"] for r in c_row["order_refs"]] == [o2, o1]
    assert [r["label"] for r in c_row["order_refs"]] == ["SHP-1042", "RD041126WX57HJ"]

    s_row = by_id[p_shopify]
    assert s_row["source"] == "shopify"
    assert s_row["order_count"] == 1
    assert s_row["order_refs"][0]["label"] == "SHP-1042"
    assert s_row["order_refs"][0]["source"] == "shopify"

    # Source query filter returns only matching origin products
    filtered = client.get("/api/products?source=shopify", headers=headers)
    assert filtered.status_code == 200
    assert [row["id"] for row in filtered.json()] == [p_shopify]

    # Order detail includes product_source on line items
    detail = client.get(f"/api/orders/{o2}", headers=headers)
    assert detail.status_code == 200
    line_sources = {it["product_id"]: it["product_source"] for it in detail.json()["line_items"]}
    assert line_sources[p_courier] == "courier_import"
    assert line_sources[p_shopify] == "shopify"
