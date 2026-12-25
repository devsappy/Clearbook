"""
Regression tests for security hardening, webhook signature checks, SSRF protection,
RBAC boundaries, closed-account lockout, cross-DB supplier statements, exports,
Daraz integration, and Admin Console API contracts.
"""
import base64
import hashlib
import hmac
import json
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.db.session import open_db, one, insert
from app.domain.merchants import create_merchant, create_user, create_cash_account, create_supplier
from app.domain.products import upsert_product
from app.domain.orders import create_order
from app.domain.entries import record_purchase, record_supplier_payment
from app.lib.dates import reset_clock, today, now_iso

client = TestClient(app)


@pytest.fixture(autouse=True)
def setup_db():
    client.cookies.clear()
    open_db(":memory:")
    reset_clock()


def _seed_org():
    m_id = create_merchant({'name': 'Security Test Store', 'phone': '01711111111'})
    owner_id = create_user(m_id, {
        'name': 'Owner User',
        'email': 'owner@sec.bd',
        'role': 'agency_owner',
        'password': 'password123',
    })
    mgr_id = create_user(m_id, {
        'name': 'Manager User',
        'email': 'manager@sec.bd',
        'role': 'manager',
        'password': 'password123',
    })
    acc_id = create_user(m_id, {
        'name': 'Accountant User',
        'email': 'accountant@sec.bd',
        'role': 'accountant',
        'password': 'password123',
    })
    admin_id = create_user(m_id, {
        'name': 'Super Admin',
        'email': 'super@sec.bd',
        'role': 'super_admin',
        'password': 'password123',
    })
    bank_id = create_cash_account(m_id, {
        'name': 'DBBL Corporate',
        'kind': 'bank',
        'opening_balance': 5000000,
        'is_default': True,
    }, f'user:{owner_id}')
    bkash_id = create_cash_account(m_id, {
        'name': 'bKash Merchant',
        'kind': 'bkash',
        'opening_balance': 1000000,
    }, f'user:{owner_id}')
    sup_id = create_supplier(m_id, {'name': 'Dhaka Fabrics', 'phone': '01800000001'})
    prod_id = upsert_product(m_id, {
        'name': 'Test Panjabi',
        'sku': 'SEC-PNJ-01',
        'selling_price': 150000,
        'purchase_price': 70000,
        'stock_qty': 20,
    }, {'source': 'manual', 'actor': f'user:{owner_id}'})
    return {
        'm_id': m_id,
        'owner_id': owner_id,
        'mgr_id': mgr_id,
        'acc_id': acc_id,
        'admin_id': admin_id,
        'bank_id': bank_id,
        'bkash_id': bkash_id,
        'sup_id': sup_id,
        'prod_id': prod_id,
    }


def _login(email: str):
    res = client.post("/api/auth/login", json={'email': email, 'password': 'password123'})
    assert res.status_code == 200


def test_webhook_hmac_cannot_be_bypassed_by_omitting_header(monkeypatch):
    env = _seed_org()
    monkeypatch.setenv("WHATSAPP_APP_SECRET", "wa_top_secret")
    wa_body = {"entry": []}
    assert client.post("/webhooks/whatsapp", json=wa_body).status_code == 401
    assert client.post("/webhooks/whatsapp", json=wa_body, headers={"X-Hub-Signature-256": "sha256=deadbeef"}).status_code == 401
    raw = json.dumps(wa_body).encode("utf-8")
    good_sig = "sha256=" + hmac.new(b"wa_top_secret", raw, hashlib.sha256).hexdigest()
    assert client.post("/webhooks/whatsapp", content=raw, headers={"Content-Type": "application/json", "X-Hub-Signature-256": good_sig}).status_code == 200

    monkeypatch.setenv("SHOPIFY_WEBHOOK_SECRET", "sh_env_secret")
    assert client.post(f"/webhooks/shopify?merchant_id={env['m_id']}", json={"id": 1, "line_items": []}).status_code == 401
    sh_payload = {
        "id": 123,
        "order_number": 9001,
        "customer": {"first_name": "Rafi", "last_name": "Hasan", "phone": "01711009988"},
        "line_items": [{"id": 1, "product_id": env['prod_id'], "sku": "SEC-PNJ-01", "title": "Test Panjabi", "quantity": 1, "price": "1500.00"}],
    }
    sh_raw = json.dumps(sh_payload).encode("utf-8")
    sh_sig = base64.b64encode(hmac.new(b"sh_env_secret", sh_raw, hashlib.sha256).digest()).decode("utf-8")
    assert client.post(f"/webhooks/shopify?merchant_id={env['m_id']}", content=sh_raw, headers={"Content-Type": "application/json", "X-Shopify-Hmac-Sha256": sh_sig}).status_code == 200


