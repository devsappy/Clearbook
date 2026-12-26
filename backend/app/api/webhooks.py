"""
Live Webhooks: Courier updates (Steadfast / Pathao), Store orders, and Meta WhatsApp Cloud API.
"""
import os
import hmac
import hashlib
import base64
import json
import time as _time
from fastapi import APIRouter, Depends, Request, HTTPException, Query, Response
from typing import Optional, Dict, Any
from app.db.session import one, insert
from app.domain.merchants import get_settings
from app.domain.universal_integrations import (
    decrypt_universal_secrets,
    get_universal_config,
    get_universal_spec,
)
from app.domain.orders import apply_status, upsert_order_from_store
from app.domain.exceptions import scan_merchant
from app.whatsapp.assistant import handle_incoming
from app.lib.events import event_bus
from app.lib.dates import today, now_iso
from app.lib.money import to_poisha
from app.lib.logger import get_logger
from app.lib.security import get_client_ip, SlidingWindowLimiter

_webhook_limiter = SlidingWindowLimiter(
    max_requests=int(os.getenv("WEBHOOK_RATE_LIMIT_PER_MIN", "120")),
    window_seconds=60,
)


def _rate_limit_webhook(request: Request) -> None:
    _webhook_limiter.check(get_client_ip(request), detail="too many webhook requests", increment=True)


router = APIRouter(prefix="/webhooks", tags=["Webhooks"], dependencies=[Depends(_rate_limit_webhook)])
logger = get_logger("webhooks")
MAX_WEBHOOK_SKEW_SECONDS = 300


def _verify_hmac_b64(secret: str, raw_body: bytes, header_val: Optional[str]) -> bool:
    if not header_val:
        return False
    digest = hmac.new(secret.encode('utf-8'), raw_body, hashlib.sha256).digest()
    computed = base64.b64encode(digest).decode('utf-8')
    return hmac.compare_digest(computed, header_val.strip())


def _enforce_replay_window(request: Request) -> None:
    """Reject stale signed webhooks when a timestamp header is supplied."""
    raw_ts = request.headers.get("x-webhook-timestamp") or request.headers.get("x-shopify-timestamp")
    if not raw_ts:
        return
    try:
        ts_val = float(raw_ts.strip())
    except ValueError:
        try:
            from datetime import datetime
            dt = datetime.fromisoformat(raw_ts.strip().replace("Z", "+00:00"))
            ts_val = dt.timestamp()
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid webhook timestamp header")
    if abs(_time.time() - ts_val) > MAX_WEBHOOK_SKEW_SECONDS:
        raise HTTPException(status_code=401, detail="Webhook timestamp outside replay tolerance")


def _extract_delivery_id(request: Request) -> Optional[str]:
    for hdr in (
        "x-shopify-webhook-id",
        "x-wc-webhook-delivery-id",
        "x-razorpay-event-id",
        "x-clearpay-event-id",
        "x-webhook-id",
    ):
        val = request.headers.get(hdr)
        if val and val.strip():
            return f"{hdr}:{val.strip()[:120]}"
    return None


def _is_duplicate_delivery(provider: str, request: Request, merchant_id: Optional[int]) -> bool:
    delivery_key = _extract_delivery_id(request)
    if not delivery_key:
        return False
    scoped_key = f"{provider}:{merchant_id or 'any'}:{delivery_key}"
    existing = one("SELECT delivery_key FROM webhook_deliveries WHERE delivery_key = ?", scoped_key)
    if existing:
        return True
    try:
        insert("webhook_deliveries", {
            "delivery_key": scoped_key,
            "provider": provider,
            "merchant_id": merchant_id,
            "received_at": now_iso(),
        })
    except Exception:
        return True
    return False


def _resolve_webhook_merchant(
    request: Request,
    query_merchant_id: Optional[int],
    payload: Optional[Dict[str, Any]] = None,
    require_explicit: bool = False,
) -> tuple[int, bool]:
    """Resolves merchant_id from X-API-Key, X-Merchant-Id, payload, or query param. Returns (merchant_id, authenticated_by_key)."""
    api_key_header = request.headers.get("x-api-key")
    if api_key_header:
        m = one("SELECT id FROM merchants WHERE api_key = ?", api_key_header.strip())
        if m:
            return m['id'], True
        raise HTTPException(status_code=401, detail="Invalid X-API-Key")

    m_raw = request.headers.get("x-merchant-id") or (payload or {}).get("merchant_id")
    if m_raw and str(m_raw).isdigit():
        m = one("SELECT id FROM merchants WHERE id = ?", int(m_raw))
        if m:
            return m['id'], False

    if query_merchant_id:
        m = one("SELECT id FROM merchants WHERE id = ?", int(query_merchant_id))
        if m:
            return m['id'], False

    if require_explicit:
        raise HTTPException(status_code=401, detail="Valid merchant identifier or X-API-Key required")
    return 1, False


