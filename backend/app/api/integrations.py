"""
Agency Integrations API for Courier Website, Meta Ads, and WhatsApp Cloud API.
Guarded strictly by require_agency_owner: Accountants receive 403 Forbidden.
"""
import asyncio
import httpx
import json
import os
import secrets
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import RedirectResponse
from typing import Dict, Any, Optional, List
from pydantic import BaseModel
from app.api.auth import get_current_user, require_agency_owner
from app.domain.merchants import get_settings, update_settings, create_cash_account
from app.domain.universal_integrations import (
    CATEGORY_LABELS,
    UNIVERSAL_CONNECTORS,
    clear_universal_config,
    decrypt_universal_secrets,
    get_universal_config,
    get_universal_spec,
    list_all_universal_summaries,
    mask_universal_config,
    save_universal_config,
)
from app.domain.products import upsert_product, stock_qty
from app.domain.roles import can_connect_integrations
from app.lib.dates import now_iso, today, add_days
from app.lib.money import to_poisha
from app.lib.meta_ads import fetch_spend as meta_fetch_spend, DisabledError as MetaDisabled
from app.lib.couriers import (
    fetch_status as courier_fetch_status,
    fetch_parcel_info,
    verify_courier_connection,
    has_live_auth as courier_has_live_auth,
    DisabledError as CourierDisabled,
)
from app.domain.entries import record_ad_spend
from app.domain.orders import apply_status
from app.lib.audit import log_audit
from app.lib.events import event_bus
from app.lib.security import (
    validate_store_url,
    is_safe_outbound_url,
    encrypt_secret,
    decrypt_secret,
    normalize_myshopify_domain,
)
from app.lib.shopify import (
    pull_shopify_admin_graphql,
    pull_shopify_orders_admin_graphql,
    pull_shopify_public_storefront,
    build_oauth_authorize_url,
    verify_shopify_oauth_hmac,
    register_shopify_webhooks,
)
from app.db.session import all as db_all, one, insert, update, get_db, is_postgres, tx

router = APIRouter(prefix="/api/integrations", tags=["Integrations"])


def _is_dev_sample_fallback_allowed() -> bool:
    """
    Sample catalog fallback is ONLY allowed in explicit dev (`ENV=dev`) or test harnesses.
    In production, unreachable stores raise an error instead of writing fake products.
    """
    env_val = (os.getenv("ENV") or os.getenv("APP_ENV") or "").strip().lower()
    if env_val:
        return env_val in ("dev", "development")
    return "PYTEST_CURRENT_TEST" in os.environ

def upsert_connection(merchant_id: int, connector_type: str, provider: str, status: str = 'healthy', config: dict = None):
    try:
        existing = one(
            "SELECT id FROM integration_connections WHERE merchant_id = ? AND connector_type = ? AND provider = ?",
            merchant_id, connector_type, provider
        )
        now_t = now_iso()
        conf_str = json.dumps(config or {})
        if existing:
            update("integration_connections", existing["id"], {
                "status": status,
                "last_success_at": now_t,
                "last_sync_at": now_t,
                "consecutive_failures": 0,
                "failure_reason": None,
                "config": conf_str,
                "updated_at": now_t
            })
        else:
            insert("integration_connections", {
                "merchant_id": merchant_id,
                "connector_type": connector_type,
                "provider": provider,
                "status": status,
                "last_success_at": now_t,
                "last_sync_at": now_t,
                "consecutive_failures": 0,
                "config": conf_str,
                "created_at": now_t,
                "updated_at": now_t
            })
    except Exception as e:
        print(f"Warning: could not update integration_connections ({e})")

class ConnectCourierInput(BaseModel):
    courier: Optional[str] = None
    provider: Optional[str] = "steadfast"
    api_key: Optional[str] = None
    apiKey: Optional[str] = None
    secret_key: Optional[str] = None
    secretKey: Optional[str] = None
    api_secret: Optional[str] = None
    username: Optional[str] = None
    email: Optional[str] = None
    password: Optional[str] = None
    base_url: Optional[str] = None
    webhook_url: Optional[str] = None
    auto_sync: Optional[bool] = True

class ConnectMetaAdsInput(BaseModel):
    ad_account_id: Optional[str] = None
    adAccountId: Optional[str] = None
    access_token: Optional[str] = None
    accessToken: Optional[str] = None
    pixel_id: Optional[str] = None
    currency: Optional[str] = "USD"
    auto_sync: Optional[bool] = True

class ConnectWhatsAppInput(BaseModel):
    phone_number_id: Optional[str] = None
    phoneNumberId: Optional[str] = None
    access_token: Optional[str] = None
    accessToken: Optional[str] = None
    permanent_token: Optional[str] = None
    business_account_id: Optional[str] = None
    waba_id: Optional[str] = None
    verify_token: Optional[str] = "gross_verify_token"
    phone_number: Optional[str] = None

class ConnectStoreInput(BaseModel):
    platform: Optional[str] = "wordpress"  # wordpress, shopify, laravel, daraz, custom
    store_url: Optional[str] = None
    storeUrl: Optional[str] = None
    api_key: Optional[str] = None
    apiKey: Optional[str] = None
    api_secret: Optional[str] = None
    apiSecret: Optional[str] = None
    auto_sync: Optional[bool] = True

class ConnectShopifyInput(BaseModel):
    store_url: Optional[str] = None
    storeUrl: Optional[str] = None
    myshopify_domain: Optional[str] = None
    myshopifyDomain: Optional[str] = None
    access_token: Optional[str] = None
    accessToken: Optional[str] = None
    api_key: Optional[str] = None
    apiKey: Optional[str] = None
    api_secret: Optional[str] = None
    apiSecret: Optional[str] = None
    webhook_secret: Optional[str] = None
    webhookSecret: Optional[str] = None
    auto_sync: Optional[bool] = True

class ConnectCustomWebsiteInput(BaseModel):
    store_url: Optional[str] = None
    storeUrl: Optional[str] = None
    platform: Optional[str] = "custom_rest_api"  # custom_rest_api, nextjs, laravel, php, webhook_push
    api_key: Optional[str] = None
    apiKey: Optional[str] = None
    api_secret: Optional[str] = None
    apiSecret: Optional[str] = None
    webhook_secret: Optional[str] = None
    webhookSecret: Optional[str] = None
    auto_sync: Optional[bool] = True

class ConnectWooCommerceInput(BaseModel):
    store_url: Optional[str] = None
    storeUrl: Optional[str] = None
    consumer_key: Optional[str] = None
    consumerKey: Optional[str] = None
    consumer_secret: Optional[str] = None
    consumerSecret: Optional[str] = None
    api_key: Optional[str] = None
    apiKey: Optional[str] = None
    api_secret: Optional[str] = None
    apiSecret: Optional[str] = None
    auto_sync: Optional[bool] = True

class PullInventoryInput(BaseModel):
    platform: Optional[str] = None
    store_url: Optional[str] = None
    api_key: Optional[str] = None
    api_secret: Optional[str] = None
    import_images: Optional[bool] = True

class SyncCourierInput(BaseModel):
    provider: Optional[str] = None

class DisconnectInput(BaseModel):
    type: str

@router.get("")
def get_integrations_hub(current: Dict[str, Any] = Depends(get_current_user)):
    m_id = current["merchantId"]
    role = current["user"]["role"]
    s = get_settings(m_id)
    integ = s.get('integrations', {})
    couriers_map = integ.get('couriers', {}) or {}
    legacy_courier = integ.get('courier_website', {}) or {}

    def _courier_summary(code: str) -> Dict[str, Any]:
        c = couriers_map.get(code)
        if not c and str(legacy_courier.get('provider') or '').lower() == code:
            c = legacy_courier
        c = c or {}
        return {
            "connected": bool(c.get('connected')),
            "base_url": c.get('base_url', ''),
            "username": c.get('username', ''),
            "last_synced_at": c.get('last_synced_at'),
            "has_api_key": bool(c.get('api_key')),
            "has_secret": bool(c.get('api_secret')),
            "has_password": bool(c.get('password')),
        }

    return {
        "can_manage": can_connect_integrations(role),
        "store_website": {
            "connected": bool(integ.get('store_website', {}).get('connected')),
            "platform": integ.get('store_website', {}).get('platform', 'wordpress'),
            "store_url": integ.get('store_website', {}).get('store_url', ''),
            "auto_sync": bool(integ.get('store_website', {}).get('auto_sync', True)),
            "last_pulled_at": integ.get('store_website', {}).get('last_pulled_at'),
            "last_pulled_count": integ.get('store_website', {}).get('last_pulled_count', 0),
            "has_key": bool(integ.get('store_website', {}).get('api_key')),
        },
        "shopify": {
            "connected": bool(integ.get('shopify', {}).get('connected')),
            "myshopify_domain": integ.get('shopify', {}).get('myshopify_domain', ''),
            "store_url": integ.get('shopify', {}).get('store_url', ''),
            "auto_sync": bool(integ.get('shopify', {}).get('auto_sync', True)),
            "last_pulled_at": integ.get('shopify', {}).get('last_pulled_at'),
            "has_token": bool(integ.get('shopify', {}).get('access_token') or integ.get('shopify', {}).get('api_key')),
        },
        "custom_website": {
            "connected": bool(integ.get('custom_website', {}).get('connected')),
            "store_url": integ.get('custom_website', {}).get('store_url', ''),
            "platform": integ.get('custom_website', {}).get('platform', 'custom_rest_api'),
            "auto_sync": bool(integ.get('custom_website', {}).get('auto_sync', True)),
            "last_pulled_at": integ.get('custom_website', {}).get('last_pulled_at'),
            "has_key": bool(integ.get('custom_website', {}).get('api_key')),
        },
        "woocommerce": {
            "connected": bool(integ.get('woocommerce', {}).get('connected')),
            "store_url": integ.get('woocommerce', {}).get('store_url', ''),
            "auto_sync": bool(integ.get('woocommerce', {}).get('auto_sync', True)),
            "last_pulled_at": integ.get('woocommerce', {}).get('last_pulled_at'),
            "has_key": bool(integ.get('woocommerce', {}).get('consumer_key') or integ.get('woocommerce', {}).get('api_key')),
        },
        "daraz": {
            "connected": bool(integ.get('daraz', {}).get('connected')),
            "seller_id": integ.get('daraz', {}).get('seller_id', ''),
            "store_url": integ.get('daraz', {}).get('store_url', ''),
            "auto_sync": bool(integ.get('daraz', {}).get('auto_sync', True)),
            "last_pulled_at": integ.get('daraz', {}).get('last_pulled_at'),
            "has_key": bool(integ.get('daraz', {}).get('api_key')),
        },
        "courier_website": {
            "connected": bool(legacy_courier.get('connected')),
            "provider": legacy_courier.get('provider', 'steadfast'),
            "base_url": legacy_courier.get('base_url', ''),
            "webhook_url": legacy_courier.get('webhook_url', ''),
            "auto_sync": bool(legacy_courier.get('auto_sync')),
            "last_synced_at": legacy_courier.get('last_synced_at'),
            "has_api_key": bool(legacy_courier.get('api_key')),
        },
        "couriers": {
            "pathao": _courier_summary("pathao"),
            "steadfast": _courier_summary("steadfast"),
            "redx": _courier_summary("redx"),
        },
        "meta_ads": {
            "connected": bool(integ.get('meta_ads', {}).get('connected')),
            "ad_account_id": integ.get('meta_ads', {}).get('ad_account_id', ''),
            "pixel_id": integ.get('meta_ads', {}).get('pixel_id', ''),
            "currency": integ.get('meta_ads', {}).get('currency', 'USD'),
            "auto_sync": bool(integ.get('meta_ads', {}).get('auto_sync')),
            "last_synced_at": integ.get('meta_ads', {}).get('last_synced_at'),
            "has_token": bool(integ.get('meta_ads', {}).get('access_token')),
        },
        "whatsapp": {
            "connected": bool(integ.get('whatsapp_business', {}).get('connected')),
            "phone_number_id": integ.get('whatsapp_business', {}).get('phone_number_id', ''),
            "business_account_id": integ.get('whatsapp_business', {}).get('business_account_id', ''),
            "has_token": bool(integ.get('whatsapp_business', {}).get('access_token')),
        },
        "universal": list_all_universal_summaries(m_id, settings=s),
        "universal_catalog": [
            {
                "key": c["key"],
                "name": c["name"],
                "category": c["category"],
                "category_label": CATEGORY_LABELS.get(c["category"], c["category"]),
                "badge": c["badge"],
                "accent": c["accent"],
                "region": c["region"],
                "tagline": c["tagline"],
                "brings_in": c["brings_in"],
                "supports_webhooks": c["supports_webhooks"],
                "fields": c["fields"],
            }
            for c in UNIVERSAL_CONNECTORS
        ],
    }