def test_ssrf_urls_rejected_on_integrations_and_pos():
    _seed_org()
    _login("owner@sec.bd")

    bad_urls = [
        "http://127.0.0.1:8000",
        "http://169.254.169.254/latest/meta-data/",
        "http://localhost:3000",
        "http://10.0.0.1/admin",
        "file:///etc/passwd",
    ]
    for u in bad_urls:
        assert client.post("/api/integrations/shopify", json={"store_url": u}).status_code == 400
        assert client.post("/api/integrations/woocommerce", json={"store_url": u}).status_code == 400
        assert client.post("/api/integrations/custom-website", json={"store_url": u}).status_code == 400
        assert client.post("/api/pos/pull-website", json={"store_url": u, "platform": "custom"}).status_code == 400


def test_rbac_boundaries_and_exports():
    env = _seed_org()
    # Create an order and supplier payment for export & statement checks
    create_order(env['m_id'], {
        'customer_name': 'Sabbir',
        'customer_phone': '01755555555',
        'courier': 'pathao',
        'items': [{'product_id': env['prod_id'], 'qty': 1, 'unit_price': 150000}],
    }, {'source': 'manual', 'actor': f"user:{env['owner_id']}"})
    record_purchase(env['m_id'], {
        'productId': env['prod_id'],
        'qty': 10,
        'unitCost': 65000,
        'supplierId': env['sup_id'],
        'paidAmount': 0,
    }, {'source': 'manual', 'actor': f"user:{env['owner_id']}"})
    record_supplier_payment(env['m_id'], {
        'supplierId': env['sup_id'],
        'amount': 200000,
        'cashAccountId': env['bkash_id'],
        'note': 'Advance via bKash',
    }, {'source': 'manual', 'actor': f"user:{env['owner_id']}"})

    # 1. Manager RBAC blocks
    _login("manager@sec.bd")
    assert client.post("/api/purchases", json={'product_id': env['prod_id'], 'qty': 1, 'unit_cost': 500}).status_code == 403
    assert client.post("/api/supplier-payments", json={'supplier_id': env['sup_id'], 'amount': 100}).status_code == 403
    assert client.post("/api/transfers", json={'amount': 100, 'from_account_id': env['bank_id'], 'to_account_id': env['bkash_id']}).status_code == 403
    assert client.post("/api/withdrawals", json={'amount': 100}).status_code == 403
    assert client.post("/api/cash-accounts", json={'name': 'Petty', 'kind': 'cash'}).status_code == 403
    assert client.get("/api/export/ledger").status_code == 403
    assert client.get("/api/export/products").status_code == 403
    assert client.patch(f"/api/products/{env['prod_id']}/price", json={'selling_price': 2000}).status_code == 403
    assert client.get(f"/api/products/{env['prod_id']}/history").status_code == 403
    assert client.put("/api/merchants/settings", json={'business_profile': {'business_name': 'Hacked'}}).status_code == 403
    assert client.post("/api/merchants/close", json={'confirmation_name': 'Security Test Store'}).status_code == 403
    # Manager CAN export orders CSV
    ord_csv = client.get("/api/export/orders")
    assert ord_csv.status_code == 200
    assert "Sabbir" in ord_csv.text

    # 2. Accountant RBAC blocks & allows
    _login("accountant@sec.bd")
    assert client.post("/api/withdrawals", json={'amount': 100}).status_code == 403
    assert client.post(f"/api/products/{env['prod_id']}/stock", json={'qty': 1}).status_code == 403
    assert client.post(f"/api/products/{env['prod_id']}/stock-adjustment", json={'counted_qty': 10}).status_code == 403
    assert client.get("/api/export/products").status_code == 403
    assert client.get(f"/api/products/{env['prod_id']}/history").status_code == 403
    assert client.get("/api/export/ledger").status_code == 200

    # 3. Owner unmasked access & Supplier statement method resolution
    _login("owner@sec.bd")
    assert client.get("/api/export/products").status_code == 200
    settings = client.get("/api/merchants/settings").json()
    assert settings["subscription"]["stores_count"] == 1

    stmt = client.get(f"/api/suppliers/{env['sup_id']}/statement").json()
    assert len(stmt["batches"]) >= 1
    payment_rows = [r for r in stmt["running_ledger"] if r["entry"] == "Payment"]
    assert len(payment_rows) == 1
    assert payment_rows[0]["method"] == "Bkash"


def test_closed_merchant_locks_out_owner():
    _seed_org()
    _login("owner@sec.bd")
    close_res = client.post("/api/merchants/close", json={'confirmation_name': 'Security Test Store'})
    assert close_res.status_code == 200
    # Operational APIs now locked with 403
    assert client.get("/api/orders").status_code == 403
    assert client.get("/api/dashboard").status_code == 403
    # /api/me & logout still accessible
    assert client.get("/api/me").status_code == 200