@router.post("/courier")
async def courier_webhook(request: Request):
    _enforce_replay_window(request)
    payload = await request.json()
    merchant_raw = payload.get('merchant_id') or payload.get('merchant') or request.headers.get('X-Merchant-ID')
    merchant_id = None
    authed_key = False

    api_key_header = request.headers.get("X-API-Key")
    if api_key_header:
        m = one("SELECT id FROM merchants WHERE api_key = ?", api_key_header.strip())
        if not m:
            raise HTTPException(status_code=401, detail="Invalid X-API-Key")
        merchant_id = m['id']
        authed_key = True

    if not merchant_id and merchant_raw:
        if str(merchant_raw).isdigit():
            m = one("SELECT id FROM merchants WHERE id = ?", int(merchant_raw))
            if m:
                merchant_id = m['id']
        if not merchant_id:
            m = one("SELECT id FROM merchants WHERE api_key = ?", str(merchant_raw))
            if m:
                merchant_id = m['id']
                authed_key = True

    if not merchant_id:
        raise HTTPException(status_code=401, detail="Merchant identifier or X-API-Key required")

    secret = os.getenv("COURIER_WEBHOOK_SECRET")
    provided_secret = (request.headers.get("X-Webhook-Secret") or "").strip()
    if secret:
        if not provided_secret or not hmac.compare_digest(provided_secret, secret):
            raise HTTPException(status_code=403, detail="invalid webhook secret")
    elif not authed_key:
        courier_cfg = get_settings(merchant_id).get('integrations', {}).get('courier_website', {})
        merchant_row = one("SELECT api_key FROM merchants WHERE id = ?", merchant_id) or {}
        m_secret = courier_cfg.get('secret_key') or courier_cfg.get('api_secret') or merchant_row.get('api_key')
        if not m_secret or not provided_secret or not hmac.compare_digest(provided_secret, str(m_secret)):
            raise HTTPException(status_code=401, detail="invalid or missing webhook secret")

    if _is_duplicate_delivery("courier", request, merchant_id):
        return {"ok": True, "duplicate": True, "note": "delivery already processed"}

    cid = payload.get('consignment_id') or payload.get('consignmentId') or payload.get('tracking_code')
    if not cid:
        raise HTTPException(status_code=400, detail="consignment_id required")

    order = one(
        "SELECT * FROM orders WHERE merchant_id = ? AND (consignment_id = ? OR external_id = ?) LIMIT 1",
        merchant_id, str(cid), str(cid)
    )
    if not order:
        return {"ok": False, "error": f"order with consignment {cid} not found"}

    raw_status = (payload.get('status') or payload.get('delivery_status') or '').lower()
    mapped = None
    if 'delivered' in raw_status:
        mapped = 'delivered'
    elif 'return' in raw_status:
        mapped = 'returned'
    elif 'in_transit' in raw_status or 'picked' in raw_status:
        mapped = 'in_transit'
    elif 'cancel' in raw_status:
        mapped = 'cancelled'

    if mapped and mapped != order['status']:
        apply_status(merchant_id, order['id'], mapped, {
            'source': 'courier_api',
            'actor': 'courier_webhook',
            'date': today(),
        })
        scan_merchant(merchant_id)
        event_bus.broadcast('order_updated', {
            'orderId': order['id'],
            'oldStatus': order['status'],
            'newStatus': mapped,
            'source': 'webhook'
        }, merchant_id)
        return {"ok": True, "order_id": order['id'], "status": mapped}

    return {"ok": True, "order_id": order['id'], "status": order['status'], "note": "no status change"}

@router.post("/orders")
async def store_orders_webhook(request: Request, merchant_id: Optional[int] = Query(1)):
    body = await request.json()
    resolved_mid, authed_key = _resolve_webhook_merchant(request, merchant_id, body)
    merchant_id = resolved_mid

    secret = os.getenv("STORE_WEBHOOK_SECRET")
    if not secret:
        store_cfg = get_settings(merchant_id).get('integrations', {}).get('store_website', {})
        secret = store_cfg.get('webhook_secret') or store_cfg.get('api_secret')
    provided = request.headers.get("x-store-secret") or ""
    if secret and not authed_key:
        if not provided or not hmac.compare_digest(provided, str(secret)):
            raise HTTPException(status_code=401, detail="invalid store webhook secret")
    items = body.get('items', [])
    mapped_items = [{
        'external_product_id': it.get('external_product_id') or it.get('product_id'),
        'sku': it.get('sku'),
        'name': it.get('name'),
        'qty': int(it.get('qty', 1)),
        'unit_price': to_poisha(it.get('unit_price', 0))
    } for it in items]

    res = upsert_order_from_store(merchant_id, {
        'external_id': body.get('external_id') or body.get('id'),
        'order_date': body.get('order_date') or today(),
        'placed_at': body.get('placed_at') or now_iso(),
        'customer_name': body.get('customer_name'),
        'customer_phone': body.get('customer_phone'),
        'address': body.get('address'),
        'discount': to_poisha(body.get('discount', 0)) if body.get('discount') else 0,
        'shipping_charge': to_poisha(body.get('shipping_charge', 0)) if body.get('shipping_charge') else 0,
        'advance_paid': to_poisha(body.get('advance_paid', 0)) if body.get('advance_paid') else 0,
        'courier': body.get('courier'),
        'consignment_id': body.get('consignment_id'),
        'status': body.get('status', 'placed'),
        'items': mapped_items,
    }, {'source': 'store_api', 'actor': 'store:webhook'})

    scan_merchant(merchant_id)
    event_bus.broadcast('order_created', {'orderId': res['id'], 'created': res['created']}, merchant_id)
    return res