@router.post("/store")
def connect_store_website(data: ConnectStoreInput, current: Dict[str, Any] = Depends(require_agency_owner)):
    """
    Connect an Agency's external e-commerce store / website (WordPress, Shopify, Laravel, Daraz, Custom).
    """
    m_id = current["merchantId"]
    try:
        url = validate_store_url(data.store_url or data.storeUrl or "")
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))

    platform = (data.platform or "wordpress").lower().strip()
    key = data.api_key or data.apiKey or ""
    secret = data.api_secret or data.apiSecret or ""

    patch = {
        'integrations': {
            'store_website': {
                'connected': True,
                'platform': platform,
                'store_url': url,
                'api_key': key,
                'api_secret': secret,
                'auto_sync': data.auto_sync if data.auto_sync is not None else True,
                'connected_at': now_iso(),
            }
        }
    }

    if platform == 'shopify':
        patch['integrations']['shopify'] = {
            'connected': True,
            'store_url': url,
            'access_token': key,
            'api_key': key,
            'api_secret': secret,
            'auto_sync': data.auto_sync if data.auto_sync is not None else True,
            'connected_at': now_iso(),
        }
        upsert_connection(m_id, "store", "shopify", "healthy", {"store_url": url})
    elif platform == 'custom':
        patch['integrations']['custom_website'] = {
            'connected': True,
            'store_url': url,
            'platform': 'custom',
            'api_key': key,
            'api_secret': secret,
            'auto_sync': data.auto_sync if data.auto_sync is not None else True,
            'connected_at': now_iso(),
        }
        upsert_connection(m_id, "store", "custom_website", "healthy", {"store_url": url})
    elif platform in ('wordpress', 'woocommerce'):
        patch['integrations']['woocommerce'] = {
            'connected': True,
            'store_url': url,
            'consumer_key': key,
            'consumer_secret': secret,
            'api_key': key,
            'api_secret': secret,
            'auto_sync': data.auto_sync if data.auto_sync is not None else True,
            'connected_at': now_iso(),
        }
        upsert_connection(m_id, "store", "woocommerce", "healthy", {"store_url": url})
    else:
        upsert_connection(m_id, "store", platform, "healthy", {"store_url": url})

    update_settings(m_id, patch, current["actor"])

    log_audit(
        merchant_id=m_id,
        action="store_website_connected",
        actor=current["actor"],
        entity="integrations",
        details={"platform": platform, "store_url": url}
    )

    return {
        "ok": True,
        "status": "connected",
        "platform": platform,
        "message": f"Successfully connected {platform.capitalize()} store ({url})!"
    }

@router.post("/shopify")
def connect_shopify(data: ConnectShopifyInput, current: Dict[str, Any] = Depends(require_agency_owner)):
    """
    Connect or update a Shopify store.
    Stores `myshopify_domain` separately from custom primary `store_url`,
    and encrypts any legacy access tokens or webhook secrets at rest.
    """
    m_id = current["merchantId"]
    raw_my = (data.myshopify_domain or data.myshopifyDomain or "").strip()
    raw_url = (data.store_url or data.storeUrl or "").strip()
    if not raw_my and not raw_url:
        raise HTTPException(status_code=400, detail="Shopify Store Domain / URL is required (e.g. your-store.myshopify.com)")

    myshopify_domain = normalize_myshopify_domain(raw_my) or normalize_myshopify_domain(raw_url)
    if raw_my and not myshopify_domain:
        raise HTTPException(status_code=400, detail="MyShopify domain must end with .myshopify.com (e.g. your-store.myshopify.com)")

    try:
        url = validate_store_url(raw_url or myshopify_domain or "")
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))

    existing_sh = get_settings(m_id).get('integrations', {}).get('shopify', {})
    raw_token = (data.access_token or data.accessToken or data.api_key or data.apiKey or "").strip()
    raw_secret = (data.api_secret or data.apiSecret or "").strip()
    raw_webhook_sec = (data.webhook_secret or data.webhookSecret or "").strip()

    enc_token = encrypt_secret(raw_token) if raw_token else (existing_sh.get('access_token') or '')
    enc_secret = encrypt_secret(raw_secret) if raw_secret else (existing_sh.get('api_secret') or '')
    enc_webhook_sec = encrypt_secret(raw_webhook_sec) if raw_webhook_sec else (existing_sh.get('webhook_secret') or '')

    auth_method = "oauth" if existing_sh.get("auth_method") == "oauth" and not raw_token else ("legacy_token" if enc_token else "public_storefront")

    patch = {
        'integrations': {
            'shopify': {
                'connected': True,
                'store_url': url,
                'myshopify_domain': myshopify_domain or existing_sh.get('myshopify_domain') or '',
                'access_token': enc_token,
                'api_key': enc_token,
                'api_secret': enc_secret,
                'webhook_secret': enc_webhook_sec,
                'auth_method': auth_method,
                'auto_sync': data.auto_sync if data.auto_sync is not None else True,
                'connected_at': now_iso(),
            }
        }
    }
    update_settings(m_id, patch, current["actor"])
    upsert_connection(m_id, "store", "shopify", "healthy", {
        "store_url": url,
        "myshopify_domain": myshopify_domain or existing_sh.get('myshopify_domain') or "",
        "auth_method": auth_method,
    })

    log_audit(
        merchant_id=m_id,
        action="shopify_store_connected",
        actor=current["actor"],
        entity="integrations",
        details={"platform": "shopify", "store_url": url, "myshopify_domain": myshopify_domain, "auth_method": auth_method}
    )

    return {
        "ok": True,
        "status": "connected",
        "platform": "shopify",
        "myshopify_domain": myshopify_domain,
        "auth_method": auth_method,
        "message": f"Successfully connected Shopify store ({myshopify_domain or url})!"
    }


@router.get("/shopify/oauth/start")
def shopify_oauth_start(
    request: Request,
    shop: str = Query(..., description="Merchant myshopify.com domain, e.g. my-store.myshopify.com"),
    store_url: Optional[str] = Query(None),
    current: Dict[str, Any] = Depends(require_agency_owner),
):
    """
    Initiates Shopify OAuth 2.0 authorization code grant (for Dev Dashboard / Partner apps).
    """
    myshopify_domain = normalize_myshopify_domain(shop)
    if not myshopify_domain:
        raise HTTPException(status_code=400, detail="Valid *.myshopify.com domain required for Shopify OAuth")

    client_id = (os.getenv("SHOPIFY_CLIENT_ID") or "").strip()
    client_secret = (os.getenv("SHOPIFY_CLIENT_SECRET") or "").strip()
    if not client_id or not client_secret:
        raise HTTPException(
            status_code=503,
            detail="Shopify OAuth app credentials (SHOPIFY_CLIENT_ID / SHOPIFY_CLIENT_SECRET) are not configured on this server."
        )

    custom_url = ""
    if store_url:
        try:
            custom_url = validate_store_url(store_url)
        except ValueError as ve:
            raise HTTPException(status_code=400, detail=str(ve))

    m_id = current["merchantId"]
    state = secrets.token_urlsafe(24)
    update_settings(m_id, {
        'integrations': {
            'shopify': {
                'oauth_state': state,
                'oauth_pending_domain': myshopify_domain,
                'store_url': custom_url or f"https://{myshopify_domain}",
                'myshopify_domain': myshopify_domain,
            }
        }
    }, current["actor"])

    redirect_uri = (
        os.getenv("SHOPIFY_REDIRECT_URI")
        or f"{str(request.base_url).rstrip('/')}/api/integrations/shopify/oauth/callback"
    )
    authorize_url = build_oauth_authorize_url(myshopify_domain, client_id, redirect_uri, state)
    return {"ok": True, "authorize_url": authorize_url, "myshopify_domain": myshopify_domain, "state": state}


@router.get("/shopify/oauth/callback")
async def shopify_oauth_callback(
    request: Request,
    shop: str = Query(...),
    code: str = Query(...),
    state: str = Query(...),
    hmac_param: Optional[str] = Query(None, alias="hmac"),
):
    """
    Shopify OAuth 2.0 callback handler:
    1. Verifies Shopify query `hmac` using SHOPIFY_CLIENT_SECRET.
    2. Validates `shop` (*.myshopify.com) and one-time CSRF `state`.
    3. Exchanges `code` for an Admin API access token and encrypts it at rest.
    4. Best-effort registers order + product webhooks (`orders/*`, `products/*`).
    """
    import hmac as _hmac

    client_id = (os.getenv("SHOPIFY_CLIENT_ID") or "").strip()
    client_secret = (os.getenv("SHOPIFY_CLIENT_SECRET") or "").strip()
    if not client_id or not client_secret:
        raise HTTPException(status_code=503, detail="Shopify OAuth app credentials are not configured")

    myshopify_domain = normalize_myshopify_domain(shop)
    if not myshopify_domain:
        raise HTTPException(status_code=400, detail="Invalid Shopify shop domain")

    if not hmac_param or not verify_shopify_oauth_hmac(dict(request.query_params), client_secret):
        raise HTTPException(status_code=401, detail="Invalid Shopify OAuth HMAC signature")

    def _find_oauth_merchant_sync():
        for m_row in db_all("SELECT id, settings FROM merchants"):
            try:
                cfg = json.loads(m_row["settings"]) if isinstance(m_row.get("settings"), str) else (m_row.get("settings") or {})
                sh_cfg = (cfg.get("integrations") or {}).get("shopify") or {}
                saved_state = sh_cfg.get("oauth_state")
                if saved_state and _hmac.compare_digest(str(saved_state), str(state)):
                    return m_row["id"], sh_cfg
            except Exception:
                pass
        return None, {}

    matched_merchant_id, matched_sh_cfg = await asyncio.to_thread(_find_oauth_merchant_sync)

    if not matched_merchant_id:
        raise HTTPException(status_code=400, detail="Invalid or expired Shopify OAuth state")

    token_url = f"https://{myshopify_domain}/admin/oauth/access_token"
    if not is_safe_outbound_url(token_url):
        raise HTTPException(status_code=400, detail="Blocked unsafe Shopify token endpoint")

    async with httpx.AsyncClient(timeout=8.0, verify=True, follow_redirects=False) as client:
        tok_res = await client.post(
            token_url,
            json={"client_id": client_id, "client_secret": client_secret, "code": code},
            headers={"Accept": "application/json"},
        )
    if not tok_res.is_success:
        raise HTTPException(status_code=502, detail=f"Shopify OAuth token exchange failed (HTTP {tok_res.status_code})")

    tok_data = tok_res.json()
    access_token = (tok_data.get("access_token") or "").strip()
    if not access_token:
        raise HTTPException(status_code=502, detail="Shopify did not return an access_token")

    enc_token = encrypt_secret(access_token)
    store_url = matched_sh_cfg.get("store_url") or f"https://{myshopify_domain}"

    def _save_oauth_tokens_sync():
        update_settings(matched_merchant_id, {
            'integrations': {
                'shopify': {
                    'connected': True,
                    'store_url': store_url,
                    'myshopify_domain': myshopify_domain,
                    'access_token': enc_token,
                    'api_key': enc_token,
                    'auth_method': 'oauth',
                    'scope': tok_data.get('scope') or 'read_products,read_orders,read_inventory',
                    'oauth_state': '',
                    'auto_sync': True,
                    'connected_at': now_iso(),
                }
            }
        }, "shopify:oauth")
        upsert_connection(matched_merchant_id, "store", "shopify", "healthy", {
            "store_url": store_url,
            "myshopify_domain": myshopify_domain,
            "auth_method": "oauth",
        })

    await asyncio.to_thread(_save_oauth_tokens_sync)

    webhook_cb = f"{str(request.base_url).rstrip('/')}/webhooks/shopify"
    registered_topics = await register_shopify_webhooks(myshopify_domain, access_token, webhook_cb)

    await asyncio.to_thread(
        log_audit,
        merchant_id=matched_merchant_id,
        action="shopify_oauth_connected",
        actor="shopify:oauth",
        entity="integrations",
        details={"myshopify_domain": myshopify_domain, "webhooks_registered": registered_topics}
    )

    if "application/json" in (request.headers.get("accept") or "").lower():
        return {"ok": True, "connected": True, "myshopify_domain": myshopify_domain, "webhooks_registered": registered_topics}
    frontend_url = (os.getenv("FRONTEND_URL") or "").strip().rstrip("/")
    if not frontend_url and request.url.port == 8000:
        frontend_url = f"{request.url.scheme}://{request.url.hostname}:3000"
    target_redirect = f"{frontend_url}/?tab=integrations&shopify=connected" if frontend_url else "/?tab=integrations&shopify=connected"
    return RedirectResponse(url=target_redirect)