def test_daraz_integration_and_admin_contracts():
    env = _seed_org()
    _login("owner@sec.bd")
    dz_conn = client.post("/api/integrations/daraz", json={'seller_id': 'BD9988', 'api_key': 'dz_k_1'})
    assert dz_conn.status_code == 200
    assert dz_conn.json()["platform"] == "daraz"
    dz_sync = client.post("/api/integrations/daraz/sync")
    assert dz_sync.status_code == 200
    assert dz_sync.json()["pulled_count"] > 0
    ov = client.get("/api/integrations/overview").json()
    dz_card = next(c for c in ov["cards"] if c["key"] == "daraz")
    assert dz_card["status"] == "connected"

    # Admin contract check
    _login("super@sec.bd")
    adm_ov = client.get("/api/admin/overview").json()
    assert "active_sessions_count" in adm_ov
    assert "live_activity" in adm_ov
    assert client.post("/api/admin/jobs/scale-workers", json={"count": 4}).status_code == 200
    assert client.post("/api/admin/exceptions/scan", json={}).status_code == 200
    assert client.put("/api/admin/settings/flags", json={"flags": {"whatsapp_bot": 100}}).status_code == 200
    assert client.post("/api/admin/settings/maintenance", json={"enabled": False}).status_code == 200


def test_dashboard_pnl_rbac_and_csv_formula_sanitization():
    env = _seed_org()
    from app.domain.orders import create_order

    create_order(
        env['m_id'],
        {
            'customer_name': '=CMD("calc")',
            'customer_phone': '+8801700000000',
            'address': 'Dhaka',
            'courier': 'pathao',
            'discount': 0,
            'shipping_charge': 6000,
            'advance_paid': 0,
            'items': [{'product_id': env['prod_id'], 'qty': 1, 'unit_price': 150000}],
            'source': 'manual',
        },
        {'source': 'manual', 'actor': 'test'},
    )

    _login("manager@sec.bd")
    assert client.get("/api/dashboard/pnl").status_code == 403
    ord_csv = client.get("/api/export/orders")
    assert ord_csv.status_code == 200
    assert "'=CMD(\"\"calc\"\")" in ord_csv.text or "'=CMD" in ord_csv.text

    _login("accountant@sec.bd")
    assert client.get("/api/dashboard/pnl").status_code == 403

    _login("owner@sec.bd")
    assert client.get("/api/dashboard/pnl").status_code == 200


def test_remember_me_and_password_change_and_reset_lifecycle():
    env = _seed_org()

    # remember_me=False -> session cookie without Max-Age
    res_sess = client.post(
        "/api/auth/login",
        json={"email": "owner@sec.bd", "password": "password123", "remember_me": False},
    )
    assert res_sess.status_code == 200
    set_cookie = res_sess.headers.get("set-cookie", "")
    assert "gm_session=" in set_cookie
    assert "max-age=" not in set_cookie.lower()

    # Create second session, then change password -> revokes other session
    tok_other = res_sess.cookies.get("gm_session")
    res_persist = client.post(
        "/api/auth/login",
        json={"email": "owner@sec.bd", "password": "password123", "remember_me": True},
    )
    assert res_persist.status_code == 200
    assert "max-age=" in res_persist.headers.get("set-cookie", "").lower()

    assert client.post(
        "/api/auth/change-password",
        json={"current_password": "wrong", "new_password": "newpass123"},
    ).status_code == 400
    assert client.post(
        "/api/auth/change-password",
        json={"current_password": "password123", "new_password": "newpass123"},
    ).status_code == 200

    # Other session revoked cleanly (protected /api/me returns 401; public session probe returns 200)
    client.cookies.set("gm_session", tok_other)
    assert client.get("/api/me").status_code == 401
    sess_revoked = client.get("/api/auth/session")
    assert sess_revoked.status_code == 200
    assert sess_revoked.json()["authenticated"] is False

    # Sign in with new password works
    client.cookies.clear()
    login_new = client.post(
        "/api/auth/login",
        json={"email": "owner@sec.bd", "password": "newpass123"},
    )
    assert login_new.status_code == 200
    sess_active = client.get("/api/auth/session")
    assert sess_active.status_code == 200
    assert sess_active.json()["authenticated"] is True

    # Forgot & reset password token flow (uniform non-enumerating response)
    assert client.post(
        "/api/auth/forgot-password",
        json={"identifier": "nobody@sec.bd"},
    ).status_code == 200
    assert client.post(
        "/api/auth/forgot-password",
        json={"identifier": "owner@sec.bd"},
    ).status_code == 200

    # Insert known reset token hash to exercise reset validation and replay protection
    import hashlib, secrets
    from datetime import datetime, timezone, timedelta
    from app.db.session import insert, run as db_run
    from app.lib.dates import now_iso

    raw_tok = secrets.token_urlsafe(16)
    db_run("DELETE FROM password_resets WHERE user_id = ?", env["owner_id"])
    insert(
        "password_resets",
        {
            "token_hash": hashlib.sha256(raw_tok.encode("utf-8")).hexdigest(),
            "user_id": env["owner_id"],
            "expires_at": (datetime.now(timezone.utc) + timedelta(minutes=15)).isoformat(),
            "created_at": now_iso(),
        },
    )
    assert client.post(
        "/api/auth/reset-password",
        json={"token": raw_tok, "new_password": "resetpass99"},
    ).status_code == 200
    # Replay rejected
    assert client.post(
        "/api/auth/reset-password",
        json={"token": raw_tok, "new_password": "resetpass99"},
    ).status_code == 400
    # Login works with reset password
    assert client.post(
        "/api/auth/login",
        json={"email": "owner@sec.bd", "password": "resetpass99"},
    ).status_code == 200