@router.post("/shopify")
async def shopify_orders_webhook(request: Request, merchant_id: Optional[int] = Query(1)):
    """
    Shopify Webhook receiver for orders/create, orders/updated, products/create,
    products/update, and products/delete.
    Verifies X-Shopify-Hmac-Sha256 against SHOPIFY_CLIENT_SECRET (Dev Dashboard app),
    SHOPIFY_WEBHOOK_SECRET, or per-merchant webhook_secret.
    """
    from app.db.session import all as db_all, update as db_update
    from app.domain.products import upsert_product, stock_qty
    from app.lib.security import decrypt_secret, normalize_myshopify_domain
    from app.lib.shopify import build_variant_items_from_rest_product
    from app.lib.audit import log_audit

    raw_body = await request.body()
    resolved_mid, authed_key = _resolve_webhook_merchant(request, merchant_id)
    merchant_id = resolved_mid

    # If no explicit X-API-Key or X-Merchant-Id header, try matching X-Shopify-Shop-Domain
    shop_domain = normalize_myshopify_domain(request.headers.get("x-shopify-shop-domain"))
    if not authed_key and shop_domain and not request.headers.get("x-merchant-id"):
        for m_row in db_all("SELECT id, settings FROM merchants"):
            try:
                cfg_s = json.loads(m_row["settings"]) if isinstance(m_row.get("settings"), str) else (m_row.get("settings") or {})
                sh_s = (cfg_s.get("integrations") or {}).get("shopify") or {}
                stored_my = normalize_myshopify_domain(sh_s.get("myshopify_domain") or sh_s.get("store_url"))
                if stored_my == shop_domain:
                    merchant_id = m_row["id"]
                    break
            except Exception:
                pass

    hmac_header = request.headers.get("x-shopify-hmac-sha256")
    shopify_cfg = {}
    try:
        shopify_cfg = get_settings(merchant_id).get('integrations', {}).get('shopify', {})
    except Exception:
        shopify_cfg = {}

    candidate_secrets = []
    for raw_sec in (
        os.getenv("SHOPIFY_CLIENT_SECRET"),
        os.getenv("SHOPIFY_WEBHOOK_SECRET"),
        shopify_cfg.get("webhook_secret"),
    ):
        if raw_sec:
            try:
                dec = decrypt_secret(str(raw_sec))
                if dec:
                    candidate_secrets.append(dec)
            except Exception:
                candidate_secrets.append(str(raw_sec))

    _enforce_replay_window(request)
    if candidate_secrets:
        if not any(_verify_hmac_b64(sec, raw_body, hmac_header) for sec in candidate_secrets):
            raise HTTPException(status_code=401, detail="Shopify HMAC signature missing or invalid")

    if _is_duplicate_delivery("shopify", request, merchant_id):
        return {"ok": True, "duplicate": True, "source": "shopify"}

    body = json.loads(raw_body.decode('utf-8') or "{}")
    topic = (request.headers.get("x-shopify-topic") or "orders/create").strip().lower()

    # Handle Product Create / Update Webhooks (all variants + stock reconciliation)
    if topic in ("products/create", "products/update"):
        variant_items = build_variant_items_from_rest_product(body, import_images=True, public_storefront=False)
        updated_ids = []
        ctx = {'source': 'shopify', 'actor': 'shopify:webhook'}
        for item in variant_items:
            p_id = upsert_product(merchant_id, {
                'external_id': item['external_id'],
                'sku': item['sku'],
                'name': item['name'],
                'selling_price': item['selling_price'],
                'stock_qty': item.get('stock_qty') or 0,
                'image_url': item.get('image_url'),
            }, ctx)
            # Reconcile stock delta for existing variants
            if item.get('stock_qty') is not None:
                from app.db.session import insert as db_insert
                cur_qty = stock_qty(p_id)
                delta = int(item['stock_qty']) - cur_qty
                if delta != 0:
                    db_insert('stock_movements', {
                        'merchant_id': merchant_id,
                        'product_id': p_id,
                        'qty': delta,
                        'reason': 'adjustment',
                        'movement_date': today(),
                        'source': 'store_api',
                        'created_by': 'shopify:webhook',
                        'created_at': now_iso(),
                    })
            db_update('products', p_id, {'active': bool(item.get('active', True)), 'updated_at': now_iso()})
            updated_ids.append(p_id)
        event_bus.broadcast('inventory_updated', {'merchantId': merchant_id, 'source': 'shopify', 'productIds': updated_ids}, merchant_id)
        log_audit(merchant_id=merchant_id, action='shopify_product_webhook', actor='shopify:webhook', entity='products', details={'topic': topic, 'count': len(updated_ids)})
        return {"ok": True, "topic": topic, "source": "shopify", "updated_count": len(updated_ids), "product_ids": updated_ids}

    # Handle Product Delete Webhook (soft-deactivate variants in active catalog)
    if topic == "products/delete":
        pid = str(body.get("id") or "").strip()
        if not pid:
            raise HTTPException(status_code=400, detail="Shopify product id required")
        matching = db_all(
            "SELECT id FROM products WHERE merchant_id = ? AND (external_id = ? OR external_id LIKE ?)",
            merchant_id, f"shopify_{pid}", f"shopify_{pid}:%"
        )
        for row in matching:
            db_update('products', row['id'], {'active': False, 'updated_at': now_iso()})
        event_bus.broadcast('inventory_updated', {'merchantId': merchant_id, 'source': 'shopify', 'deletedProductId': pid}, merchant_id)
        log_audit(merchant_id=merchant_id, action='shopify_product_deleted', actor='shopify:webhook', entity='products', entity_id=pid, details={'deactivated_count': len(matching)})
        return {"ok": True, "topic": topic, "source": "shopify", "deactivated_count": len(matching)}

    # Currency validation for Shopify Orders
    order_currency = body.get("currency")
    if order_currency and str(order_currency).strip().upper() != "BDT":
        raise HTTPException(status_code=400, detail=f"Unsupported order currency {order_currency}; Gross Management expects BDT.")

    # Map Shopify customer & address
    cust = body.get('customer') or {}
    shipping = body.get('shipping_address') or body.get('billing_address') or {}
    cust_name = (
        shipping.get('name') or
        f"{cust.get('first_name', '')} {cust.get('last_name', '')}".strip() or
        body.get('customer_name') or
        "Shopify Customer"
    )
    cust_phone = (
        shipping.get('phone') or
        cust.get('phone') or
        body.get('phone') or
        body.get('customer_phone') or
        ""
    )
    addr_parts = [shipping.get('address1'), shipping.get('address2'), shipping.get('city'), shipping.get('province'), shipping.get('zip')]
    addr_str = ", ".join([p for p in addr_parts if p]) or body.get('address') or ""

    # Map Shopify line items using exact Decimal `to_poisha`
    raw_items = body.get('line_items') or body.get('items') or []
    mapped_items = [{
        'external_product_id': f"shopify_{it.get('product_id')}:{it.get('variant_id')}" if (it.get('product_id') and it.get('variant_id')) else str(it.get('product_id') or it.get('variant_id') or it.get('id', '')),
        'sku': it.get('sku') or f"SH-{it.get('product_id') or it.get('id') or len(raw_items)}",
        'name': it.get('title') or it.get('name') or "Shopify Product",
        'qty': int(it.get('quantity') or it.get('qty') or 1),
        'unit_price': to_poisha(str(it.get('price') if it.get('price') is not None else (it.get('unit_price') if it.get('unit_price') is not None else 0)))
    } for it in raw_items]

    # Map financial figures via exact Decimal `to_poisha`
    discounts_raw = body.get('total_discounts') if body.get('total_discounts') is not None else (body.get('discount') or 0)
    shipping_set = body.get('total_shipping_price_set') or {}
    shipping_amt = (shipping_set.get('shop_money') or {}).get('amount') if isinstance(shipping_set, dict) else None
    if shipping_amt is None:
        shipping_amt = body.get('total_shipping') if body.get('total_shipping') is not None else (body.get('shipping_charge') or 0)

    fin_status = (body.get('financial_status') or '').lower()
    total_price_raw = body.get('total_price') if body.get('total_price') is not None else 0
    adv_raw = total_price_raw if fin_status in ('paid', 'partially_paid') else (body.get('advance_paid') or 0)

    ext_id = str(body.get('order_number') or body.get('name') or body.get('id') or body.get('external_id'))

    order_payload = {
        'external_id': ext_id,
        'order_date': (body.get('created_at') or today())[:10],
        'placed_at': body.get('created_at') or now_iso(),
        'customer_name': cust_name,
        'customer_phone': cust_phone,
        'address': addr_str,
        'discount': to_poisha(str(discounts_raw)),
        'shipping_charge': to_poisha(str(shipping_amt or 0)),
        'advance_paid': to_poisha(str(adv_raw or 0)),
        'courier': body.get('courier'),
        'consignment_id': body.get('consignment_id'),
        'status': 'placed',
        'items': mapped_items,
    }

    res = upsert_order_from_store(merchant_id, order_payload, {'source': 'shopify', 'actor': 'shopify:webhook'})

    scan_merchant(merchant_id)
    event_bus.broadcast('order_created', {'orderId': res['id'], 'created': res['created'], 'source': 'shopify'}, merchant_id)
    return {"ok": True, "order_id": res['id'], "source": "shopify", "created": res['created']}