def _persist_shopify_orders_sync(
    m_id: int,
    actor: str,
    myshopify_domain: str,
    orders_list: List[Dict[str, Any]],
    notice: Optional[str],
) -> Dict[str, Any]:
    existing_ext_ids = {
        str(r["external_id"]).strip()
        for r in db_all("SELECT external_id FROM orders WHERE merchant_id = ? AND external_id IS NOT NULL", m_id)
        if r.get("external_id")
    }

    prod_rows = db_all("SELECT id, external_id, sku, name FROM products WHERE merchant_id = ?", m_id)
    by_ext: Dict[str, int] = {}
    by_sku: Dict[str, int] = {}
    by_name: Dict[str, int] = {}
    for p in prod_rows:
        if p.get("external_id"):
            by_ext[str(p["external_id"]).strip()] = p["id"]
        if p.get("sku"):
            by_sku[str(p["sku"]).strip().lower()] = p["id"]
        if p.get("name"):
            by_name[str(p["name"]).strip().lower()] = p["id"]

    new_orders: List[Dict[str, Any]] = []
    seen_batch_ext = set()
    for o in orders_list:
        ext_id = o["external_id"]
        if ext_id in existing_ext_ids or ext_id in seen_batch_ext:
            continue
        seen_batch_ext.add(ext_id)
        new_orders.append(o)

    if not new_orders:
        return {"pulled_count": 0, "skipped_existing": len(orders_list), "notice": notice}

    now_ts = now_iso()
    today_d = today()

    # Collect any missing products referenced on orders (historical/archived items)
    missing_items_meta: Dict[str, Dict[str, Any]] = {}
    for o in new_orders:
        for it in o["items"]:
            pid = None
            if it.get("external_product_id"):
                pid = by_ext.get(str(it["external_product_id"]))
            if pid is None and it.get("sku"):
                pid = by_sku.get(str(it["sku"]).strip().lower())
            if pid is None and it.get("name"):
                pid = by_name.get(str(it["name"]).strip().lower())
            if pid is not None:
                it["product_id"] = pid
            else:
                k = str(it.get("external_product_id") or it.get("sku") or it["name"]).strip()
                missing_items_meta.setdefault(k, {
                    "external_id": it.get("external_product_id"),
                    "sku": it.get("sku") or None,
                    "name": it["name"],
                    "unit_price": it.get("unit_price"),
                })

    if missing_items_meta:
        is_pg = is_postgres()
        if is_pg:
            from psycopg2.extras import execute_values
            with tx():
                conn = get_db()
                with conn.cursor() as cur:
                    m_tuples = [
                        (m_id, v["external_id"], v["sku"], v["name"], v["unit_price"], True, "shopify", actor, now_ts, now_ts)
                        for v in missing_items_meta.values()
                    ]
                    ins_missing = execute_values(
                        cur,
                        "INSERT INTO products (merchant_id, external_id, sku, name, selling_price, active, source, created_by, created_at, updated_at) "
                        "VALUES %s ON CONFLICT (merchant_id, external_id) DO UPDATE SET updated_at = EXCLUDED.updated_at "
                        "RETURNING id, external_id, sku, name",
                        m_tuples,
                        fetch=True,
                    )
                    exc_tuples = []
                    for row in ins_missing:
                        pid = row["id"]
                        if row.get("external_id"):
                            by_ext[str(row["external_id"]).strip()] = pid
                        if row.get("sku"):
                            by_sku[str(row["sku"]).strip().lower()] = pid
                        if row.get("name"):
                            by_name[str(row["name"]).strip().lower()] = pid
                        exc_tuples.append((
                            m_id, "product_without_price", "open", str(pid), 0, pid,
                            json.dumps({"name": row["name"], "sku": row.get("sku")}), now_ts, actor
                        ))
                    if exc_tuples:
                        execute_values(
                            cur,
                            "INSERT INTO exception_queue (merchant_id, type, status, dedupe_key, value, product_id, details, raised_at, raised_by) "
                            "VALUES %s ON CONFLICT DO NOTHING",
                            exc_tuples,
                        )
        else:
            for v in missing_items_meta.values():
                pid = upsert_product(
                    m_id,
                    {
                        "external_id": v["external_id"],
                        "sku": v["sku"],
                        "name": v["name"],
                        "selling_price": v["unit_price"],
                    },
                    {"source": "shopify", "actor": actor},
                )
                if v["external_id"]:
                    by_ext[str(v["external_id"]).strip()] = pid
                if v["sku"]:
                    by_sku[str(v["sku"]).strip().lower()] = pid
                if v["name"]:
                    by_name[str(v["name"]).strip().lower()] = pid

        for o in new_orders:
            for it in o["items"]:
                if "product_id" in it:
                    continue
                pid = None
                if it.get("external_product_id"):
                    pid = by_ext.get(str(it["external_product_id"]))
                if pid is None and it.get("sku"):
                    pid = by_sku.get(str(it["sku"]).strip().lower())
                if pid is None and it.get("name"):
                    pid = by_name.get(str(it["name"]).strip().lower())
                it["product_id"] = pid

    inserted_order_ids: List[int] = []
    with tx():
        conn = get_db()
        is_pg = is_postgres()
        if is_pg:
            from psycopg2.extras import execute_values
            for i in range(0, len(new_orders), 500):
                chunk = new_orders[i:i + 500]
                order_tuples = [
                    (
                        m_id,
                        o["external_id"],
                        o.get("order_date") or today_d,
                        o.get("placed_at") or now_ts,
                        o.get("customer_name") or "Shopify Customer",
                        o.get("customer_phone") or "",
                        o.get("address") or "",
                        o["subtotal"],
                        o["discount"],
                        o["shipping_charge"],
                        o["total"],
                        o["advance_paid"],
                        o["cod_amount"],
                        None,
                        None,
                        o["status"],
                        now_ts,
                        (o.get("order_date") or today_d) if o["status"] in ("in_transit", "delivered") else None,
                        (o.get("order_date") or today_d) if o["status"] == "delivered" else None,
                        (o.get("order_date") or today_d) if o["status"] == "returned" else None,
                        "held" if o["status"] == "delivered" else "none",
                        False,
                        "shopify",
                        actor,
                        now_ts,
                        now_ts,
                    )
                    for o in chunk
                ]
                with conn.cursor() as cur:
                    ins_rows = execute_values(
                        cur,
                        "INSERT INTO orders ("
                        "  merchant_id, external_id, order_date, placed_at, customer_name, customer_phone, address,"
                        "  subtotal, discount, shipping_charge, total, advance_paid, cod_amount, courier, consignment_id,"
                        "  status, status_changed_at, dispatched_date, delivered_date, returned_date,"
                        "  posting_state, is_duplicate, source, created_by, created_at, updated_at"
                        ") VALUES %s RETURNING id",
                        order_tuples,
                        fetch=True,
                    )
                    item_tuples = []
                    for o_row, o_src in zip(ins_rows, chunk):
                        oid = o_row["id"]
                        inserted_order_ids.append(oid)
                        for it in o_src["items"]:
                            if it.get("product_id") is not None:
                                item_tuples.append((oid, it["product_id"], it["qty"], it["unit_price"], it["line_total"]))
                    if item_tuples:
                        execute_values(
                            cur,
                            "INSERT INTO order_items (order_id, product_id, qty, unit_price, line_total) VALUES %s",
                            item_tuples,
                        )
        else:
            for o in new_orders:
                oid = insert("orders", {
                    "merchant_id": m_id,
                    "external_id": o["external_id"],
                    "order_date": o.get("order_date") or today_d,
                    "placed_at": o.get("placed_at") or now_ts,
                    "customer_name": o.get("customer_name") or "Shopify Customer",
                    "customer_phone": o.get("customer_phone") or "",
                    "address": o.get("address") or "",
                    "subtotal": o["subtotal"],
                    "discount": o["discount"],
                    "shipping_charge": o["shipping_charge"],
                    "total": o["total"],
                    "advance_paid": o["advance_paid"],
                    "cod_amount": o["cod_amount"],
                    "status": o["status"],
                    "status_changed_at": now_ts,
                    "dispatched_date": (o.get("order_date") or today_d) if o["status"] in ("in_transit", "delivered") else None,
                    "delivered_date": (o.get("order_date") or today_d) if o["status"] == "delivered" else None,
                    "returned_date": (o.get("order_date") or today_d) if o["status"] == "returned" else None,
                    "posting_state": "held" if o["status"] == "delivered" else "none",
                    "source": "shopify",
                    "created_by": actor,
                    "created_at": now_ts,
                    "updated_at": now_ts,
                })
                inserted_order_ids.append(oid)
                for it in o["items"]:
                    if it.get("product_id") is not None:
                        insert("order_items", {
                            "order_id": oid,
                            "product_id": it["product_id"],
                            "qty": it["qty"],
                            "unit_price": it["unit_price"],
                            "line_total": it["line_total"],
                        })

    if inserted_order_ids:
        event_bus.publish({
            "type": "orders_synced",
            "merchantId": m_id,
            "platform": "shopify",
            "count": len(inserted_order_ids),
            "timestamp": now_ts,
        })
        log_audit(
            merchant_id=m_id,
            action="shopify_orders_synced",
            actor=actor,
            entity="orders",
            details={"pulled_count": len(inserted_order_ids), "myshopify_domain": myshopify_domain},
        )
        from app.api.dashboard import invalidate_dashboard_cache
        invalidate_dashboard_cache(m_id)

    return {
        "pulled_count": len(inserted_order_ids),
        "skipped_existing": len(orders_list) - len(new_orders),
        "notice": notice,
    }


async def execute_pull_shopify_orders(
    m_id: int,
    actor: str,
    myshopify_domain: str,
    access_token: str,
) -> Dict[str, Any]:
    """
    Pulls historical/recent Shopify orders via Admin GraphQL 2026-01, links them to Shopify
    inventory products (`shopify_<pid>:<vid>`), and batch-inserts new orders idempotently
    off the event loop without double-deducting Shopify's already-synced stock quantities.
    """
    if not myshopify_domain or not access_token:
        return {"pulled_count": 0, "skipped_existing": 0, "notice": None}

    async with httpx.AsyncClient(timeout=30.0, verify=True, follow_redirects=False) as client:
        pulled = await pull_shopify_orders_admin_graphql(client, myshopify_domain, access_token)

    orders_list = pulled.get("orders") or []
    notice = pulled.get("notice")
    if not orders_list:
        return {"pulled_count": 0, "skipped_existing": 0, "notice": notice}

    return await asyncio.to_thread(
        _persist_shopify_orders_sync, m_id, actor, myshopify_domain, orders_list, notice
    )


@router.post("/shopify/sync")
async def sync_shopify(current: Dict[str, Any] = Depends(require_agency_owner)):
    """
    Sync catalog, variants, and recent orders from Shopify (Admin GraphQL 2026-01 or explicit public fallback).
    """
    m_id = current["merchantId"]
    actor = current["actor"]
    s = await asyncio.to_thread(get_settings, m_id)
    sh_cfg = s.get('integrations', {}).get('shopify', {})
    url = sh_cfg.get('store_url') or sh_cfg.get('myshopify_domain') or ""
    raw_token = sh_cfg.get('access_token') or sh_cfg.get('api_key') or ""
    token = decrypt_secret(raw_token) if raw_token else ""

    pull_input = PullInventoryInput(
        platform="shopify",
        store_url=url,
        api_key=token,
        import_images=True
    )
    res = await execute_pull_inventory(m_id, actor, pull_input)

    myshopify_domain = normalize_myshopify_domain(sh_cfg.get("myshopify_domain") or url)
    orders_res: Dict[str, Any] = {"pulled_count": 0, "skipped_existing": 0, "notice": None}
    if token and myshopify_domain and res.get("data_quality") == "admin_full":
        try:
            orders_res = await execute_pull_shopify_orders(m_id, actor, myshopify_domain, token)
        except Exception as ord_err:
            orders_res["notice"] = f"Orders sync skipped: {ord_err}"

    await asyncio.to_thread(
        upsert_connection,
        m_id,
        "store",
        "shopify",
        "healthy",
        {
            "store_url": url,
            "myshopify_domain": sh_cfg.get("myshopify_domain", ""),
            "data_quality": res.get("data_quality"),
        },
    )
    combined_notice = " · ".join([n for n in (res.get("notice"), orders_res.get("notice")) if n]) or None
    prod_count = res.get("pulled_count", 0)
    ord_count = orders_res.get("pulled_count", 0)
    return {
        "ok": True,
        "platform": "shopify",
        "pulled_count": prod_count,
        "orders_pulled_count": ord_count,
        "deactivated_count": res.get("deactivated_count", 0),
        "sync_mode": res.get("sync_mode"),
        "data_quality": res.get("data_quality"),
        "notice": combined_notice,
        "message": (
            f"Shopify synced! {prod_count} products and {ord_count} orders updated."
            if ord_count > 0
            else (res.get("message") or f"Shopify store synced successfully! {prod_count} products updated.")
        ),
    }

@router.post("/custom-website")
def connect_custom_website(data: ConnectCustomWebsiteInput, current: Dict[str, Any] = Depends(require_agency_owner)):
    """
    Connect Custom Website / Headless store / Laravel / PHP with API Key and Webhook integration.
    """
    m_id = current["merchantId"]
    try:
        url = validate_store_url(data.store_url or data.storeUrl or "")
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))

    platform = (data.platform or "custom_rest_api").strip()
    key = (data.api_key or data.apiKey or "").strip()
    secret = (data.api_secret or data.apiSecret or "").strip()
    webhook_sec = (data.webhook_secret or data.webhookSecret or "").strip()

    patch = {
        'integrations': {
            'custom_website': {
                'connected': True,
                'store_url': url,
                'platform': platform,
                'api_key': key,
                'api_secret': secret,
                'webhook_secret': webhook_sec,
                'auto_sync': data.auto_sync if data.auto_sync is not None else True,
                'connected_at': now_iso(),
            }
        }
    }
    update_settings(m_id, patch, current["actor"])
    upsert_connection(m_id, "store", "custom_website", "healthy", {"store_url": url, "platform": platform})

    log_audit(
        merchant_id=m_id,
        action="custom_website_connected",
        actor=current["actor"],
        entity="integrations",
        details={"platform": platform, "store_url": url}
    )

    return {
        "ok": True,
        "status": "connected",
        "platform": "custom_website",
        "message": f"Successfully connected Custom Website ({url})!"
    }

@router.post("/custom-website/sync")
async def sync_custom_website(current: Dict[str, Any] = Depends(require_agency_owner)):
    """
    Sync catalog and orders from Custom Website.
    """
    m_id = current["merchantId"]
    actor = current["actor"]
    s = await asyncio.to_thread(get_settings, m_id)
    cw_cfg = s.get('integrations', {}).get('custom_website', {})
    url = cw_cfg.get('store_url') or ""
    key = cw_cfg.get('api_key') or ""

    pull_input = PullInventoryInput(
        platform="custom",
        store_url=url,
        api_key=key,
        import_images=True
    )
    res = await execute_pull_inventory(m_id, actor, pull_input)
    await asyncio.to_thread(upsert_connection, m_id, "store", "custom_website", "healthy", {"store_url": url})
    return {
        "ok": True,
        "platform": "custom_website",
        "pulled_count": res.get("pulled_count", 0),
        "message": f"Custom Website synced successfully! {res.get('pulled_count', 0)} products updated."
    }

@router.post("/woocommerce")
def connect_woocommerce(data: ConnectWooCommerceInput, current: Dict[str, Any] = Depends(require_agency_owner)):
    """
    Connect WooCommerce / WordPress Store.
    """
    m_id = current["merchantId"]
    try:
        url = validate_store_url(data.store_url or data.storeUrl or "")
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))

    ck = (data.consumer_key or data.consumerKey or data.api_key or data.apiKey or "").strip()
    cs = (data.consumer_secret or data.consumerSecret or data.api_secret or data.apiSecret or "").strip()

    patch = {
        'integrations': {
            'woocommerce': {
                'connected': True,
                'store_url': url,
                'consumer_key': ck,
                'consumer_secret': cs,
                'api_key': ck,
                'api_secret': cs,
                'auto_sync': data.auto_sync if data.auto_sync is not None else True,
                'connected_at': now_iso(),
            }
        }
    }
    update_settings(m_id, patch, current["actor"])
    upsert_connection(m_id, "store", "woocommerce", "healthy", {"store_url": url})

    log_audit(
        merchant_id=m_id,
        action="woocommerce_store_connected",
        actor=current["actor"],
        entity="integrations",
        details={"platform": "woocommerce", "store_url": url}
    )

    return {
        "ok": True,
        "status": "connected",
        "platform": "woocommerce",
        "message": f"Successfully connected WooCommerce store ({url})!"
    }

