from datetime import datetime, timezone
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.db.session import open_db
from app.domain.merchants import create_merchant, create_user
from app.domain.orders import create_order, apply_status
from app.domain.products import upsert_product
from app.lib.dates import reset_clock, set_clock


@pytest.fixture(autouse=True)
def setup():
    open_db(":memory:")
    reset_clock()
    set_clock(lambda: datetime(2026, 12, 20, 12, 0, tzinfo=timezone.utc))
    yield
    reset_clock()


def test_assistant_requires_auth():
    client = TestClient(app)
    assert client.get("/api/assistant/prompts").status_code == 401
    assert client.post("/api/assistant/ask", json={"question": "What is my net profit?"}).status_code == 401


def test_assistant_owner_gets_cited_live_data_and_rbac_isolates_manager():
    m_a = create_merchant({"name": "Alpha Commerce", "currency": "USD"})
    create_user(m_a, {"phone": "01811111111", "role": "agency_owner", "full_name": "Owner A", "password": "pass_owner_123"})
    create_user(m_a, {"phone": "01822222222", "role": "manager", "full_name": "Manager A", "password": "pass_mgr_123"})

    prod_id = upsert_product(
        m_a,
        {"name": "Merino Jacket", "sku": "MJ-01", "selling_price": 12000, "purchase_price": 5000, "stock_qty": 10},
        {"actor": "owner_a"},
    )
    ord_id = create_order(
        m_a,
        {
            "customer_name": "Tariqul",
            "courier": "pathao",
            "order_date": "2026-12-10",
            "items": [{"product_id": prod_id, "qty": 1, "unit_price": 12000}],
        },
        {"actor": "owner_a"},
    )
    apply_status(m_a, ord_id, "delivered", {"date": "2026-12-12", "actor": "owner_a"})

    # Tenant B should remain isolated
    m_b = create_merchant({"name": "Beta Store", "currency": "USD"})
    create_user(m_b, {"phone": "01833333333", "role": "agency_owner", "full_name": "Owner B", "password": "pass_owner_b"})
    upsert_product(
        m_b,
        {"name": "Secret Gadget B", "sku": "SG-99", "selling_price": 99000, "purchase_price": 10000, "stock_qty": 5},
        {"actor": "owner_b"},
    )

    owner_client = TestClient(app)
    assert owner_client.post("/api/auth/login", json={"phone": "01811111111", "password": "pass_owner_123"}).status_code == 200

    prompts_res = owner_client.get("/api/assistant/prompts")
    assert prompts_res.status_code == 200
    assert len(prompts_res.json()["prompts"]) >= 3

    ask_profit = owner_client.post("/api/assistant/ask", json={"question": "What is my confirmed net profit this month?"})
    assert ask_profit.status_code == 200
    body = ask_profit.json()
    assert body["currency"] == "USD"
    assert len(body["sources"]) == 5
    source_ids = {s["id"] for s in body["sources"]}
    assert {"pnl", "orders", "attention", "products", "cash"}.issubset(source_ids)
    assert len(body["answer"]) >= 1
    assert any("pnl" in (s.get("cite") or []) for s in body["answer"])
    full_text = " ".join(s["text"] for s in body["answer"])
    assert "Secret Gadget B" not in full_text
    assert "Restricted" not in full_text

    # Manager must not see profit/margins or liquid cash details
    mgr_client = TestClient(app)
    assert mgr_client.post("/api/auth/login", json={"phone": "01822222222", "password": "pass_mgr_123"}).status_code == 200

    mgr_prompts = mgr_client.get("/api/assistant/prompts").json()["prompts"]
    assert all("cash do i have" not in p.lower() for p in mgr_prompts)

    mgr_profit = mgr_client.post("/api/assistant/ask", json={"question": "Show me gross profit and net margin"}).json()
    mgr_text = " ".join(s["text"] for s in mgr_profit["answer"])
    assert "masked for the manager role" in mgr_text.lower()
    pnl_source = next(s for s in mgr_profit["sources"] if s["id"] == "pnl")
    assert "restricted" in pnl_source["excerpt"].lower()

    mgr_cash = mgr_client.post("/api/assistant/ask", json={"question": "How much cash balance is in the bank?"}).json()
    assert "restricted for the manager role" in " ".join(s["text"] for s in mgr_cash["answer"]).lower()