@router.post("/custom-website")
async def custom_website_orders_webhook(request: Request, merchant_id: Optional[int] = Query(1)):
    """
    Standardized Webhook / REST receiver for Custom Websites, Laravel, Next.js, and bespoke stores.
    """
    resolved_mid, authed_key = _resolve_webhook_merchant(request, merchant_id)
    merchant_id = resolved_mid

    try:
        cw_cfg = get_settings(merchant_id).get('integrations', {}).get('custom_website', {})
    except Exception:
        cw_cfg = {}
    secret = os.getenv("CUSTOM_WEBHOOK_SECRET") or cw_cfg.get('webhook_secret') or cw_cfg.get('api_key')
    auth_header = request.headers.get("x-store-secret") or request.headers.get("x-api-key") or request.headers.get("authorization")
    if secret and not authed_key:
        if not auth_header:
            raise HTTPException(status_code=401, detail="Missing custom website authorization key")
        clean_auth = auth_header.replace("Bearer ", "").strip()
        if not hmac.compare_digest(clean_auth, str(secret)):
            raise HTTPException(status_code=401, detail="Invalid custom website authorization key")

    body = await request.json()

    raw_items = body.get('items') or body.get('products') or body.get('line_items') or []
    mapped_items = [{
        'external_product_id': str(it.get('external_product_id') or it.get('product_id') or it.get('id') or ''),
        'sku': it.get('sku') or f"CW-{it.get('id') or len(raw_items)}",
        'name': it.get('name') or it.get('title') or "Website Product",
        'qty': int(it.get('qty') or it.get('quantity') or 1),
        'unit_price': to_poisha(float(it.get('unit_price') or it.get('price') or 0))
    } for it in raw_items]

    ext_id = str(body.get('external_id') or body.get('order_id') or body.get('id') or "")

    order_payload = {
        'external_id': ext_id,
        'order_date': (body.get('order_date') or body.get('created_at') or today())[:10],
        'placed_at': body.get('placed_at') or body.get('created_at') or now_iso(),
        'customer_name': body.get('customer_name') or body.get('name') or "Website Customer",
        'customer_phone': body.get('customer_phone') or body.get('phone') or "",
        'address': body.get('address') or body.get('delivery_address') or "",
        'discount': to_poisha(float(body.get('discount') or 0)),
        'shipping_charge': to_poisha(float(body.get('shipping_charge') or body.get('delivery_charge') or 0)),
        'advance_paid': to_poisha(float(body.get('advance_paid') or 0)),
        'courier': body.get('courier'),
        'consignment_id': body.get('consignment_id'),
        'status': body.get('status') or 'placed',
        'items': mapped_items,
    }

    res = upsert_order_from_store(merchant_id, order_payload, {'source': 'custom_website', 'actor': 'custom_website:webhook'})

    scan_merchant(merchant_id)
    event_bus.broadcast('order_created', {'orderId': res['id'], 'created': res['created'], 'source': 'custom_website'}, merchant_id)
    return {"ok": True, "order_id": res['id'], "source": "custom_website", "created": res['created']}