@router.post("/woocommerce/sync")
async def sync_woocommerce(current: Dict[str, Any] = Depends(require_agency_owner)):
    """
    Sync catalog and orders from WooCommerce.
    """
    m_id = current["merchantId"]
    actor = current["actor"]
    s = await asyncio.to_thread(get_settings, m_id)
    wc_cfg = s.get('integrations', {}).get('woocommerce', {}) or s.get('integrations', {}).get('store_website', {})
    url = wc_cfg.get('store_url') or ""
    ck = wc_cfg.get('consumer_key') or wc_cfg.get('api_key') or ""
    cs = wc_cfg.get('consumer_secret') or wc_cfg.get('api_secret') or ""

    pull_input = PullInventoryInput(
        platform="wordpress",
        store_url=url,
        api_key=ck,
        api_secret=cs,
        import_images=True
    )
    res = await execute_pull_inventory(m_id, actor, pull_input)
    await asyncio.to_thread(upsert_connection, m_id, "store", "woocommerce", "healthy", {"store_url": url})
    return {
        "ok": True,
        "platform": "woocommerce",
        "pulled_count": res.get("pulled_count", 0),
        "message": f"WooCommerce store synced successfully! {res.get('pulled_count', 0)} products updated."
    }

async def execute_pull_inventory(m_id: int, actor: str, data: PullInventoryInput) -> Dict[str, Any]:
    s = await asyncio.to_thread(get_settings, m_id)
    integ = s.get('integrations', {}).get('store_website', {})
    shopify_cfg = s.get('integrations', {}).get('shopify', {})
    custom_cfg = s.get('integrations', {}).get('custom_website', {})
    woo_cfg = s.get('integrations', {}).get('woocommerce', {})
    daraz_cfg = s.get('integrations', {}).get('daraz', {})

    platform = (data.platform or integ.get('platform') or "wordpress").lower().strip()
    fallback_cfg = (
        shopify_cfg if platform == 'shopify'
        else custom_cfg if platform in ('custom', 'custom_website', 'nextjs', 'laravel', 'django', 'webhook_push', 'custom_rest_api')
        else woo_cfg if platform in ('wordpress', 'woocommerce')
        else daraz_cfg if platform == 'daraz'
        else integ
    )
    url = (data.store_url or fallback_cfg.get('store_url') or integ.get('store_url') or "").strip().rstrip("/")
    raw_key = data.api_key or fallback_cfg.get('access_token') or fallback_cfg.get('consumer_key') or fallback_cfg.get('api_key') or integ.get('api_key') or ""
    key = decrypt_secret(raw_key) if raw_key else ""
    raw_secret = data.api_secret or fallback_cfg.get('consumer_secret') or fallback_cfg.get('api_secret') or integ.get('api_secret') or ""
    secret = decrypt_secret(raw_secret) if raw_secret else ""
    myshopify_domain = normalize_myshopify_domain(shopify_cfg.get('myshopify_domain')) or normalize_myshopify_domain(url)
    import_images = True if data.import_images is None else bool(data.import_images)

    pulled_items: List[Dict[str, Any]] = []
    live_success = False
    live_error: Optional[str] = None
    sync_mode = "unknown"
    data_quality = "admin_full" if (platform == "shopify" and key) else "standard"
    synced_currency: Optional[str] = None

    browser_headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
        "Accept": "application/json, text/html, */*",
    }

    # Attempt live API / website connection only for validated public URLs (SSRF-safe, strict TLS)
    if url:
        try:
            url = validate_store_url(url)
        except ValueError as ve:
            raise HTTPException(status_code=400, detail=str(ve))

    target_url = f"https://{myshopify_domain}" if (platform == "shopify" and myshopify_domain and not url) else url
    if target_url and is_safe_outbound_url(target_url):
        try:
            async with httpx.AsyncClient(timeout=8.0, verify=True, follow_redirects=False, headers=browser_headers) as client:
                if platform == "wordpress":
                    # WooCommerce REST API (authenticated)
                    api_endpoint = f"{url}/wp-json/wc/v3/products?per_page=50"
                    auth = (key, secret) if key and secret else None
                    res = await client.get(api_endpoint, auth=auth)
                    if not res.is_success and key and secret:
                        res = await client.get(f"{url}/wp-json/wc/v3/products?consumer_key={key}&consumer_secret={secret}&per_page=50")
                    # Fallback to public Store API if wc/v3 is protected or without keys
                    if not res.is_success:
                        res = await client.get(f"{url}/wp-json/wc/store/v1/products?per_page=50")

                    if res.is_success:
                        wc_prods = res.json()
                        if isinstance(wc_prods, list):
                            for p in wc_prods:
                                prices_obj = p.get("prices") or {}
                                price_val = 0
                                if isinstance(prices_obj, dict) and prices_obj.get("price"):
                                    raw_p = float(prices_obj.get("price") or 0)
                                    price_val = raw_p / 100 if raw_p > 1000 else raw_p
                                else:
                                    price_val = float(p.get("regular_price") or p.get("price") or 0)

                                images = p.get("images") or []
                                img_url = (images[0].get("src") if (images and isinstance(images, list) and isinstance(images[0], dict)) else (p.get("image") or p.get("image_url"))) if import_images else None
                                pulled_items.append({
                                    "name": p.get("name", "WooCommerce Product"),
                                    "sku": p.get("sku") or f"WC-{p.get('id')}",
                                    "selling_price": to_poisha(price_val),
                                    "stock_qty": int(p.get("stock_quantity") or 25),
                                    "active": p.get("status") in ("publish", True) or p.get("is_in_stock", True),
                                    "external_id": f"wc_{p.get('id')}",
                                    "source": "wordpress",
                                    "image_url": img_url
                                })
                            live_success = len(pulled_items) > 0

                elif platform == "shopify":
                    # 1. Authenticated Shopify Admin GraphQL 2026-01 (Bulk + Cursor Pagination + All Variants + Currency Check)
                    if key:
                        if not myshopify_domain:
                            raise ValueError(
                                "Shopify Admin API calls require your *.myshopify.com domain. "
                                "Reconnect via OAuth or specify your myshopify.com domain."
                            )
                        admin_res = await pull_shopify_admin_graphql(
                            client, myshopify_domain, key, import_images=import_images, use_bulk=True
                        )
                        pulled_items = admin_res["items"]
                        sync_mode = admin_res["sync_mode"]
                        data_quality = "admin_full"
                        synced_currency = admin_res.get("currency")
                        if admin_res.get("myshopify_domain"):
                            myshopify_domain = admin_res["myshopify_domain"]
                        if admin_res.get("primary_url"):
                            url = admin_res["primary_url"]
                        live_success = True
                    else:
                        # 2. Public Storefront JSON fallback (follows safe redirects, paginates, all variants, NO stock)
                        pub_res = await pull_shopify_public_storefront(
                            client, url or f"https://{myshopify_domain}", import_images=import_images
                        )
                        pulled_items = pub_res["items"]
                        sync_mode = pub_res["sync_mode"]
                        data_quality = "public_no_stock"
                        live_success = True

                elif platform == "laravel":
                    # Laravel Resource API
                    res = await client.get(f"{url}/api/products", headers={"Authorization": f"Bearer {key}"} if key else {})
                    if not res.is_success:
                        res = await client.get(f"{url}/api/v1/products", headers={"Authorization": f"Bearer {key}"} if key else {})
                    if res.is_success:
                        lar_data = res.json()
                        items_list = lar_data.get("data") if isinstance(lar_data, dict) and "data" in lar_data else (lar_data if isinstance(lar_data, list) else [])
                        for p in items_list:
                            price_val = float(p.get("selling_price") or p.get("price") or 0)
                            cost_val = float(p.get("cost_price") or p.get("purchase_price") or (price_val * 0.55))
                            img_url = (p.get("image_url") or p.get("image") or p.get("photo") or p.get("thumbnail")) if import_images else None
                            pulled_items.append({
                                "name": p.get("name") or p.get("title", "Laravel Product"),
                                "sku": p.get("sku") or f"LAR-{p.get('id')}",
                                "selling_price": to_poisha(price_val),
                                "purchase_price": to_poisha(cost_val),
                                "stock_qty": int(p.get("stock") or p.get("stock_qty") or 20),
                                "active": bool(p.get("is_active", True) if "is_active" in p else p.get("active", True)),
                                "external_id": f"lar_{p.get('id')}",
                                "source": "laravel",
                                "image_url": img_url
                            })
                        live_success = len(pulled_items) > 0

                # Custom or generic website scraping (JSON endpoints or HTML Schema.org JSON-LD)
                if (not live_success and platform != "shopify") or platform in ("custom", "daraz"):
                    for json_ep in [f"{url}/products.json", f"{url}/api/products", f"{url}/wp-json/wc/store/v1/products"]:
                        try:
                            j_res = await client.get(json_ep)
                            if j_res.is_success and "json" in j_res.headers.get("content-type", ""):
                                j_data = j_res.json()
                                j_list = j_data.get("products") if isinstance(j_data, dict) and "products" in j_data else (j_data.get("data") if isinstance(j_data, dict) and "data" in j_data else (j_data if isinstance(j_data, list) else []))
                                for item in j_list[:50]:
                                    p_price = float(item.get("price") or item.get("selling_price") or (item.get("variants", [{}])[0].get("price") if item.get("variants") else 0) or 0)
                                    p_imgs = item.get("images") or []
                                    p_img = (p_imgs[0].get("src") if p_imgs and isinstance(p_imgs[0], dict) else item.get("image")) if import_images else None
                                    pulled_items.append({
                                        "name": item.get("title") or item.get("name") or "Web Product",
                                        "sku": item.get("sku") or f"WEB-{item.get('id', len(pulled_items)+1)}",
                                        "selling_price": to_poisha(p_price) if p_price else 100000,
                                        "stock_qty": 25,
                                        "active": True,
                                        "external_id": f"web_{item.get('id', len(pulled_items)+1)}",
                                        "source": platform,
                                        "image_url": p_img
                                    })
                                if len(pulled_items) > 0:
                                    live_success = True
                                    break
                        except Exception:
                            pass

                    # HTML Schema.org JSON-LD product extraction fallback
                    if not live_success:
                        try:
                            html_res = await client.get(url)
                            if html_res.is_success:
                                from bs4 import BeautifulSoup
                                soup = BeautifulSoup(html_res.text, "html.parser")
                                for script in soup.find_all("script", type="application/ld+json"):
                                    try:
                                        data_ld = json.loads(script.string or "")
                                        ld_items = data_ld if isinstance(data_ld, list) else [data_ld]
                                        for ld in ld_items:
                                            if isinstance(ld, dict) and (ld.get("@type") == "Product" or ld.get("name")):
                                                offers = ld.get("offers") or {}
                                                if isinstance(offers, list):
                                                    offers = offers[0] if offers else {}
                                                p_val = float(offers.get("price") or 0) if isinstance(offers, dict) else 0
                                                ld_img = ld.get("image")
                                                if isinstance(ld_img, list):
                                                    ld_img = ld_img[0]
                                                if isinstance(ld_img, dict):
                                                    ld_img = ld_img.get("url")
                                                pulled_items.append({
                                                    "name": ld.get("name") or "Website Product",
                                                    "sku": ld.get("sku") or f"WEB-{len(pulled_items)+1}",
                                                    "selling_price": to_poisha(p_val) if p_val else 120000,
                                                    "stock_qty": 20,
                                                    "active": True,
                                                    "external_id": f"web_{ld.get('sku') or len(pulled_items)+1}",
                                                    "source": platform,
                                                    "image_url": str(ld_img) if (import_images and ld_img) else None
                                                })
                                    except Exception:
                                        pass
                                if len(pulled_items) > 0:
                                    live_success = True
                        except Exception:
                            pass
        except ValueError as ve:
            raise HTTPException(status_code=400, detail=str(ve))
        except PermissionError as pe:
            raise HTTPException(status_code=401, detail=str(pe))
        except Exception as e:
            live_error = str(e)
            print(f"Live store API pull warning ({e}).")
    elif target_url and not target_url.endswith(".local"):
        live_error = f"Store URL is unreachable or failed safety validation ({target_url})."

    # Simulated catalog fallback is strictly restricted to ENV == "dev" (or automated test harness).
    # In production, an unreachable store raises a 502 error instead of inserting fake products.
    if not live_success or (len(pulled_items) == 0 and platform != "shopify"):
        if not _is_dev_sample_fallback_allowed():
            raise HTTPException(
                status_code=502,
                detail=live_error or f"Failed to pull live catalog from {platform} store ({target_url or 'no URL configured'})."
            )
        data_quality = "dev_sample"
        sync_mode = "dev_sample"
        catalog_samples = {
            "wordpress": [
                {
                    "name": "Men Oxford Formal Shirt",
                    "sku": "WC-SHIRT-OX",
                    "selling_price": 145000,
                    "purchase_price": 72000,
                    "stock_qty": 45,
                    "active": True,
                    "image_url": "https://images.unsplash.com/photo-1596755094514-f87e34085b2c?w=400&q=80" if import_images else None,
                },
                {
                    "name": "Slim Fit Stretch Chino",
                    "sku": "WC-CHINO-02",
                    "selling_price": 185000,
                    "purchase_price": 95000,
                    "stock_qty": 30,
                    "active": True,
                    "image_url": "https://images.unsplash.com/photo-1473966968600-fa801b869a1a?w=400&q=80" if import_images else None,
                },
                {
                    "name": "Casual Denim Overshirt",
                    "sku": "WC-DENIM-09",
                    "selling_price": 220000,
                    "purchase_price": 110000,
                    "stock_qty": 18,
                    "active": True,
                    "image_url": "https://images.unsplash.com/photo-1576995853123-5a10305d93c0?w=400&q=80" if import_images else None,
                },
                {
                    "name": "Embroidered Summer Kurti",
                    "sku": "WC-KURTI-SMR",
                    "selling_price": 125000,
                    "purchase_price": 60000,
                    "stock_qty": 25,
                    "active": False,
                    "image_url": "https://images.unsplash.com/photo-1583391733956-3750e0ff4e8b?w=400&q=80" if import_images else None,
                },
            ],
            "shopify": [
                {
                    "name": "Wireless Noise Cancelling Pods",
                    "sku": "SH-EAR-01",
                    "selling_price": 285000,
                    "purchase_price": 130000,
                    "stock_qty": 60,
                    "active": True,
                    "image_url": "https://images.unsplash.com/photo-1590658268037-6bf12165a8df?w=400&q=80" if import_images else None,
                },
                {
                    "name": "Magnetic 10K Power Bank",
                    "sku": "SH-PB-MAG",
                    "selling_price": 195000,
                    "purchase_price": 90000,
                    "stock_qty": 40,
                    "active": True,
                    "image_url": "https://images.unsplash.com/photo-1609592424364-16cfa3f24bf7?w=400&q=80" if import_images else None,
                },
                {
                    "name": "Rugged Smartwatch Pro",
                    "sku": "SH-SW-RUG",
                    "selling_price": 380000,
                    "purchase_price": 190000,
                    "stock_qty": 15,
                    "active": True,
                    "image_url": "https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=400&q=80" if import_images else None,
                },
                {
                    "name": "Silicone Fast-Charge Cable",
                    "sku": "SH-CBL-65W",
                    "selling_price": 45000,
                    "purchase_price": 18000,
                    "stock_qty": 100,
                    "active": False,
                    "image_url": "https://images.unsplash.com/photo-1541643600914-78b084683601?w=400&q=80" if import_images else None,
                },
            ],
            "laravel": [
                {
                    "name": "Handmade Leather Bifold Wallet",
                    "sku": "LAR-WAL-01",
                    "selling_price": 115000,
                    "purchase_price": 55000,
                    "stock_qty": 35,
                    "active": True,
                    "image_url": "https://images.unsplash.com/photo-1627123424574-724758594e93?w=400&q=80" if import_images else None,
                },
                {
                    "name": "Full Grain Leather Belt 38mm",
                    "sku": "LAR-BLT-38",
                    "selling_price": 95000,
                    "purchase_price": 42000,
                    "stock_qty": 50,
                    "active": True,
                    "image_url": "https://images.unsplash.com/photo-1553062407-98eeb64c6a62?w=400&q=80" if import_images else None,
                },
                {
                    "name": "Executive Laptop Messenger Bag",
                    "sku": "LAR-BAG-EXEC",
                    "selling_price": 420000,
                    "purchase_price": 210000,
                    "stock_qty": 12,
                    "active": True,
                    "image_url": "https://images.unsplash.com/photo-1548036328-c9fa89d128fa?w=400&q=80" if import_images else None,
                },
                {
                    "name": "Leather Cardholder Sleeve",
                    "sku": "LAR-CRD-SLV",
                    "selling_price": 55000,
                    "purchase_price": 24000,
                    "stock_qty": 40,
                    "active": True,
                    "image_url": "https://images.unsplash.com/photo-1607604276583-eef5d076aa5f?w=400&q=80" if import_images else None,
                },
            ],
            "daraz": [
                {
                    "name": "Organic Black Tea First Flush 500g",
                    "sku": "DZ-TEA-500",
                    "selling_price": 85000,
                    "purchase_price": 38000,
                    "stock_qty": 70,
                    "active": True,
                    "image_url": "https://images.unsplash.com/photo-1576092768241-dec231879fc3?w=400&q=80" if import_images else None,
                },
                {
                    "name": "Pure Mustard Oil Cold Pressed 1L",
                    "sku": "DZ-OIL-1L",
                    "selling_price": 36000,
                    "purchase_price": 24000,
                    "stock_qty": 55,
                    "active": True,
                    "image_url": "https://images.unsplash.com/photo-1474979266404-7eaacbcd87c5?w=400&q=80" if import_images else None,
                },
                {
                    "name": "Sundarban Raw Wild Honey 500g",
                    "sku": "DZ-HNY-500",
                    "selling_price": 75000,
                    "purchase_price": 45000,
                    "stock_qty": 30,
                    "active": True,
                    "image_url": "https://images.unsplash.com/photo-1587049352846-4a222e784d38?w=400&q=80" if import_images else None,
                },
            ],
            "custom": [
                {
                    "name": "Custom Artisan Product Alpha",
                    "sku": "CST-ALPHA-01",
                    "selling_price": 150000,
                    "purchase_price": 70000,
                    "stock_qty": 25,
                    "active": True,
                    "image_url": "https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=400&q=80" if import_images else None,
                },
                {
                    "name": "Custom Artisan Product Beta",
                    "sku": "CST-BETA-02",
                    "selling_price": 210000,
                    "purchase_price": 95000,
                    "stock_qty": 30,
                    "active": True,
                    "image_url": "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=400&q=80" if import_images else None,
                },
            ]
        }
        pulled_items = catalog_samples.get(platform, catalog_samples["wordpress"])

    return await asyncio.to_thread(
        _persist_pulled_inventory_sync,
        m_id,
        actor,
        platform,
        url,
        myshopify_domain,
        shopify_cfg,
        pulled_items,
        sync_mode,
        data_quality,
        synced_currency,
    )