def test_webhook_courier_fail_closed_replay_and_dedupe(monkeypatch):
    import time
    from app.db.session import one as db_one

    env = _seed_org()
    monkeypatch.delenv("COURIER_WEBHOOK_SECRET", raising=False)

    # Missing merchant/API key must fail closed
    assert client.post("/webhooks/courier", json={"consignment_id": "CN-SEC-01"}).status_code == 401
    # Merchant ID without X-API-Key or X-Webhook-Secret must also fail closed
    assert client.post(
        "/webhooks/courier",
        json={"merchant_id": env["m_id"], "consignment_id": "CN-SEC-01"},
    ).status_code == 401

    api_key = db_one("SELECT api_key FROM merchants WHERE id = ?", env["m_id"])["api_key"]
    _login("owner@sec.bd")
    ord_res = client.post(
        "/api/orders",
        json={
            "customer_name": "Webhook Buyer",
            "customer_phone": "+8801711000099",
            "address": "Dhaka",
            "courier": "pathao",
            "consignment_id": "CN-SEC-99",
            "items": [{"product_id": env["prod_id"], "name": "Test Panjabi", "qty": 1, "unit_price": 1500.0}],
        },
    )
    assert ord_res.status_code == 200

    # Stale timestamp outside replay window rejected
    stale_res = client.post(
        "/webhooks/courier",
        json={"consignment_id": "CN-SEC-99", "status": "delivered"},
        headers={"X-API-Key": api_key, "X-Webhook-Timestamp": "1000000000"},
    )
    assert stale_res.status_code == 401

    # Fresh request succeeds and duplicate delivery ID is deduplicated
    fresh_headers = {
        "X-API-Key": api_key,
        "X-Webhook-Timestamp": str(int(time.time())),
        "X-Webhook-ID": "courier-dedup-1",
    }
    first_res = client.post(
        "/webhooks/courier",
        json={"consignment_id": "CN-SEC-99", "status": "delivered"},
        headers=fresh_headers,
    )
    assert first_res.status_code == 200
    assert first_res.json().get("ok") is True

    replay_res = client.post(
        "/webhooks/courier",
        json={"consignment_id": "CN-SEC-99", "status": "delivered"},
        headers=fresh_headers,
    )
    assert replay_res.status_code == 200
    assert replay_res.json().get("duplicate") is True


def test_upload_size_limit_returns_413():
    _seed_org()
    _login("owner@sec.bd")
    oversized = b"a" * (10 * 1024 * 1024 + 64)

    r1 = client.post(
        "/api/orders/import-courier-csv",
        files={"file": ("oversized.csv", oversized, "text/csv")},
        data={"courier": "pathao"},
    )
    assert r1.status_code == 413

    r2 = client.post(
        "/api/settlements/preview",
        files={"file": ("oversized.csv", oversized, "text/csv")},
        data={"courier": "steadfast"},
    )
    assert r2.status_code == 413


def test_csrf_cross_origin_and_security_headers():
    _seed_org()
    _login("owner@sec.bd")

    me = client.get("/api/me")
    assert me.status_code == 200
    assert me.headers.get("x-content-type-options") == "nosniff"
    assert me.headers.get("x-frame-options") == "DENY"

    bad_csrf = client.post(
        "/api/expenses",
        json={"head": "rent", "amount": 100.0},
        headers={"Origin": "https://evil.example"},
    )
    assert bad_csrf.status_code == 403

    same_origin = client.post(
        "/api/expenses",
        json={"head": "rent", "amount": 100.0},
        headers={"Origin": "http://testserver"},
    )
    assert same_origin.status_code == 200