@router.post("/woocommerce")
async def woocommerce_orders_webhook(request: Request, merchant_id: Optional[int] = Query(1)):
    """
    WooCommerce Webhook receiver for order.created and order.updated.
    """
    raw_body = await request.body()
    resolved_mid, authed_key = _resolve_webhook_merchant(request, merchant_id)
    merchant_id = resolved_mid

    try:
        woo_cfg = get_settings(merchant_id).get('integrations', {}).get('woocommerce', {})
    except Exception:
        woo_cfg = {}
    secret = os.getenv("WOOCOMMERCE_WEBHOOK_SECRET") or woo_cfg.get('webhook_secret') or woo_cfg.get('consumer_secret')
    wc_sig = request.headers.get("x-wc-webhook-signature")
    wc_sec = request.headers.get("x-wc-webhook-secret") or request.headers.get("x-store-secret")
    if secret and not authed_key:
        sig_ok = _verify_hmac_b64(str(secret), raw_body, wc_sig) if wc_sig else False
        sec_ok = hmac.compare_digest(wc_sec.strip(), str(secret)) if wc_sec else False
        if not (sig_ok or sec_ok):
            raise HTTPException(status_code=401, detail="WooCommerce webhook signature missing or invalid")

    _enforce_replay_window(request)
    if _is_duplicate_delivery("woocommerce", request, merchant_id):
        return {"ok": True, "duplicate": True, "source": "woocommerce"}

    body = json.loads(raw_body.decode('utf-8') or "{}")
    if body.get('webhook_id') and not body.get('line_items') and not body.get('items'):
        return {"ok": True, "ping": True, "source": "woocommerce"}

    billing = body.get('billing') or {}
    shipping = body.get('shipping') or {}
    cust_name = f"{billing.get('first_name', '')} {billing.get('last_name', '')}".strip() or shipping.get('first_name', '') or body.get('customer_name') or "WooCommerce Customer"
    cust_phone = billing.get('phone') or shipping.get('phone') or body.get('customer_phone') or ""
    addr_parts = [shipping.get('address_1') or billing.get('address_1'), shipping.get('address_2') or billing.get('address_2'), shipping.get('city') or billing.get('city')]
    addr_str = ", ".join([p for p in addr_parts if p]) or body.get('address') or ""

    raw_items = body.get('line_items') or body.get('items') or []
    mapped_items = [{
        'external_product_id': str(it.get('product_id') or it.get('id') or ''),
        'sku': it.get('sku') or f"WC-{it.get('product_id') or it.get('id')}",
        'name': it.get('name') or "WooCommerce Item",
        'qty': int(it.get('quantity') or it.get('qty') or 1),
        'unit_price': to_poisha(float(it.get('price') or it.get('total') or 0))
    } for it in raw_items]

    ext_id = str(body.get('id') or body.get('order_key') or body.get('number') or body.get('external_id'))

    order_payload = {
        'external_id': ext_id,
        'order_date': (body.get('date_created') or today())[:10],
        'placed_at': body.get('date_created') or now_iso(),
        'customer_name': cust_name,
        'customer_phone': cust_phone,
        'address': addr_str,
        'discount': to_poisha(float(body.get('discount_total') or 0)),
        'shipping_charge': to_poisha(float(body.get('shipping_total') or 0)),
        'advance_paid': to_poisha(float(body.get('total') or 0)) if body.get('status') in ('completed', 'processing') and body.get('payment_method') != 'cod' else 0,
        'courier': body.get('courier'),
        'consignment_id': body.get('consignment_id'),
        'status': 'placed',
        'items': mapped_items,
    }

    res = upsert_order_from_store(merchant_id, order_payload, {'source': 'woocommerce', 'actor': 'woocommerce:webhook'})

    scan_merchant(merchant_id)
    event_bus.broadcast('order_created', {'orderId': res['id'], 'created': res['created'], 'source': 'woocommerce'}, merchant_id)
    return {"ok": True, "order_id": res['id'], "source": "woocommerce", "created": res['created']}