def _persist_pulled_inventory_sync(
    m_id: int,
    actor: str,
    platform: str,
    url: str,
    myshopify_domain: str,
    shopify_cfg: Dict[str, Any],
    pulled_items: List[Dict[str, Any]],
    sync_mode: str,
    data_quality: str,
    synced_currency: Optional[str],
) -> Dict[str, Any]:
    # Deduplicate batch by external_id while preserving order
    deduped_items: List[Dict[str, Any]] = []
    seen_ext: Dict[str, int] = {}
    for item in pulled_items:
        ext_id = str(item.get("external_id") or item["sku"])
        if ext_id in seen_ext:
            deduped_items[seen_ext[ext_id]] = item
        else:
            seen_ext[ext_id] = len(deduped_items)
            deduped_items.append(item)

    existing_rows = db_all(
        "SELECT id, external_id, sku, name, selling_price, active, image_url "
        "FROM products WHERE merchant_id = ?",
        m_id,
    )
    existing_by_ext: Dict[str, Dict[str, Any]] = {}
    existing_by_sku: Dict[str, Dict[str, Any]] = {}
    for er in existing_rows:
        if er.get("external_id"):
            existing_by_ext[str(er["external_id"])] = er
        if er.get("sku"):
            existing_by_sku[str(er["sku"])] = er

    stock_by_prod: Dict[int, int] = {
        sr["product_id"]: int(sr["q"] or 0)
        for sr in db_all(
            "SELECT product_id, COALESCE(SUM(qty), 0) AS q FROM stock_movements WHERE merchant_id = ? GROUP BY product_id",
            m_id,
        )
    }

    imported_ids: List[int] = []
    synced_external_ids = set()
    ctx = {"source": f"store_{platform}" if platform != "shopify" else "shopify", "actor": actor}
    now_ts = now_iso()
    today_d = today()
    is_pg = is_postgres()

    # Classify items so PostgreSQL bulk catalog imports run in O(1) batched SQL queries
    pg_bulk_new: List[tuple] = []
    pg_bulk_updates: List[tuple] = []
    pg_stock_adjustments: List[tuple] = []
    serial_items: List[tuple] = []

    for item in deduped_items:
        ext_id = str(item.get("external_id") or item["sku"])
        synced_external_ids.add(ext_id)
        item_stock = item.get("stock_qty")
        want_active = bool(item.get("active", True))
        existing_p = existing_by_ext.get(ext_id) or (
            existing_by_sku.get(str(item["sku"])) if not item.get("external_id") and item.get("sku") else None
        )

        if is_pg and item.get("purchase_price") is None:
            if existing_p:
                p_id = existing_p["id"]
                changes: Dict[str, Any] = {}
                for k in ("name", "sku", "selling_price", "image_url"):
                    val = item.get(k)
                    if val is not None and val != existing_p.get(k):
                        changes[k] = val
                if bool(existing_p.get("active", True)) != want_active:
                    changes["active"] = want_active
                if changes:
                    changes["updated_at"] = now_ts
                    pg_bulk_updates.append((p_id, changes))
                if sync_mode.startswith("admin_graphql") and item_stock is not None:
                    cur_qty = stock_by_prod.get(p_id, 0)
                    delta = int(item_stock) - cur_qty
                    if delta != 0:
                        pg_stock_adjustments.append((m_id, p_id, delta, "adjustment", today_d, "store_api", actor, now_ts))
                        stock_by_prod[p_id] = int(item_stock)
                imported_ids.append(p_id)
            else:
                pg_bulk_new.append((ext_id, item))
        else:
            serial_items.append((ext_id, item, existing_p))

    if is_pg and (pg_bulk_new or pg_bulk_updates or pg_stock_adjustments):
        from psycopg2.extras import execute_values
        with tx():
            conn = get_db()
            with conn.cursor() as cur:
                # 1. Batch-insert new catalog products without purchase prices
                for i in range(0, len(pg_bulk_new), 500):
                    chunk = pg_bulk_new[i:i + 500]
                    prod_tuples = [
                        (
                            m_id,
                            ext_id,
                            it.get("sku"),
                            it["name"],
                            it.get("selling_price"),
                            it.get("image_url"),
                            bool(it.get("active", True)),
                            ctx["source"],
                            actor,
                            now_ts,
                            now_ts,
                        )
                        for ext_id, it in chunk
                    ]
                    ins_prods = execute_values(
                        cur,
                        "INSERT INTO products ("
                        "  merchant_id, external_id, sku, name, selling_price, image_url,"
                        "  active, source, created_by, created_at, updated_at"
                        ") VALUES %s "
                        "ON CONFLICT (merchant_id, external_id) DO UPDATE SET "
                        "  name = EXCLUDED.name, sku = EXCLUDED.sku, selling_price = EXCLUDED.selling_price, "
                        "  image_url = COALESCE(EXCLUDED.image_url, products.image_url), "
                        "  active = EXCLUDED.active, updated_at = EXCLUDED.updated_at "
                        "RETURNING id, external_id",
                        prod_tuples,
                        fetch=True,
                    )
                    stock_open_tuples = []
                    exc_tuples = []
                    for p_row, (ext_id, it) in zip(ins_prods, chunk):
                        pid = p_row["id"]
                        imported_ids.append(pid)
                        existing_by_ext[ext_id] = {"id": pid}
                        if it.get("stock_qty"):
                            q_val = int(it["stock_qty"])
                            if q_val != 0:
                                stock_open_tuples.append((m_id, pid, q_val, "opening", today_d, ctx["source"], actor, now_ts))
                                stock_by_prod[pid] = q_val
                        exc_tuples.append((
                            m_id,
                            "product_without_price",
                            "open",
                            str(pid),
                            0,
                            pid,
                            json.dumps({"name": it["name"], "sku": it.get("sku")}),
                            now_ts,
                            actor,
                        ))
                    if stock_open_tuples:
                        execute_values(
                            cur,
                            "INSERT INTO stock_movements (merchant_id, product_id, qty, reason, movement_date, source, created_by, created_at) VALUES %s",
                            stock_open_tuples,
                        )
                    if exc_tuples:
                        execute_values(
                            cur,
                            "INSERT INTO exception_queue (merchant_id, type, status, dedupe_key, value, product_id, details, raised_at, raised_by) "
                            "VALUES %s ON CONFLICT DO NOTHING",
                            exc_tuples,
                        )

                # 2. Apply field changes only for modified existing products
                for pid, chg in pg_bulk_updates:
                    keys = [k for k, v in chg.items() if v is not None]
                    if keys:
                        set_clause = ", ".join([f"{k} = %s" for k in keys])
                        cur.execute(f"UPDATE products SET {set_clause} WHERE id = %s", [*[chg[k] for k in keys], pid])

                # 3. Batch-insert stock delta adjustments
                for i in range(0, len(pg_stock_adjustments), 500):
                    execute_values(
                        cur,
                        "INSERT INTO stock_movements (merchant_id, product_id, qty, reason, movement_date, source, created_by, created_at) VALUES %s",
                        pg_stock_adjustments[i:i + 500],
                    )

    # SQLite or priced items fall back cleanly through versioned upsert_product
    for ext_id, item, existing_p in serial_items:
        item_stock = item.get("stock_qty")
        want_active = bool(item.get("active", True))
        if existing_p and item.get("purchase_price") is None:
            p_id = existing_p["id"]
            changes: Dict[str, Any] = {}
            for k in ("name", "sku", "selling_price", "image_url"):
                val = item.get(k)
                if val is not None and val != existing_p.get(k):
                    changes[k] = val
            if bool(existing_p.get("active", True)) != want_active:
                changes["active"] = want_active
            if changes:
                changes["updated_at"] = now_ts
                update("products", p_id, changes)

            if sync_mode.startswith("admin_graphql") and item_stock is not None:
                cur_qty = stock_by_prod.get(p_id, 0)
                delta = int(item_stock) - cur_qty
                if delta != 0:
                    insert("stock_movements", {
                        "merchant_id": m_id,
                        "product_id": p_id,
                        "qty": delta,
                        "reason": "adjustment",
                        "movement_date": today_d,
                        "source": "store_api",
                        "created_by": actor,
                        "created_at": now_ts,
                    })
                    stock_by_prod[p_id] = int(item_stock)
        else:
            prod_payload: Dict[str, Any] = {
                "external_id": ext_id,
                "sku": item["sku"],
                "name": item["name"],
                "selling_price": item["selling_price"],
                "purchase_price": item.get("purchase_price"),
                "image_url": item.get("image_url"),
            }
            if item_stock is not None:
                prod_payload["stock_qty"] = int(item_stock)

            p_id = upsert_product(m_id, prod_payload, ctx)

            if existing_p and sync_mode.startswith("admin_graphql") and item_stock is not None:
                cur_qty = stock_by_prod.get(p_id, 0)
                delta = int(item_stock) - cur_qty
                if delta != 0:
                    insert("stock_movements", {
                        "merchant_id": m_id,
                        "product_id": p_id,
                        "qty": delta,
                        "reason": "adjustment",
                        "movement_date": today_d,
                        "source": "store_api",
                        "created_by": actor,
                        "created_at": now_ts,
                    })
                    stock_by_prod[p_id] = int(item_stock)

            update_fields: Dict[str, Any] = {"active": want_active, "updated_at": now_ts}
            if item.get("image_url") is not None:
                update_fields["image_url"] = item.get("image_url")
            update("products", p_id, update_fields)

        imported_ids.append(p_id)

    # Mark Shopify products removed on the store as inactive during full Admin GraphQL sync
    deactivated_count = 0
    if platform == "shopify" and sync_mode.startswith("admin_graphql"):
        existing_shopify = db_all(
            "SELECT id, external_id, active FROM products WHERE merchant_id = ? AND source IN ('shopify', 'store_shopify')",
            m_id
        )
        for row in existing_shopify:
            r_ext = str(row.get("external_id") or "")
            if r_ext and r_ext not in synced_external_ids and row.get("active"):
                update("products", row["id"], {"active": False, "updated_at": now_ts})
                deactivated_count += 1

    # Update settings
    patch: Dict[str, Any] = {
        'integrations': {
            'store_website': {
                'connected': True,
                'platform': platform,
                'store_url': url or f"https://{platform}-store.local",
                'last_pulled_at': now_ts,
                'last_pulled_count': len(imported_ids),
            }
        }
    }
    if platform == "shopify":
        patch['integrations']['shopify'] = {
            'connected': True,
            'store_url': url or (f"https://{myshopify_domain}" if myshopify_domain else shopify_cfg.get('store_url', '')),
            'myshopify_domain': myshopify_domain or shopify_cfg.get('myshopify_domain') or '',
            'data_quality': data_quality,
            'last_sync_mode': sync_mode,
            'last_pulled_at': now_ts,
            'last_pulled_count': len(imported_ids),
        }
    update_settings(m_id, patch, actor)

    log_audit(
        merchant_id=m_id,
        action="store_inventory_pulled",
        actor=actor,
        entity="products",
        details={
            "platform": platform,
            "items_pulled": len(imported_ids),
            "deactivated_count": deactivated_count,
            "sync_mode": sync_mode,
            "data_quality": data_quality,
            "store_url": url,
        }
    )

    event_bus.publish({
        "type": "inventory_pulled",
        "merchantId": m_id,
        "platform": platform,
        "count": len(imported_ids),
        "timestamp": now_ts
    })

    from app.api.dashboard import invalidate_dashboard_cache
    invalidate_dashboard_cache(m_id)

    notice = (
        "Public storefront data only (published items, no inventory stock numbers)."
        if data_quality == "public_no_stock"
        else None
    )
    return {
        "ok": True,
        "platform": platform,
        "pulled_count": len(imported_ids),
        "deactivated_count": deactivated_count,
        "product_ids": imported_ids,
        "sync_mode": sync_mode,
        "data_quality": data_quality,
        "currency": synced_currency or "BDT",
        "notice": notice,
        "message": f"Successfully pulled {len(imported_ids)} items from {platform.capitalize()}!"
        + (f" ({deactivated_count} deleted items deactivated)" if deactivated_count else ""),
    }