def test_fiscal_period_lock_and_idempotency_keys():
    from app.db.session import one as db_one
    from app.domain.orders import create_order

    env = _seed_org()
    _login("owner@sec.bd")

    before_exp = db_one("SELECT COUNT(*) AS c FROM journals WHERE merchant_id = ? AND kind = 'expense'", env["m_id"])["c"]
    r1 = client.post(
        "/api/expenses",
        json={"head": "rent", "amount": 250.0, "cash_account_id": env["bank_id"]},
        headers={"Idempotency-Key": "exp-idem-1"},
    )
    assert r1.status_code == 200
    r2 = client.post(
        "/api/expenses",
        json={"head": "rent", "amount": 250.0, "cash_account_id": env["bank_id"]},
        headers={"Idempotency-Key": "exp-idem-1"},
    )
    assert r2.status_code == 200
    assert r2.json()["id"] == r1.json()["id"]
    after_exp = db_one("SELECT COUNT(*) AS c FROM journals WHERE merchant_id = ? AND kind = 'expense'", env["m_id"])["c"]
    assert after_exp == before_exp + 1

    p1 = client.post(
        "/api/pos/checkout",
        json={"items": [{"product_id": env["prod_id"], "qty": 1, "unit_price": 1500.0}], "payment_method": "cash"},
        headers={"Idempotency-Key": "pos-idem-1"},
    )
    assert p1.status_code == 200
    p2 = client.post(
        "/api/pos/checkout",
        json={"items": [{"product_id": env["prod_id"], "qty": 1, "unit_price": 1500.0}], "payment_method": "cash"},
        headers={"Idempotency-Key": "pos-idem-1"},
    )
    assert p2.status_code == 200
    assert p2.json()["order_id"] == p1.json()["order_id"]
    assert p2.json()["receipt_no"] == p1.json()["receipt_no"]

    # Hard lock through 2026-10-31 blocks owner and domain entries on/before that date
    assert client.put(
        "/api/merchants/settings",
        json={"fiscal": {"locked_until": "2026-10-31"}},
    ).status_code == 200

    locked_exp = client.post(
        "/api/expenses",
        json={"head": "rent", "amount": 100.0, "date": "2026-10-15"},
    )
    assert locked_exp.status_code == 400
    assert "locked through 2026-10-31" in locked_exp.json()["detail"]

    with pytest.raises(ValueError):
        create_order(
            env["m_id"],
            {
                "customer_name": "Locked Date Buyer",
                "order_date": "2026-10-20",
                "items": [{"product_id": env["prod_id"], "qty": 1, "unit_price": 150000}],
            },
            {"source": "manual", "actor": "test"},
        )

    # Unlock explicit date, then verify non-owner is blocked on closed prior month
    assert client.put(
        "/api/merchants/settings",
        json={"fiscal": {"locked_until": "", "books_close": "Last day of each month"}},
    ).status_code == 200
    _login("accountant@sec.bd")
    prior_res = client.post(
        "/api/expenses",
        json={"head": "rent", "amount": 100.0, "date": "2025-01-15"},
    )
    assert prior_res.status_code == 400
    assert "owner approval" in prior_res.json()["detail"]


def test_recurring_expense_scheduler_once():
    from app.lib.scheduler import run_due_recurring_expenses_once

    env = _seed_org()
    _login("owner@sec.bd")
    rec = client.post(
        "/api/expenses/recurring",
        json={
            "head": "rent",
            "name": "Warehouse Rent",
            "amount": 5000.0,
            "posts_on_day": 1,
            "cash_account_id": env["bank_id"],
        },
    )
    assert rec.status_code == 200

    res1 = run_due_recurring_expenses_once("2026-11-05")
    assert res1["posted"] >= 1

    res2 = run_due_recurring_expenses_once("2026-11-06")
    assert res2["posted"] == 0
    assert res2["skipped"] >= 1