@router.get("/whatsapp")
def verify_whatsapp_webhook(
    hub_mode: Optional[str] = Query(None, alias="hub.mode"),
    hub_token: Optional[str] = Query(None, alias="hub.verify_token"),
    hub_challenge: Optional[str] = Query(None, alias="hub.challenge"),
):
    expected = os.getenv("WHATSAPP_VERIFY_TOKEN", "gross_verify_token")
    if hub_mode == "subscribe" and hub_token == expected:
        return Response(content=hub_challenge or "", media_type="text/plain")
    raise HTTPException(status_code=403, detail="verification failed")

@router.post("/whatsapp")
async def incoming_whatsapp_message(request: Request):
    raw_body = await request.body()
    signature = request.headers.get("x-hub-signature-256")
    secret = os.getenv("WHATSAPP_APP_SECRET")

    if secret:
        if not signature or not signature.startswith("sha256="):
            raise HTTPException(status_code=401, detail="missing or bad signature")
        expected = hmac.new(secret.encode('utf-8'), raw_body, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(signature[7:], expected):
            raise HTTPException(status_code=401, detail="signature mismatch")

    data = await request.json()
    for entry in data.get('entry', []):
        for change in entry.get('changes', []):
            messages = change.get('value', {}).get('messages', [])
            for m in messages:
                sender = m.get('from')
                text = m.get('text', {}).get('body') or ''
                if sender and text:
                    replies = await handle_incoming(sender, text)
                    try:
                        from app.whatsapp.client import send_text
                        for rep in replies:
                            await send_text(sender, rep)
                    except Exception:
                        pass

    return {"ok": True}


def _verify_stripe_header(secret: str, raw_body: bytes, sig_header: Optional[str]) -> bool:
    if not sig_header:
        return False
    parts = dict(item.split("=", 1) for item in sig_header.split(",") if "=" in item)
    t_val = parts.get("t")
    v1_val = parts.get("v1")
    if not t_val or not v1_val:
        return False
    signed_payload = f"{t_val}.".encode("utf-8") + raw_body
    expected = hmac.new(secret.encode("utf-8"), signed_payload, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, v1_val.strip())


def _verify_hmac_hex(secret: str, raw_body: bytes, header_val: Optional[str]) -> bool:
    if not header_val:
        return False
    clean = header_val.strip()
    if clean.startswith("sha256="):
        clean = clean[7:]
    expected = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, clean)


@router.post("/universal/{provider}")
async def universal_provider_webhook(provider: str, request: Request, merchant_id: Optional[int] = Query(1)):
    """Unified inbound webhook receiver for all universal storefronts, couriers, and payment gateways."""
    spec = get_universal_spec(provider)
    if not spec:
        raise HTTPException(status_code=404, detail=f"Unknown integration webhook provider: {provider}")

    raw_body = await request.body()
    try:
        body = json.loads(raw_body.decode("utf-8") or "{}")
    except Exception:
        body = {}

    resolved_mid, authed_key = _resolve_webhook_merchant(
        request,
        merchant_id,
        body if isinstance(body, dict) else None,
    )
    merchant_id = resolved_mid

    cfg = get_universal_config(merchant_id, spec["key"])
    secrets_map = decrypt_universal_secrets(spec, cfg)
    secret = (
        secrets_map.get("webhook_secret")
        or secrets_map.get("signing_secret")
        or secrets_map.get("shared_secret")
        or ""
    )

    if secret and not authed_key:
        stripe_sig = request.headers.get("stripe-signature")
        razorpay_sig = request.headers.get("x-razorpay-signature")
        hdr_sig = request.headers.get("x-hmac-sha256") or request.headers.get("x-hub-signature-256")
        hdr_secret = request.headers.get("x-webhook-secret") or request.headers.get("x-store-secret")
        ok = False
        if stripe_sig:
            ok = _verify_stripe_header(secret, raw_body, stripe_sig)
        elif razorpay_sig:
            ok = _verify_hmac_hex(secret, raw_body, razorpay_sig)
        elif hdr_sig:
            ok = _verify_hmac_b64(secret, raw_body, hdr_sig) or _verify_hmac_hex(secret, raw_body, hdr_sig)
        elif hdr_secret:
            ok = hmac.compare_digest(hdr_secret.strip(), secret)
        if not ok:
            raise HTTPException(status_code=401, detail=f"{spec['name']} webhook signature missing or invalid")

    _enforce_replay_window(request)
    if _is_duplicate_delivery(f"universal:{spec['key']}", request, merchant_id):
        return {"ok": True, "duplicate": True, "provider": spec["key"]}

    cat = spec["category"]
    if cat == "store_orders":
        raw_items = body.get("line_items") or body.get("items") or []
        mapped_items = [{
            "external_product_id": str(it.get("external_product_id") or it.get("product_id") or it.get("id") or ""),
            "sku": it.get("sku") or f"{spec['badge']}-{it.get('product_id') or it.get('id') or 'ITEM'}",
            "name": it.get("name") or it.get("title") or f"{spec['name']} Item",
            "qty": int(it.get("quantity") or it.get("qty") or 1),
            "unit_price": to_poisha(it.get("unit_price") if it.get("unit_price") is not None else (it.get("price") or 0)),
        } for it in raw_items]
        order_payload = {
            "external_id": str(body.get("external_id") or body.get("order_id") or body.get("id") or ""),
            "order_date": str(body.get("order_date") or body.get("created_at") or today())[:10],
            "placed_at": body.get("placed_at") or body.get("created_at") or now_iso(),
            "customer_name": body.get("customer_name") or (body.get("customer") or {}).get("name") or f"{spec['name']} Customer",
            "customer_phone": body.get("customer_phone") or (body.get("customer") or {}).get("phone") or "",
            "address": body.get("address") or "",
            "discount": to_poisha(body.get("discount", 0)) if body.get("discount") else 0,
            "shipping_charge": to_poisha(body.get("shipping_charge", 0)) if body.get("shipping_charge") else 0,
            "advance_paid": to_poisha(body.get("advance_paid", 0)) if body.get("advance_paid") else 0,
            "courier": body.get("courier"),
            "consignment_id": body.get("consignment_id"),
            "status": body.get("status") or "placed",
            "items": mapped_items,
        }
        res = upsert_order_from_store(merchant_id, order_payload, {"source": spec["key"], "actor": f"{spec['key']}:webhook"})
        scan_merchant(merchant_id)
        event_bus.broadcast("order_created", {"orderId": res["id"], "created": res["created"], "source": spec["key"]}, merchant_id)
        return {"ok": True, "provider": spec["key"], "order_id": res["id"], "created": res["created"]}

    if cat == "courier":
        cid = body.get("tracking_number") or body.get("consignment_id") or body.get("external_id")
        if not cid:
            raise HTTPException(status_code=400, detail="tracking_number or consignment_id required")
        order = one(
            "SELECT * FROM orders WHERE merchant_id = ? AND (consignment_id = ? OR external_id = ?) LIMIT 1",
            merchant_id,
            str(cid),
            str(cid),
        )
        if not order:
            return {"ok": False, "provider": spec["key"], "error": f"order with tracking {cid} not found"}
        raw_status = str(body.get("status") or body.get("delivery_status") or "").lower()
        mapped = None
        if "deliver" in raw_status:
            mapped = "delivered"
        elif "return" in raw_status or "rto" in raw_status:
            mapped = "returned"
        elif "transit" in raw_status or "ship" in raw_status or "picked" in raw_status:
            mapped = "in_transit"
        elif "cancel" in raw_status:
            mapped = "cancelled"
        if mapped and mapped != order["status"]:
            apply_status(merchant_id, order["id"], mapped, {
                "source": "courier_api",
                "actor": f"{spec['key']}_webhook",
                "date": today(),
            })
            scan_merchant(merchant_id)
            event_bus.broadcast("order_updated", {"orderId": order["id"], "newStatus": mapped, "source": spec["key"]}, merchant_id)
            return {"ok": True, "provider": spec["key"], "order_id": order["id"], "status": mapped}
        return {"ok": True, "provider": spec["key"], "order_id": order["id"], "status": order["status"], "note": "no status change"}

    # Payments / Accounting / Automation webhook event receipt
    evt = str(body.get("type") or body.get("event") or "webhook.received")
    event_bus.broadcast("integration_webhook", {"provider": spec["key"], "event": evt}, merchant_id)
    return {"ok": True, "provider": spec["key"], "category": cat, "event": evt, "received": True}