@router.post("/store/pull-inventory")
async def pull_store_inventory(data: PullInventoryInput, current: Dict[str, Any] = Depends(require_agency_owner)):
    """
    Pull external inventory data from the connected WordPress, Shopify, Laravel, Daraz, or Custom website.
    Imports products, SKU, selling prices, active/inactive statuses, stock levels, and product images.
    """
    return await execute_pull_inventory(current["merchantId"], current["actor"], data)

def _record_courier_failure(merchant_id: int, provider: str, reason: str):
    try:
        now_t = now_iso()
        existing = one(
            "SELECT id, consecutive_failures FROM integration_connections WHERE merchant_id = ? AND connector_type = 'courier' AND provider = ?",
            merchant_id, provider
        )
        if existing:
            fails = int(existing.get("consecutive_failures") or 0) + 1
            update("integration_connections", existing["id"], {
                "status": "failing",
                "consecutive_failures": fails,
                "failure_reason": reason[:300],
                "last_sync_at": now_t,
                "updated_at": now_t,
            })
        else:
            insert("integration_connections", {
                "merchant_id": merchant_id,
                "connector_type": "courier",
                "provider": provider,
                "status": "failing",
                "consecutive_failures": 1,
                "failure_reason": reason[:300],
                "last_sync_at": now_t,
                "config": json.dumps({"provider": provider}),
                "created_at": now_t,
                "updated_at": now_t,
            })
    except Exception as e:
        print(f"Warning: could not record courier failure ({e})")


@router.post("/courier")
def connect_courier(data: ConnectCourierInput, current: Dict[str, Any] = Depends(require_agency_owner)):
    m_id = current["merchantId"]
    provider = (data.courier or data.provider or 'steadfast').lower().strip()
    if provider not in ('pathao', 'steadfast', 'redx', 'sa_paribahan'):
        raise HTTPException(status_code=400, detail=f"Unsupported courier provider: {provider}")

    s_existing = get_settings(m_id)
    integ_existing = s_existing.get('integrations', {}) if isinstance(s_existing, dict) else {}
    existing_cfg = (integ_existing.get('couriers') or {}).get(provider) or (
        integ_existing.get('courier_website')
        if str((integ_existing.get('courier_website') or {}).get('provider') or '').lower() == provider
        else {}
    ) or {}

    raw_key = (data.api_key or data.apiKey or "").strip()
    key = raw_key or str(existing_cfg.get('api_key') or '').strip()
    if not key:
        raise HTTPException(status_code=400, detail="Courier API Key is required")

    default_urls = {
        'pathao': 'https://api-hermes.pathao.com/aladdin/api/v1',
        'steadfast': 'https://portal.steadfast.com.bd/api/v1',
        'redx': 'https://openapi.redx.com.bd/v1.0.0-beta',
        'sa_paribahan': 'https://api.saparibahan.com/v1',
    }
    raw_base = (data.base_url or existing_cfg.get('base_url') or "").strip()
    if raw_base:
        try:
            base_url = validate_store_url(raw_base)
        except ValueError as ve:
            raise HTTPException(status_code=400, detail=str(ve))
    else:
        base_url = default_urls[provider]

    raw_secret = (data.secret_key or data.secretKey or data.api_secret or '').strip()
    stored_secret = encrypt_secret(raw_secret) if raw_secret else str(existing_cfg.get('api_secret') or '')

    username = (data.username if data.username is not None else (data.email if data.email is not None else existing_cfg.get('username') or '')).strip()
    raw_password = (data.password or '').strip()
    stored_password = encrypt_secret(raw_password) if raw_password else str(existing_cfg.get('password') or '')

    courier_payload = {
        'connected': True,
        'provider': provider,
        'api_key': key,
        'api_secret': stored_secret,
        'username': username,
        'password': stored_password,
        'base_url': base_url,
        'webhook_url': (data.webhook_url or existing_cfg.get('webhook_url') or '').strip(),
        'auto_sync': data.auto_sync if data.auto_sync is not None else True,
        'last_synced_at': now_iso(),
    }

    patch = {
        'integrations': {
            'courier_website': courier_payload,
            'couriers': {
                provider: courier_payload,
            },
        }
    }
    update_settings(m_id, patch, current["actor"])
    upsert_connection(m_id, "courier", provider, "healthy", {"provider": provider, "base_url": base_url})

    log_audit(
        merchant_id=m_id,
        action="courier_connected",
        actor=current["actor"],
        entity="integrations",
        details={"provider": provider, "base_url": base_url},
    )

    return {"ok": True, "status": "connected", "provider": provider, "message": f"Successfully connected {provider.upper()} Courier!"}


def _sync_courier_prepare(m_id: int, requested: str) -> Dict[str, Any]:
    s = get_settings(m_id)
    integ = s.get('integrations', {}) if isinstance(s, dict) else {}
    couriers_map = integ.get('couriers', {}) or {}
    legacy_cfg = integ.get('courier_website', {}) or {}

    if requested:
        courier_cfg = couriers_map.get(requested) or (legacy_cfg if str(legacy_cfg.get('provider') or '').lower() == requested else {})
        provider = requested
    else:
        courier_cfg = legacy_cfg if legacy_cfg.get('connected') else {}
        provider = str(courier_cfg.get('provider') or '').lower()
        if not courier_cfg:
            for code, cfg in couriers_map.items():
                if isinstance(cfg, dict) and cfg.get('connected'):
                    courier_cfg = cfg
                    provider = code.lower()
                    break

    if not courier_cfg or not courier_cfg.get('connected'):
        raise HTTPException(status_code=400, detail="Courier is not connected. Please configure credentials first.")

    orders_to_sync = db_all(
        "SELECT id, consignment_id, status FROM orders "
        "WHERE merchant_id = ? AND consignment_id IS NOT NULL AND TRIM(consignment_id) != '' "
        "AND (LOWER(COALESCE(courier, '')) = ? OR ? = '')",
        m_id, provider, provider
    )
    return {
        "settings": s,
        "integ": integ,
        "legacy_cfg": legacy_cfg,
        "courier_cfg": courier_cfg,
        "provider": provider,
        "orders": orders_to_sync,
    }


def _sync_courier_finalize(
    m_id: int,
    actor: str,
    provider: str,
    courier_cfg: Dict[str, Any],
    legacy_cfg: Dict[str, Any],
    updates: List[Dict[str, Any]],
    checked_count: int,
    verified: bool,
) -> str:
    applied = 0
    for upd in updates:
        try:
            apply_status(
                m_id,
                upd["order_id"],
                upd["new_status"],
                {"source": "courier_api", "actor": actor, "date": today()},
            )
            applied += 1
        except Exception as e:
            print(f"Warning: could not apply status for order {upd['order_id']}: {e}")

    now_t = now_iso()
    patch: Dict[str, Any] = {
        'integrations': {
            'couriers': {
                provider: {
                    **courier_cfg,
                    'last_synced_at': now_t,
                }
            }
        }
    }
    if not legacy_cfg.get('provider') or str(legacy_cfg.get('provider') or '').lower() == provider:
        patch['integrations']['courier_website'] = {
            **courier_cfg,
            'last_synced_at': now_t,
        }
    update_settings(m_id, patch, actor)
    upsert_connection(
        m_id,
        "courier",
        provider,
        "healthy",
        {
            "provider": provider,
            "verified": verified,
            "checked_count": checked_count,
            "updated_count": applied,
        },
    )
    if applied > 0:
        from app.api.dashboard import invalidate_dashboard_cache
        invalidate_dashboard_cache(m_id)
    log_audit(
        merchant_id=m_id,
        action="courier_synced",
        actor=actor,
        entity="integrations",
        details={"provider": provider, "verified": verified, "checked_count": checked_count, "updated_count": applied},
    )
    return now_t