def test_orders_settlements_and_recurring_idempotency():
    from app.db.session import one as db_one
    from app.domain.orders import apply_status

    env = _seed_org()
    _login("owner@sec.bd")

    before_orders = db_one("SELECT COUNT(*) AS c FROM orders WHERE merchant_id = ?", env["m_id"])["c"]
    o1 = client.post(
        "/api/orders",
        json={
            "customer_name": "Idem Buyer",
            "customer_phone": "+8801711122233",
            "address": "Dhaka",
            "courier": "steadfast",
            "consignment_id": "CN-STL-1",
            "items": [{"product_id": env["prod_id"], "name": "Test Panjabi", "qty": 1, "unit_price": 1500.0}],
        },
        headers={"Idempotency-Key": "ord-idem-1"},
    )
    assert o1.status_code == 200
    o2 = client.post(
        "/api/orders",
        json={
            "customer_name": "Idem Buyer",
            "customer_phone": "+8801711122233",
            "address": "Dhaka",
            "courier": "steadfast",
            "consignment_id": "CN-STL-1",
            "items": [{"product_id": env["prod_id"], "name": "Test Panjabi", "qty": 1, "unit_price": 1500.0}],
        },
        headers={"Idempotency-Key": "ord-idem-1"},
    )
    assert o2.status_code == 200
    assert o2.json()["id"] == o1.json()["id"]
    after_orders = db_one("SELECT COUNT(*) AS c FROM orders WHERE merchant_id = ?", env["m_id"])["c"]
    assert after_orders == before_orders + 1

    apply_status(env["m_id"], o1.json()["id"], "delivered", {"source": "manual", "actor": "test"})

    r1 = client.post(
        "/api/expenses/recurring",
        json={"head": "rent", "name": "Studio Rent", "amount": 2500.0, "posts_on_day": 5},
        headers={"Idempotency-Key": "rec-idem-1"},
    )
    assert r1.status_code == 200
    r2 = client.post(
        "/api/expenses/recurring",
        json={"head": "rent", "name": "Studio Rent", "amount": 2500.0, "posts_on_day": 5},
        headers={"Idempotency-Key": "rec-idem-1"},
    )
    assert r2.status_code == 200
    assert r2.json()["id"] == r1.json()["id"]

    s1 = client.post(
        "/api/settlements/commit",
        json={
            "courier": "steadfast",
            "filename": "idem.csv",
            "rows": [{
                "consignment_id": "CN-STL-1",
                "status": "delivered",
                "cod_collected": 150000,
                "delivery_charge": 6000,
                "cod_fee": 0,
                "return_charge": 0,
                "settlement_date": today(),
            }],
        },
        headers={"Idempotency-Key": "stl-idem-1"},
    )
    assert s1.status_code == 200
    s2 = client.post(
        "/api/settlements/commit",
        json={
            "courier": "steadfast",
            "filename": "idem.csv",
            "rows": [{
                "consignment_id": "CN-STL-1",
                "status": "delivered",
                "cod_collected": 150000,
                "delivery_charge": 6000,
                "cod_fee": 0,
                "return_charge": 0,
                "settlement_date": today(),
            }],
        },
        headers={"Idempotency-Key": "stl-idem-1"},
    )
    assert s2.status_code == 200
    assert s2.json()["upload_id"] == s1.json()["upload_id"]
    uploads_cnt = db_one("SELECT COUNT(*) AS c FROM uploads WHERE merchant_id = ?", env["m_id"])["c"]
    assert uploads_cnt == 1


def test_rate_limiting_auth_and_webhooks(monkeypatch):
    from app.api.auth import _register_limiter, _reset_limiter
    from app.api.webhooks import _webhook_limiter

    _seed_org()
    monkeypatch.setattr(_register_limiter, "max_requests", 2)
    monkeypatch.setattr(_reset_limiter, "max_requests", 2)
    monkeypatch.setattr(_webhook_limiter, "max_requests", 2)
    _register_limiter.clear("testclient")
    _reset_limiter.clear("testclient")
    _webhook_limiter.clear("testclient")

    try:
        # Registration limiter
        client.post("/api/auth/register", json={"name": "A", "email": "bad", "password": "1"})
        client.post("/api/auth/register", json={"name": "B", "email": "bad2", "password": "1"})
        r3 = client.post("/api/auth/register", json={"name": "C", "email": "bad3", "password": "1"})
        assert r3.status_code == 429

        # Forgot-password limiter
        client.post("/api/auth/forgot-password", json={"identifier": "nobody@sec.bd"})
        client.post("/api/auth/forgot-password", json={"identifier": "nobody2@sec.bd"})
        fp3 = client.post("/api/auth/forgot-password", json={"identifier": "nobody3@sec.bd"})
        assert fp3.status_code == 429

        # Webhook limiter
        client.post("/webhooks/courier", json={"consignment_id": "X"})
        client.post("/webhooks/courier", json={"consignment_id": "Y"})
        w3 = client.post("/webhooks/courier", json={"consignment_id": "Z"})
        assert w3.status_code == 429
    finally:
        _register_limiter.clear("testclient")
        _reset_limiter.clear("testclient")
        _webhook_limiter.clear("testclient")