@router.post("/razorpay")
async def razorpay_billing_webhook(request: Request):
    """
    Receives Razorpay subscription/payment webhooks (verified via X-Razorpay-Signature)
    and idempotently reconciles Clearbook plan upgrade invoices.
    """
    webhook_secret = (os.getenv("RAZORPAY_WEBHOOK_SECRET") or "").strip()
    if not webhook_secret:
        raise HTTPException(status_code=503, detail="RAZORPAY_WEBHOOK_SECRET is not configured.")

    raw_body = await request.body()
    sig = request.headers.get("x-razorpay-signature")
    if not _verify_hmac_hex(webhook_secret, raw_body, sig):
        raise HTTPException(status_code=401, detail="Invalid Razorpay webhook signature.")

    try:
        body = json.loads(raw_body.decode("utf-8") or "{}")
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON webhook body.")

    evt = str(body.get("event") or "")
    pay_entity = (((body.get("payload") or {}).get("payment") or {}).get("entity") or {})
    ord_entity = (((body.get("payload") or {}).get("order") or {}).get("entity") or {})
    notes = pay_entity.get("notes") or ord_entity.get("notes") or {}

    rzp_order_id = str(pay_entity.get("order_id") or ord_entity.get("id") or "").strip()
    rzp_payment_id = str(pay_entity.get("id") or "").strip()
    merchant_id_raw = notes.get("merchant_id")
    invoice_id_raw = notes.get("invoice_id")
    merchant_id = int(merchant_id_raw) if str(merchant_id_raw or "").isdigit() else None

    if _is_duplicate_delivery("razorpay_billing", request, merchant_id):
        return {"ok": True, "duplicate": True, "event": evt}

    if not rzp_order_id and not invoice_id_raw:
        return {"ok": True, "ignored": True, "event": evt}

    invoice = None
    if str(invoice_id_raw or "").isdigit():
        invoice = one("SELECT * FROM billing_invoices WHERE id = ?", int(invoice_id_raw))
    if not invoice and rzp_order_id:
        from app.db.session import all as db_all
        candidates = db_all("SELECT * FROM billing_invoices ORDER BY id DESC LIMIT 100")
        for row in candidates:
            if rzp_order_id in str(row.get("payment_details") or ""):
                invoice = row
                break

    if not invoice:
        return {"ok": True, "ignored": True, "reason": "invoice_not_found", "event": evt}

    target_mid = int(invoice["merchant_id"])
    if evt in ("payment.captured", "order.paid"):
        from app.api.billing import activate_paid_subscription_invoice_sync
        method = str(pay_entity.get("method") or "card").upper()
        activated = activate_paid_subscription_invoice_sync(
            target_mid,
            invoice,
            rzp_order_id or "order_webhook",
            rzp_payment_id or "pay_webhook",
            payment_method_col="card",
            method_label=f"Razorpay · {method}",
            actor="razorpay:webhook",
            billing_interval=notes.get("billing_interval"),
            order_limit=int(notes["order_limit"]) if str(notes.get("order_limit") or "").isdigit() else None,
        )
        return {"ok": True, "event": evt, **activated}

    if evt == "payment.failed" and invoice.get("status") != "paid":
        from app.db.session import update
        reason = str(pay_entity.get("error_description") or pay_entity.get("error_reason") or "Payment failed")[:140]
        update("billing_invoices", int(invoice["id"]), {
            "status": "failed",
            "payment_details": f"Razorpay failed · {reason}",
            "last_attempt_at": now_iso(),
        })
        return {"ok": True, "event": evt, "status": "failed"}

    return {"ok": True, "event": evt, "received": True}