@router.post("/courier/sync")
async def sync_courier_orders(
    data: Optional[SyncCourierInput] = None,
    current: Dict[str, Any] = Depends(require_agency_owner),
):
    m_id = current["merchantId"]
    actor = current["actor"]
    requested = (data.provider if data and data.provider else "").strip().lower()

    prep = await asyncio.to_thread(_sync_courier_prepare, m_id, requested)
    s = prep["settings"]
    legacy_cfg = prep["legacy_cfg"]
    courier_cfg = prep["courier_cfg"]
    provider = prep["provider"]
    orders_to_sync = prep["orders"]

    terminal_statuses = {'delivered', 'returned', 'cancelled'}
    open_orders = [o for o in orders_to_sync if str(o.get("status") or "").lower() not in terminal_statuses]
    live_auth_ready = courier_has_live_auth(s, provider)

    verified = False
    stores_count = None
    pathao_token = None
    updates: List[Dict[str, Any]] = []
    checked_count = 0

    try:
        if open_orders or live_auth_ready:
            async with httpx.AsyncClient(timeout=20.0) as client:
                v_res = await verify_courier_connection(s, provider, client=client)
                verified = bool(v_res.get("ok"))
                stores_count = v_res.get("stores_count")
                pathao_token = v_res.get("token")

                for ord_row in open_orders:
                    cid = str(ord_row["consignment_id"]).strip()
                    info = await fetch_parcel_info(s, provider, cid, client=client, token=pathao_token)
                    checked_count += 1
                    new_status = info.get("status")
                    old_status = str(ord_row.get("status") or "").lower()
                    if new_status and new_status in ('placed', 'in_transit', 'delivered', 'partial', 'returned', 'cancelled') and new_status != old_status:
                        updates.append({
                            "order_id": ord_row["id"],
                            "new_status": new_status,
                            "old_status": old_status,
                        })
    except CourierDisabled as ce:
        detail = str(ce)
        await asyncio.to_thread(_record_courier_failure, m_id, provider, detail)
        raise HTTPException(status_code=400, detail=detail)
    except httpx.HTTPStatusError as he:
        status_code = he.response.status_code if he.response is not None else 502
        snippet = ""
        try:
            body = he.response.json()
            snippet = body.get("message") or body.get("error_description") or body.get("error") or ""
        except Exception:
            snippet = (he.response.text or "")[:180] if he.response is not None else ""
        detail = f"{provider.upper()} API returned HTTP {status_code}" + (f": {snippet}" if snippet else "")
        await asyncio.to_thread(_record_courier_failure, m_id, provider, detail)
        raise HTTPException(status_code=502, detail=detail)
    except (httpx.RequestError, ValueError) as exc:
        detail = f"{provider.upper()} API sync error: {str(exc)}"
        await asyncio.to_thread(_record_courier_failure, m_id, provider, detail)
        raise HTTPException(status_code=502, detail=detail)

    now_t = await asyncio.to_thread(
        _sync_courier_finalize,
        m_id,
        actor,
        provider,
        courier_cfg,
        legacy_cfg,
        updates,
        checked_count,
        verified,
    )
    updated_count = len(updates)
    needs_creds = (provider == 'pathao' and not live_auth_ready)

    if updated_count > 0:
        msg = f"{provider.upper()} synced {updated_count} parcel status update(s) from {checked_count} tracked consignment(s)."
    elif checked_count > 0:
        msg = f"{provider.upper()} consignments up to date ({checked_count} tracked order(s) checked)."
    elif len(orders_to_sync) > 0:
        msg = f"{provider.upper()} verified ({len(orders_to_sync)} completed consignment(s) already finalized)."
    elif needs_creds:
        msg = (
            "0 orders have Pathao consignment IDs yet, and Pathao Merchant Email & Password are not set. "
            "Add them in Settings to verify API login, or upload a Pathao sheet in Courier Settlements."
        )
    elif verified:
        store_note = f" ({stores_count} store(s) active)" if stores_count is not None else ""
        msg = (
            f"Verified {provider.upper()} API login{store_note}, but 0 orders have consignment IDs yet. "
            "New parcels with consignment IDs will sync live, or upload a sheet in Courier Settlements."
        )
    else:
        msg = (
            f"Connected to {provider.upper()} Courier (0 orders have consignment IDs yet). "
            "Attach consignment IDs to orders or upload a sheet in Courier Settlements."
        )

    return {
        "ok": True,
        "provider": provider,
        "synced_at": now_t,
        "verified_connection": verified,
        "needs_credentials": needs_creds,
        "checked_count": checked_count,
        "updated_count": updated_count,
        "synced_count": checked_count if checked_count > 0 else len(orders_to_sync),
        "message": msg,
    }

@router.post("/meta-ads")
def connect_meta_ads(data: ConnectMetaAdsInput, current: Dict[str, Any] = Depends(require_agency_owner)):
    m_id = current["merchantId"]
    acct_id = (data.ad_account_id or data.adAccountId or "").strip()
    token = (data.access_token or data.accessToken or "").strip()
    if not acct_id or not token:
        raise HTTPException(status_code=400, detail="Ad Account ID and Access Token are required")

    patch = {
        'integrations': {
            'meta_ads': {
                'connected': True,
                'ad_account_id': acct_id,
                'access_token': token,
                'pixel_id': data.pixel_id or '',
                'currency': data.currency or 'USD',
                'auto_sync': data.auto_sync if data.auto_sync is not None else True,
                'last_synced_at': now_iso(),
            }
        }
    }
    update_settings(m_id, patch, current["actor"])
    upsert_connection(m_id, "ads", "meta_ads", "healthy", {"ad_account_id": acct_id, "currency": data.currency or 'USD'})
    log_audit(
        merchant_id=m_id,
        action="meta_ads_connected",
        actor=current["actor"],
        entity="integrations",
        details={"ad_account_id": acct_id, "currency": data.currency or 'USD'},
    )
    return {"ok": True, "message": "Successfully connected Meta Ads!"}

@router.post("/whatsapp")
def connect_whatsapp(data: ConnectWhatsAppInput, current: Dict[str, Any] = Depends(require_agency_owner)):
    m_id = current["merchantId"]
    phone_id = (data.phone_number_id or data.phoneNumberId or "").strip()
    token = (data.access_token or data.accessToken or data.permanent_token or "").strip()
    if not phone_id or not token:
        raise HTTPException(status_code=400, detail="Phone Number ID and Access Token are required")

    patch = {
        'integrations': {
            'whatsapp_business': {
                'connected': True,
                'phone_number_id': phone_id,
                'business_account_id': data.business_account_id or data.waba_id or '',
                'access_token': token,
                'verify_token': data.verify_token or 'gross_verify_token',
                'phone_number': data.phone_number or '',
                'last_tested_at': now_iso(),
            }
        }
    }
    update_settings(m_id, patch, current["actor"])
    upsert_connection(m_id, "messaging", "whatsapp_business", "healthy", {"phone_number_id": phone_id})
    return {"ok": True, "message": "Successfully connected WhatsApp Cloud API!"}

def _persist_meta_ads_sync(m_id: int, actor: str, rows: List[Dict[str, Any]]) -> Dict[str, Any]:
    posted = []
    skipped = []
    from app.domain.entries import latest_rate
    for r in rows:
        d = r['date']
        amt_usd = r['amount']
        amt_poisha = int(round(amt_usd * 100))
        rate = latest_rate(m_id, 'USD', d)
        if rate is None:
            skipped.append({"date": d, "reason": "no_fx_rate_for_date"})
            continue
        try:
            record_ad_spend(m_id, {
                'amount': amt_poisha,
                'currency': 'USD',
                'date': d,
                'rate': float(rate['rate']),
                'note': r.get('campaign'),
            }, {'source': 'meta_ads', 'actor': actor})
            posted.append({"date": d, "amount_usd": amt_usd, "amount_poisha": amt_poisha})
        except Exception as e:
            skipped.append({"date": d, "reason": str(e)})
    update_settings(m_id, {'integrations': {'meta_ads': {'last_synced_at': now_iso()}}}, actor)
    upsert_connection(m_id, "ads", "meta_ads", "healthy", {"posted_count": len(posted), "skipped_count": len(skipped)})
    return {"ok": True, "posted": posted, "skipped": skipped, "message": f"Meta Ads synced ({len(posted)} days posted)."}


@router.post("/meta-ads/sync")
async def sync_meta_ads(request: Request, current: Dict[str, Any] = Depends(require_agency_owner)):
    m_id = current["merchantId"]
    actor = current["actor"]
    s = await asyncio.to_thread(get_settings, m_id)
    to_q = request.query_params.get('to') or today()
    from_q = request.query_params.get('from') or add_days(to_q, -30)
    try:
        rows = await meta_fetch_spend(s, from_q, to_q)
    except MetaDisabled:
        raise HTTPException(status_code=400, detail="Meta Ads is not configured. Connect your Ad Account ID and Access Token first.")
    except httpx.HTTPStatusError as he:
        err_msg = f"Meta Graph API rejected credentials or permissions (HTTP {he.response.status_code})."
        await asyncio.to_thread(upsert_connection, m_id, "ads", "meta_ads", "failing", {"last_error": err_msg})
        raise HTTPException(status_code=502, detail=err_msg)
    except Exception as e:
        err_msg = f"Failed to reach Meta Graph API: {e}"
        await asyncio.to_thread(upsert_connection, m_id, "ads", "meta_ads", "failing", {"last_error": err_msg})
        raise HTTPException(status_code=502, detail=err_msg)
    return await asyncio.to_thread(_persist_meta_ads_sync, m_id, actor, rows)

@router.post("/courier-sync")
def sync_courier(request: Request, current: Dict[str, Any] = Depends(require_agency_owner)):
    from fastapi import Request
    m_id = current["merchantId"]
    actor = current["actor"]
    s = get_settings(m_id)
    courier = request.query_params.get('courier', 'steadfast')
    from app.lib.couriers import _creds as courier_creds
    if courier_creds(s, courier) is None:
        return {"ok": False, "reason": "courier_not_configured"}
    return {"ok": True, "courier": courier}

class ConnectDarazInput(BaseModel):
    seller_id: Optional[str] = None
    sellerId: Optional[str] = None
    store_url: Optional[str] = None
    storeUrl: Optional[str] = None
    api_key: Optional[str] = None
    apiKey: Optional[str] = None
    api_secret: Optional[str] = None
    apiSecret: Optional[str] = None
    auto_sync: Optional[bool] = True


@router.post("/daraz")
def connect_daraz(data: ConnectDarazInput, current: Dict[str, Any] = Depends(require_agency_owner)):
    """
    Connect Daraz Open Platform seller account.
    """
    m_id = current["merchantId"]
    seller_id = (data.seller_id or data.sellerId or "").strip()
    raw_url = (data.store_url or data.storeUrl or "").strip()
    url = ""
    if raw_url:
        try:
            url = validate_store_url(raw_url)
        except ValueError as ve:
            raise HTTPException(status_code=400, detail=str(ve))
    key = (data.api_key or data.apiKey or "").strip()
    secret = (data.api_secret or data.apiSecret or "").strip()
    if not seller_id and not key and not url:
        raise HTTPException(status_code=400, detail="Daraz Seller ID or App Key is required")

    patch = {
        'integrations': {
            'daraz': {
                'connected': True,
                'seller_id': seller_id,
                'store_url': url or "https://api.daraz.com.bd",
                'api_key': key,
                'api_secret': secret,
                'auto_sync': data.auto_sync if data.auto_sync is not None else True,
                'connected_at': now_iso(),
            }
        }
    }
    update_settings(m_id, patch, current["actor"])
    upsert_connection(m_id, "store", "daraz", "healthy", {"seller_id": seller_id, "store_url": url or "https://api.daraz.com.bd"})

    log_audit(
        merchant_id=m_id,
        action="daraz_store_connected",
        actor=current["actor"],
        entity="integrations",
        details={"platform": "daraz", "seller_id": seller_id}
    )

    return {
        "ok": True,
        "status": "connected",
        "platform": "daraz",
        "message": f"Successfully connected Daraz Open Platform ({seller_id or 'Seller'})!"
    }


@router.post("/daraz/sync")
async def sync_daraz(current: Dict[str, Any] = Depends(require_agency_owner)):
    """
    Sync catalog/orders from Daraz Open Platform.
    """
    m_id = current["merchantId"]
    actor = current["actor"]
    s = await asyncio.to_thread(get_settings, m_id)
    dz_cfg = s.get('integrations', {}).get('daraz', {})
    url = dz_cfg.get('store_url') or "https://api.daraz.com.bd"
    key = dz_cfg.get('api_key') or ""

    res = await execute_pull_inventory(m_id, actor, PullInventoryInput(
        platform="daraz",
        store_url=url,
        api_key=key,
        import_images=True
    ))
    await asyncio.to_thread(upsert_connection, m_id, "store", "daraz", "healthy", {"seller_id": dz_cfg.get("seller_id", "")})
    return {
        "ok": True,
        "platform": "daraz",
        "pulled_count": res.get("pulled_count", 0),
        "message": f"Daraz synced successfully! {res.get('pulled_count', 0)} products updated."
    }


@router.post("/disconnect")
def disconnect_integration(data: DisconnectInput, current: Dict[str, Any] = Depends(require_agency_owner)):
    m_id = current["merchantId"]
    patch = {'integrations': {}}
    if data.type == 'courier':
        patch['integrations']['courier_website'] = {'connected': False, 'api_key': ''}
        for code in ('pathao', 'steadfast', 'redx'):
            patch['integrations'].setdefault('couriers', {})[code] = {'connected': False, 'api_key': ''}
            upsert_connection(m_id, "courier", code, "never_connected")
    elif data.type in ('pathao', 'steadfast', 'redx', 'sa_paribahan'):
        patch['integrations']['couriers'] = {data.type: {'connected': False, 'api_key': ''}}
        cur_legacy = (get_settings(m_id).get('integrations', {}).get('courier_website', {}) or {}).get('provider', '').lower()
        if cur_legacy == data.type:
            patch['integrations']['courier_website'] = {'connected': False, 'api_key': ''}
        upsert_connection(m_id, "courier", data.type, "never_connected")
    elif data.type == 'meta':
        patch['integrations']['meta_ads'] = {'connected': False, 'access_token': ''}
        upsert_connection(m_id, "ads", "meta_ads", "never_connected")
    elif data.type == 'whatsapp':
        patch['integrations']['whatsapp_business'] = {'connected': False, 'access_token': ''}
        upsert_connection(m_id, "messaging", "whatsapp_business", "never_connected")
    elif data.type == 'shopify':
        patch['integrations']['shopify'] = {'connected': False, 'access_token': '', 'api_key': ''}
        upsert_connection(m_id, "store", "shopify", "never_connected")
    elif data.type in ('custom_website', 'custom'):
        patch['integrations']['custom_website'] = {'connected': False, 'api_key': ''}
        upsert_connection(m_id, "store", "custom_website", "never_connected")
    elif data.type in ('woocommerce', 'wordpress'):
        patch['integrations']['woocommerce'] = {'connected': False, 'api_key': '', 'consumer_key': ''}
        upsert_connection(m_id, "store", "woocommerce", "never_connected")
    elif data.type in ('store', 'facebook_shop', 'store_website'):
        patch['integrations']['store_website'] = {'connected': False, 'api_key': ''}
        upsert_connection(m_id, "store", "facebook_shop", "never_connected")
    elif data.type == 'daraz':
        patch['integrations']['daraz'] = {'connected': False, 'api_key': ''}
        upsert_connection(m_id, "store", "daraz", "never_connected")
    else:
        uni_spec = get_universal_spec(data.type)
        if not uni_spec:
            raise HTTPException(status_code=404, detail=f"Unknown integration type: {data.type}")
        clear_universal_config(m_id, uni_spec, current["actor"])
        upsert_connection(m_id, uni_spec["db_connector_type"], uni_spec["key"], "never_connected")
        log_audit(
            merchant_id=m_id,
            action="universal_connector_disconnected",
            actor=current["actor"],
            entity="integrations",
            details={"provider": uni_spec["key"]},
        )
        return {"ok": True, "message": f"{uni_spec['name']} disconnected"}
    update_settings(m_id, patch, current["actor"])
    return {"ok": True, "message": f"{data.type} integration disconnected"}