def test_scheduler_prunes_stale_tokens_and_keys():
    from app.db.session import one as db_one
    from app.lib.scheduler import prune_stale_tokens_and_keys

    env = _seed_org()
    old_ts = "2020-01-01T00:00:00+00:00"
    fresh_ts = now_iso()

    insert("idempotency_keys", {
        "idem_key": "stale-key",
        "merchant_id": env["m_id"],
        "endpoint": "POST:/api/expenses",
        "response_json": "{}",
        "created_at": old_ts,
    })
    insert("idempotency_keys", {
        "idem_key": "fresh-key",
        "merchant_id": env["m_id"],
        "endpoint": "POST:/api/expenses",
        "response_json": "{}",
        "created_at": fresh_ts,
    })
    insert("webhook_deliveries", {
        "delivery_key": "courier:stale-deliv",
        "provider": "courier",
        "merchant_id": env["m_id"],
        "received_at": old_ts,
    })
    insert("webhook_deliveries", {
        "delivery_key": "courier:fresh-deliv",
        "provider": "courier",
        "merchant_id": env["m_id"],
        "received_at": fresh_ts,
    })

    pruned = prune_stale_tokens_and_keys(retention_days=7)
    assert pruned["idempotency_keys"] >= 1
    assert pruned["webhook_deliveries"] >= 1
    assert db_one("SELECT 1 FROM idempotency_keys WHERE idem_key = ?", "stale-key") is None
    assert db_one("SELECT 1 FROM idempotency_keys WHERE idem_key = ?", "fresh-key") is not None
    assert db_one("SELECT 1 FROM webhook_deliveries WHERE delivery_key = ?", "courier:stale-deliv") is None
    assert db_one("SELECT 1 FROM webhook_deliveries WHERE delivery_key = ?", "courier:fresh-deliv") is not None


def test_password_change_and_reset_rate_limited(monkeypatch):
    from app.api.auth import _password_change_limiter, _reset_limiter

    env = _seed_org()
    _login("owner@sec.bd")
    monkeypatch.setattr(_password_change_limiter, "max_requests", 2)
    monkeypatch.setattr(_reset_limiter, "max_requests", 2)
    pc_key = f"{env['owner_id']}:testclient"
    _password_change_limiter.clear(pc_key)
    _reset_limiter.clear("testclient")

    try:
        assert client.post(
            "/api/auth/change-password",
            json={"current_password": "wrong", "new_password": "newpass123"},
        ).status_code == 400
        assert client.post(
            "/api/auth/change-password",
            json={"current_password": "wrong", "new_password": "newpass123"},
        ).status_code == 400
        assert client.post(
            "/api/auth/change-password",
            json={"current_password": "wrong", "new_password": "newpass123"},
        ).status_code == 429

        assert client.post(
            "/api/auth/reset-password",
            json={"token": "bad-token-1", "new_password": "newpass123"},
        ).status_code == 400
        assert client.post(
            "/api/auth/reset-password",
            json={"token": "bad-token-2", "new_password": "newpass123"},
        ).status_code == 400
        assert client.post(
            "/api/auth/reset-password",
            json={"token": "bad-token-3", "new_password": "newpass123"},
        ).status_code == 429
    finally:
        _password_change_limiter.clear(pc_key)
        _reset_limiter.clear("testclient")


def test_admin_jobs_live_dispatch_and_dynamic_scaling():
    from app.db.session import one as db_one
    from app.lib.scheduler import prune_stale_tokens_and_keys

    env = _seed_org()
    _login("owner@sec.bd")
    assert client.post(
        "/api/expenses/recurring",
        json={"head": "rent", "name": "Ops Rent", "amount": 1000.0, "posts_on_day": 1},
    ).status_code == 200

    insert("scheduled_jobs", {
        "job_key": "exception_scan",
        "name": "Exception Scanner",
        "frequency": "1h",
        "status": "failed",
        "consecutive_failures": 1,
        "updated_at": now_iso(),
    })
    insert("scheduled_jobs", {
        "job_key": "recurring_expense_post",
        "name": "Recurring Expenses",
        "frequency": "daily",
        "status": "ok",
        "consecutive_failures": 0,
        "updated_at": now_iso(),
    })
    insert("sessions", {
        "token": "expired-session-tok",
        "user_id": env["owner_id"],
        "created_at": "2020-01-01T00:00:00+00:00",
        "expires_at": "2020-01-02T00:00:00+00:00",
    })

    _login("super@sec.bd")
    jobs_res = client.get("/api/admin/jobs")
    assert jobs_res.status_code == 200
    jobs_body = jobs_res.json()
    assert "Scaling worker pool by 2 workers will clear backlog in 8 minutes" not in jobs_body["scaling_suggestion"]

    retry_scan = client.post("/api/admin/jobs/exception_scan/retry")
    assert retry_scan.status_code == 200
    assert retry_scan.json()["dispatched"] is True
    assert retry_scan.json()["status"] == "ok"
    assert retry_scan.json()["result"]["scanned"] >= 1
    assert db_one("SELECT status FROM scheduled_jobs WHERE job_key = ?", "exception_scan")["status"] == "ok"

    retry_rec = client.post("/api/admin/jobs/recurring_expense_post/retry")
    assert retry_rec.status_code == 200
    assert retry_rec.json()["dispatched"] is True
    assert retry_rec.json()["result"]["posted"] >= 1

    pruned = prune_stale_tokens_and_keys(retention_days=7)
    assert pruned["sessions"] >= 1
    assert db_one("SELECT 1 FROM sessions WHERE token = ?", "expired-session-tok") is None