@router.post("/clearpay")
async def clearpay_self_hosted_webhook(request: Request):
    """
    Receives automated HMAC-SHA256 settlement webhooks for Clearbook Pay
    (e.g. bank/UPI notification forwarder, SMS parser, or internal automation)
    and idempotently activates the matching Clearbook subscription invoice.
    """
    from app.api.billing import (
        activate_paid_subscription_invoice_sync,
        get_self_hosted_webhook_secret,
        parse_clearpay_invoice_metadata,
    )

    secret = get_self_hosted_webhook_secret()
    if not secret:
        raise HTTPException(status_code=503, detail="Clearbook Pay webhook secret is not configured.")

    raw_body = await request.body()
    sig = request.headers.get("x-clearpay-signature")
    if not _verify_hmac_hex(secret, raw_body, sig):
        raise HTTPException(status_code=401, detail="Invalid Clearbook Pay webhook signature.")

    try:
        body = json.loads(raw_body.decode("utf-8") or "{}")
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON webhook body.")

    evt = str(body.get("event") or body.get("status") or "payment.captured").lower()
    raw_ref = str(body.get("ref_code") or body.get("reference") or "").strip().upper()
    invoice_id_raw = body.get("invoice_id")
    utr_val = str(body.get("utr") or body.get("transaction_id") or body.get("utr_number") or "").strip().upper()

    if not str(invoice_id_raw or "").isdigit() and raw_ref.startswith("CBPAY-"):
        tail = raw_ref.split("CBPAY-", 1)[1].split("-", 1)[0].strip()
        if tail.isdigit():
            invoice_id_raw = int(tail)

    invoice = None
    if str(invoice_id_raw or "").isdigit():
        invoice = one("SELECT * FROM billing_invoices WHERE id = ?", int(invoice_id_raw))
    if not invoice and raw_ref:
        from app.db.session import all as db_all
        candidates = db_all("SELECT * FROM billing_invoices ORDER BY id DESC LIMIT 100")
        for row in candidates:
            if raw_ref in str(row.get("payment_details") or "").upper():
                invoice = row
                break

    if _is_duplicate_delivery("clearpay_billing", request, int(invoice["merchant_id"]) if invoice else None):
        return {"ok": True, "duplicate": True, "event": evt}

    if not invoice:
        return {"ok": True, "ignored": True, "reason": "invoice_not_found", "event": evt}

    meta = parse_clearpay_invoice_metadata(invoice)
    target_mid = int(invoice["merchant_id"])
    ref_code = meta["ref_code"]

    if evt in ("payment.failed", "failed") and invoice.get("status") != "paid":
        from app.db.session import update
        reason = str(body.get("reason") or "Automated settlement check reported failure")[:120]
        update("billing_invoices", int(invoice["id"]), {
            "status": "failed",
            "payment_details": f"Clearbook Pay [{ref_code}] · Failed: {reason}",
            "last_attempt_at": now_iso(),
        })
        return {"ok": True, "event": evt, "status": "failed", "invoice_id": int(invoice["id"])}

    if evt in ("payment.captured", "payment.settled", "payment.verified", "upi.credited", "captured", "paid"):
        paid_minor = body.get("amount_minor")
        if paid_minor is not None:
            try:
                if int(paid_minor) < int(invoice.get("amount") or 0):
                    raise HTTPException(status_code=400, detail="Webhook amount_minor is less than invoice total.")
            except ValueError:
                raise HTTPException(status_code=400, detail="Invalid amount_minor value.")

        tx_ref = utr_val or meta.get("submitted_utr") or f"HOOK-{invoice['id']}"
        rail_raw = str(body.get("rail") or meta.get("rail_label") or "UPI").strip()
        activated = activate_paid_subscription_invoice_sync(
            target_mid,
            invoice,
            ref_code,
            tx_ref,
            payment_method_col=invoice.get("payment_method") or "bank",
            method_label=f"Clearbook Pay ({rail_raw})",
            actor="clearpay:webhook",
            billing_interval=meta.get("billing_interval"),
            order_limit=meta.get("order_limit"),
        )
        event_bus.broadcast("billing_upgraded", {"invoice_id": int(invoice["id"]), "plan_id": activated["plan_id"]}, target_mid)
        return {"ok": True, "event": evt, **activated}

    return {"ok": True, "event": evt, "received": True}