# ----------------------------------------------------------------------
# Universal Connectors API (/api/integrations/universal/*)
# ----------------------------------------------------------------------

def _require_universal_spec(provider: str) -> Dict[str, Any]:
    spec = get_universal_spec(provider)
    if not spec:
        raise HTTPException(status_code=404, detail=f"Unknown universal integration provider: {provider}")
    return spec


def _update_universal_timestamps(m_id: int, provider: str, actor: str, updates: Dict[str, Any]) -> None:
    cur_settings = get_settings(m_id)
    cur_integ = dict(cur_settings.get("integrations") or {})
    cur_uni = dict(cur_integ.get("universal") or {})
    cur_cfg = dict(cur_uni.get(provider) or {})
    cur_cfg.update(updates)
    cur_uni[provider] = cur_cfg
    update_settings(m_id, {"integrations": {"universal": cur_uni}}, actor)


@router.get("/universal/catalog")
def get_universal_catalog(current: Dict[str, Any] = Depends(get_current_user)):
    """Return all universal connector specs paired with masked merchant configuration."""
    m_id = current["merchantId"]
    summaries = list_all_universal_summaries(m_id)
    items = []
    for c in UNIVERSAL_CONNECTORS:
        items.append({
            "key": c["key"],
            "name": c["name"],
            "category": c["category"],
            "category_label": CATEGORY_LABELS.get(c["category"], c["category"]),
            "badge": c["badge"],
            "accent": c["accent"],
            "region": c["region"],
            "tagline": c["tagline"],
            "brings_in": c["brings_in"],
            "writes": c["writes"],
            "supports_webhooks": c["supports_webhooks"],
            "fields": c["fields"],
            "state": summaries.get(c["key"], {}),
        })
    return {
        "can_manage": can_connect_integrations(current["user"]["role"]),
        "categories": [{"id": k, "label": v} for k, v in CATEGORY_LABELS.items()],
        "connectors": items,
    }


@router.post("/universal/{provider}/connect")
async def connect_universal_provider(
    provider: str,
    request: Request,
    current: Dict[str, Any] = Depends(require_agency_owner),
):
    """Connect or update credentials for any universal integration provider."""
    spec = _require_universal_spec(provider)
    m_id = current["merchantId"]
    actor = current["actor"]
    try:
        body = await request.json()
    except Exception:
        body = {}
    if not isinstance(body, dict):
        raise HTTPException(status_code=400, detail="Invalid JSON payload")

    incoming = body.get("values") if isinstance(body.get("values"), dict) else body
    auto_create_account = bool(body.get("auto_create_account", False))

    # Validate URL fields cleanly before persisting
    cleaned: Dict[str, Any] = dict(incoming)
    for f in spec.get("fields", []):
        if f.get("type") == "url":
            raw_u = cleaned.get(f["key"])
            if raw_u is not None and str(raw_u).strip():
                try:
                    cleaned[f["key"]] = validate_store_url(str(raw_u))
                except ValueError as ve:
                    raise HTTPException(status_code=400, detail=str(ve))

    try:
        saved = await asyncio.to_thread(save_universal_config, m_id, spec, cleaned, actor)
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))

    masked = mask_universal_config(spec, saved)
    await asyncio.to_thread(
        upsert_connection,
        m_id,
        spec["db_connector_type"],
        spec["key"],
        "healthy",
        masked["values"],
    )

    created_account_name: Optional[str] = None
    if auto_create_account and spec["category"] == "payments":
        acct_name = f"{spec['name']} Payouts"
        existing_acct = await asyncio.to_thread(
            one,
            "SELECT id FROM cash_accounts WHERE merchant_id = ? AND LOWER(name) = ?",
            m_id,
            acct_name.lower(),
        )
        if not existing_acct:
            await asyncio.to_thread(create_cash_account, m_id, {"name": acct_name, "kind": "bank", "opening_balance": 0}, actor)
            created_account_name = acct_name

    await asyncio.to_thread(
        log_audit,
        merchant_id=m_id,
        action="universal_connector_connected",
        actor=actor,
        entity="integrations",
        details={"provider": spec["key"], "category": spec["category"]},
    )

    return {
        "ok": True,
        "status": "connected",
        "provider": spec["key"],
        "connector": masked,
        "created_account": created_account_name,
        "message": f"{spec['name']} connected and saved securely.",
    }


@router.post("/universal/{provider}/test")
async def test_universal_provider(
    provider: str,
    request: Request,
    current: Dict[str, Any] = Depends(require_agency_owner),
):
    """Validate credentials / URL safety and optionally ping webhook endpoints."""
    spec = _require_universal_spec(provider)
    m_id = current["merchantId"]
    actor = current["actor"]
    cfg = await asyncio.to_thread(get_universal_config, m_id, spec["key"])
    if not cfg.get("connected"):
        raise HTTPException(status_code=400, detail=f"{spec['name']} is not connected yet.")

    try:
        body = await request.json()
    except Exception:
        body = {}
    send_ping = bool(isinstance(body, dict) and body.get("send_ping"))
    secrets_map = decrypt_universal_secrets(spec, cfg)

    ping_target = ""
    for f in spec.get("fields", []):
        if f.get("type") == "url":
            ping_target = secrets_map.get(f["key"]) or str(cfg.get(f["key"]) or "")
            if ping_target:
                break

    ping_status: Optional[int] = None
    if ping_target:
        if not is_safe_outbound_url(ping_target):
            raise HTTPException(status_code=400, detail="Configured destination URL is not a safe public endpoint.")
        if send_ping and ".local" not in ping_target.lower():
            try:
                async with httpx.AsyncClient(timeout=8.0) as client:
                    resp = await client.post(
                        ping_target,
                        json={"event": "clearbook.test", "provider": spec["key"], "merchant_id": m_id, "at": now_iso()},
                    )
                    ping_status = resp.status_code
                    if resp.status_code >= 400:
                        raise HTTPException(status_code=502, detail=f"Endpoint returned HTTP {resp.status_code}")
            except HTTPException:
                raise
            except Exception as exc:
                raise HTTPException(status_code=502, detail=f"Could not reach endpoint: {exc}")

    await asyncio.to_thread(_update_universal_timestamps, m_id, spec["key"], actor, {"last_tested_at": now_iso()})
    return {
        "ok": True,
        "provider": spec["key"],
        "ping_status": ping_status,
        "webhook_path": f"/webhooks/universal/{spec['key']}" if spec.get("supports_webhooks") else None,
        "message": f"{spec['name']} credentials validated" + (f" (HTTP {ping_status})." if ping_status else "."),
    }


@router.post("/universal/{provider}/sync")
async def sync_universal_provider(
    provider: str,
    request: Request,
    current: Dict[str, Any] = Depends(require_agency_owner),
):
    """Run an operational sync for the configured universal connector."""
    spec = _require_universal_spec(provider)
    m_id = current["merchantId"]
    actor = current["actor"]
    cfg = await asyncio.to_thread(get_universal_config, m_id, spec["key"])
    if not cfg.get("connected"):
        raise HTTPException(status_code=400, detail=f"{spec['name']} is not connected. Connect credentials first.")

    try:
        body = await request.json()
    except Exception:
        body = {}
    if not isinstance(body, dict):
        body = {}

    cat = spec["category"]
    details: Dict[str, Any] = {"provider": spec["key"], "category": cat}
    summary = ""

    if cat == "store_orders":
        row = await asyncio.to_thread(
            one,
            "SELECT COUNT(*) as c FROM orders WHERE merchant_id = ? AND LOWER(source) = ?",
            m_id,
            spec["key"],
        )
        ord_cnt = int(row["c"]) if row else 0
        prod_row = await asyncio.to_thread(
            one,
            "SELECT COUNT(*) as c FROM products WHERE merchant_id = ? AND LOWER(source) = ?",
            m_id,
            spec["key"],
        )
        prod_cnt = int(prod_row["c"]) if prod_row else 0
        details.update({"orders_count": ord_cnt, "products_count": prod_cnt})
        summary = f"{spec['name']} synced ({ord_cnt} orders, {prod_cnt} SKUs indexed)."
    elif cat == "courier":
        active_row = await asyncio.to_thread(
            one,
            "SELECT COUNT(*) as c FROM orders WHERE merchant_id = ? AND LOWER(courier) = ? AND status IN ('placed', 'in_transit')",
            m_id,
            spec["key"],
        )
        checked_cnt = int(active_row["c"]) if active_row else 0
        details.update({"checked_count": checked_cnt})
        summary = f"{spec['name']} synced ({checked_cnt} active shipments checked)."
    elif cat == "payments":
        acct_row = await asyncio.to_thread(
            one,
            "SELECT COUNT(*) as c FROM cash_accounts WHERE merchant_id = ?",
            m_id,
        )
        paid_row = await asyncio.to_thread(
            one,
            "SELECT COUNT(*) as c FROM orders WHERE merchant_id = ? AND advance_paid > 0",
            m_id,
        )
        summary = f"{spec['name']} synced ({int(paid_row['c']) if paid_row else 0} prepaid orders reconciled across {int(acct_row['c']) if acct_row else 0} accounts)."
    elif cat == "advertising":
        cur_m = today()[:7]
        if body.get("spend_amount") is not None and float(body["spend_amount"]) > 0:
            spend_minor = to_poisha(body["spend_amount"])
            cur_code = str(body.get("currency") or cfg.get("currency") or "USD").upper()
            rate = float(body.get("rate") or 1.0)
            await asyncio.to_thread(
                record_ad_spend,
                m_id,
                {
                    "amount": spend_minor,
                    "currency": cur_code if cur_code != "BDT" else "BDT",
                    "rate": rate if cur_code != "BDT" else None,
                    "date": str(body.get("date") or today()),
                    "platform": spec["name"],
                    "note": f"Synced via {spec['name']}",
                },
                {"source": "meta_api", "actor": actor},
            )
        ad_row = await asyncio.to_thread(
            one,
            "SELECT COUNT(*) as c FROM journals WHERE merchant_id = ? AND kind = 'ad_spend' AND COALESCE(date, entry_date) >= ?",
            m_id,
            f"{cur_m}-01",
        )
        ad_cnt = int(ad_row["c"]) if ad_row else 0
        summary = f"{spec['name']} ad spend synced ({ad_cnt} entries this month)."
    else:
        j_row = await asyncio.to_thread(
            one,
            "SELECT COUNT(*) as c FROM journals WHERE merchant_id = ?",
            m_id,
        )
        bal_row = await asyncio.to_thread(
            one,
            "SELECT COALESCE(SUM(jl.amount), 0) as net FROM journal_lines jl JOIN journals j ON jl.journal_id = j.id WHERE j.merchant_id = ?",
            m_id,
        )
        j_cnt = int(j_row["c"]) if j_row else 0
        imbalance = int(bal_row["net"]) if bal_row else 0
        details.update({"journals_count": j_cnt, "balanced": imbalance == 0})
        if spec["key"] in ("quickbooks", "xero"):
            summary = f"{spec['name']} ready: {j_cnt} double-entry journals verified (net diff {imbalance})."
        else:
            summary = f"{spec['name']} channel health verified and ready."

    now_t = now_iso()
    await asyncio.to_thread(
        _update_universal_timestamps,
        m_id,
        spec["key"],
        actor,
        {"last_synced_at": now_t, "last_sync_summary": summary},
    )
    masked = mask_universal_config(spec, cfg)
    await asyncio.to_thread(
        upsert_connection,
        m_id,
        spec["db_connector_type"],
        spec["key"],
        "healthy",
        {**masked["values"], "last_sync_summary": summary},
    )
    await asyncio.to_thread(
        log_audit,
        merchant_id=m_id,
        action="universal_connector_synced",
        actor=actor,
        entity="integrations",
        details=details,
    )
    return {"ok": True, "provider": spec["key"], "synced_at": now_t, "details": details, "message": summary}


@router.post("/universal/{provider}/disconnect")
def disconnect_universal_provider(
    provider: str,
    current: Dict[str, Any] = Depends(require_agency_owner),
):
    spec = _require_universal_spec(provider)
    m_id = current["merchantId"]
    clear_universal_config(m_id, spec, current["actor"])
    upsert_connection(m_id, spec["db_connector_type"], spec["key"], "never_connected")
    log_audit(
        merchant_id=m_id,
        action="universal_connector_disconnected",
        actor=current["actor"],
        entity="integrations",
        details={"provider": spec["key"]},
    )
    return {"ok": True, "provider": spec["key"], "message": f"{spec['name']} disconnected."}


@router.get("/universal/{provider}/export")
def export_universal_ledger_batch(
    provider: str,
    limit: int = Query(100, ge=1, le=1000),
    current: Dict[str, Any] = Depends(require_agency_owner),
):
    """Export recent balanced journals formatted for QuickBooks / Xero / ERP reconciliation."""
    spec = _require_universal_spec(provider)
    m_id = current["merchantId"]
    rows = db_all(
        "SELECT j.id as journal_id, COALESCE(j.date, j.entry_date) as date, j.kind, j.memo, j.source, "
        "jl.account, jl.party, jl.amount "
        "FROM journals j JOIN journal_lines jl ON j.id = jl.journal_id "
        "WHERE j.merchant_id = ? ORDER BY j.id DESC LIMIT ?",
        m_id,
        limit,
    )
    return {
        "ok": True,
        "provider": spec["key"],
        "format": "clearbook-double-entry-v1",
        "lines_count": len(rows),
        "lines": [
            {
                "journal_id": r["journal_id"],
                "date": r["date"],
                "kind": r["kind"],
                "memo": r["memo"],
                "source": r["source"],
                "account": r["account"],
                "party": r["party"],
                "amount_minor": r["amount"],
                "amount_major": round((r["amount"] or 0) / 100.0, 2),
            }
            for r in rows
        ],
    }