def test_universal_currency_defaults_and_settings_switching():
    from app.lib.money import parse_minor_units, format_money

    assert parse_minor_units("$1,250.50") == 125050
    assert parse_minor_units("€99.95") == 9995
    assert parse_minor_units("£42") == 4200
    assert parse_minor_units("৳1,500") == 150000
    assert parse_minor_units("JPY 2500") == 250000

    assert format_money(125050, "USD") == "$1,250.50"
    assert format_money(9995, "EUR") == "€99.95"
    assert format_money(15555000, "BDT", show_decimals=False) == "৳1,55,550"
    assert format_money(250000, "JPY") == "¥2,500"

    _seed_org()
    _login("owner@sec.bd")

    me = client.get("/api/me").json()
    assert me["merchant"]["currency"] == "USD"
    assert me["merchant"]["currency_symbol"] == "$"

    s0 = client.get("/api/merchants/settings").json()
    assert s0["currency"] == "USD"
    assert s0["currency_symbol"] == "$"
    assert any(c["code"] == "EUR" for c in s0["supported_currencies"])

    upd = client.put("/api/merchants/settings", json={"currency": "EUR"}).json()
    assert upd["currency"] == "EUR"
    assert upd["currency_symbol"] == "€"

    me_eur = client.get("/api/me").json()
    assert me_eur["merchant"]["currency"] == "EUR"
    assert me_eur["merchant"]["currency_symbol"] == "€"

    dash_eur = client.get("/api/dashboard").json()
    assert dash_eur["currency"] == "EUR"
    assert dash_eur["currency_symbol"] == "€"
    assert dash_eur["analytics_bento"]["currency"] == "EUR"

    upd_bdt = client.put("/api/merchants/settings", json={"currency": "BDT"}).json()
    assert upd_bdt["currency"] == "BDT"
    assert upd_bdt["currency_symbol"] == "৳"

    bad = client.put("/api/merchants/settings", json={"currency": "XYZ"})
    assert bad.status_code == 400


def test_dashboard_analytics_bento_empty_and_live_orders():
    from app.domain.orders import apply_status

    env = _seed_org()
    _login("owner@sec.bd")

    # 1. Empty store returns safe zeroed bento contract
    empty_dash = client.get("/api/dashboard").json()
    bento_empty = empty_dash["analytics_bento"]
    assert bento_empty["currency"] == "USD"
    assert bento_empty["revenue"]["value"] == 0
    assert len(bento_empty["revenue"]["series"]) >= 2
    assert len(bento_empty["sessions"]["desktop"][0]) == 25
    assert len(bento_empty["sessions"]["mobile"][0]) == 25
    assert [p["label"] for p in bento_empty["categories"]["periods"]] == ["Weekly", "Monthly", "Yearly"]
    assert bento_empty["categories"]["items"] == []
    assert len(bento_empty["seasonality"]["years"]) == 2
    assert len(bento_empty["seasonality"]["years"][0]["values"]) == 12

    # 2. Deliver one Web Store order (store_api) and one POS Retail order (/api/pos/checkout)
    o_web = create_order(env["m_id"], {
        "customer_name": "Web Buyer",
        "customer_phone": "01710000001",
        "courier": "pathao",
        "items": [{"product_id": env["prod_id"], "qty": 2, "unit_price": 150000}],
    }, {"source": "store_api", "actor": f"user:{env['owner_id']}"})
    apply_status(env["m_id"], o_web, "delivered", {
        "source": "store_api",
        "actor": f"user:{env['owner_id']}",
        "date": today(),
    })

    pos_res = client.post("/api/pos/checkout", json={
        "customer_name": "POS Buyer",
        "customer_phone": "01710000002",
        "payment_method": "cash",
        "items": [{"product_id": env["prod_id"], "qty": 1, "unit_price": 1500}],
    })
    assert pos_res.status_code == 200

    live_dash = client.get("/api/dashboard").json()
    bento = live_dash["analytics_bento"]
    assert bento["revenue"]["value"] >= 4500
    assert bento["sessions"]["value"] >= 2
    assert sum(bento["sessions"]["desktop"][0][:24]) >= 1
    assert sum(bento["sessions"]["mobile"][0][:24]) >= 1
    assert any(it["name"] == "Test Panjabi" for it in bento["categories"]["items"])
    assert bento["seasonality"]["years"][0]["stats"][1]["value"] >= 4500

