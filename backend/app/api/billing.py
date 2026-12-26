"""
SaaS Subscription Plans & Razorpay Checkout Billing Endpoints.

Allows store owners (and admins) to view Clearbook subscription plans,
create verified server-side Razorpay orders, verify Checkout signatures +
payment capture status, inspect billing invoices, and automatically activate upgrades.
"""
import asyncio
import hashlib
import hmac
import json
import os
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional
import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from app.api.auth import require_agency_owner, _client_ip
from app.db.session import all as db_all, insert, one, tx, update
from app.domain.merchants import get_merchant, get_settings, update_settings
from app.lib.audit import log_audit
from app.lib.dates import now_iso, today
from app.lib.logger import get_logger
from app.lib.security import SlidingWindowLimiter

router = APIRouter(prefix="/api/billing", tags=["Billing"])
logger = get_logger("billing")

RAZORPAY_API_BASE = "https://api.razorpay.com/v1"
_order_limiter = SlidingWindowLimiter(max_requests=20, window_seconds=900)
_verify_limiter = SlidingWindowLimiter(max_requests=30, window_seconds=900)

PLAN_CATALOG: Dict[str, Dict[str, Any]] = {
    "basic": {
        "id": "basic",
        "name": "Basic",
        "tagline": "Access essential double-entry & multi-currency accounting features",
        "popular": False,
        "tiers": [
            {
                "label": "5,000 orders / month",
                "order_limit": 5000,
                "courier_limit": 5,
                "user_limit": 5,
                "monthly_usd": 9.0,
                "yearly_monthly_usd": 5.25,
            }
        ],
        "has_whatsapp": True,
        "has_meta_sync": True,
        "has_mushak": False,
        "has_multi_brand": False,
        "features": [
            "All courier sync integrations",
            "POS retail register",
            "11 universal currencies",
            "Automated COGS tracking",
        ],
    },
    "pro": {
        "id": "pro",
        "name": "Pro",
        "tagline": "Advanced automation and cited AI store insights",
        "popular": True,
        "tiers": [
            {
                "label": "20,000 orders / month",
                "order_limit": 20000,
                "courier_limit": 25,
                "user_limit": 15,
                "monthly_usd": 35.0,
                "yearly_monthly_usd": 21.0,
            }
        ],
        "has_whatsapp": True,
        "has_meta_sync": True,
        "has_mushak": True,
        "has_multi_brand": False,
        "features": [
            "Cited AI financial assistant",
            "WhatsApp expense bot",
            "Priority settlement reconciliation",
        ],
    },
    "max": {
        "id": "max",
        "name": "Max",
        "tagline": "Full access with higher order packs & priority reconciliation",
        "popular": False,
        "tiers": [
            {"label": "40k orders / month", "order_limit": 40000, "courier_limit": 50, "user_limit": 30, "monthly_usd": 70.0, "yearly_monthly_usd": 28.0},
            {"label": "60k orders / month", "order_limit": 60000, "courier_limit": 50, "user_limit": 30, "monthly_usd": 105.0, "yearly_monthly_usd": 42.0},
            {"label": "80k orders / month", "order_limit": 80000, "courier_limit": 50, "user_limit": 30, "monthly_usd": 135.0, "yearly_monthly_usd": 54.0},
            {"label": "100k orders / month", "order_limit": 100000, "courier_limit": 99, "user_limit": 50, "monthly_usd": 165.0, "yearly_monthly_usd": 66.0},
        ],
        "has_whatsapp": True,
        "has_meta_sync": True,
        "has_mushak": True,
        "has_multi_brand": True,
        "features": [
            "Unlimited SKU & stock tracking",
            "Unlimited webhook syncs",
            "Priority reconciliation & alerts",
        ],
    },
    "business": {
        "id": "business",
        "name": "Business",
        "tagline": "Secure and collaborative workspace for growing teams",
        "popular": False,
        "tiers": [
            {"label": "20k orders / month", "order_limit": 20000, "courier_limit": 99, "user_limit": 50, "monthly_usd": 50.0, "yearly_monthly_usd": 24.0},
            {"label": "40k orders / month", "order_limit": 40000, "courier_limit": 99, "user_limit": 50, "monthly_usd": 100.0, "yearly_monthly_usd": 48.0},
            {"label": "80k orders / month", "order_limit": 80000, "courier_limit": 99, "user_limit": 50, "monthly_usd": 200.0, "yearly_monthly_usd": 96.0},
            {"label": "160k orders / month", "order_limit": 160000, "courier_limit": 99, "user_limit": 50, "monthly_usd": 400.0, "yearly_monthly_usd": 192.0},
            {"label": "240k orders / month", "order_limit": 240000, "courier_limit": 99, "user_limit": 50, "monthly_usd": 576.0, "yearly_monthly_usd": 276.48},
            {"label": "400k orders / month", "order_limit": 400000, "courier_limit": 99, "user_limit": 50, "monthly_usd": 920.0, "yearly_monthly_usd": 441.60},
            {"label": "500k orders / month", "order_limit": 500000, "courier_limit": 99, "user_limit": 50, "monthly_usd": 1100.0, "yearly_monthly_usd": 528.0},
            {"label": "750k orders / month", "order_limit": 750000, "courier_limit": 99, "user_limit": 50, "monthly_usd": 1575.0, "yearly_monthly_usd": 756.0},
            {"label": "1M orders / month", "order_limit": 1000000, "courier_limit": 99, "user_limit": 50, "monthly_usd": 2000.0, "yearly_monthly_usd": 960.0},
            {"label": "1.5M orders / month", "order_limit": 1500000, "courier_limit": 99, "user_limit": 50, "monthly_usd": 2850.0, "yearly_monthly_usd": 1368.0},
        ],
        "has_whatsapp": True,
        "has_meta_sync": True,
        "has_mushak": True,
        "has_multi_brand": True,
        "features": [
            "Up to 50 seats included",
            "Custom user roles & permissions",
            "Fine-grained ledger access controls",
        ],
    },
}

PLAN_ALIASES = {
    "plus": "pro",
    "starter": "basic",
    "growth": "pro",
    "scale": "business",
}


class RazorpayOrderRequest(BaseModel):
    plan_id: str
    billing_interval: str = "monthly"
    tier_index: int = 0
    currency: str = "INR"


class RazorpayVerifyRequest(BaseModel):
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str
    invoice_id: Optional[int] = None


def get_razorpay_credentials() -> tuple[str, str]:
    key_id = (os.getenv("RAZORPAY_KEY_ID") or "").strip()
    key_secret = (os.getenv("RAZORPAY_KEY_SECRET") or "").strip()
    return key_id, key_secret


def is_razorpay_configured() -> bool:
    key_id, key_secret = get_razorpay_credentials()
    return bool(key_id and key_secret)


def _usd_inr_rate() -> float:
    try:
        val = float(os.getenv("RAZORPAY_USD_INR_RATE", "85.0"))
        return val if val > 0 else 85.0
    except Exception:
        return 85.0


def _resolve_plan_quote(plan_id: str, billing_interval: str, tier_index: int, currency: str) -> Dict[str, Any]:
    raw_id = (plan_id or "").strip().lower()
    canonical_id = PLAN_ALIASES.get(raw_id, raw_id)
    if canonical_id in ("free", "trial"):
        raise HTTPException(status_code=400, detail="The Free plan does not require payment.")
    spec = PLAN_CATALOG.get(canonical_id)
    if not spec:
        raise HTTPException(status_code=400, detail=f"Unknown subscription plan: {plan_id}")

    interval = "yearly" if (billing_interval or "").strip().lower() == "yearly" else "monthly"
    tiers: List[Dict[str, Any]] = spec["tiers"]
    idx = max(0, min(len(tiers) - 1, int(tier_index or 0)))
    tier = tiers[idx]

    cur = (currency or "INR").strip().upper()
    if cur not in ("INR", "USD"):
        raise HTTPException(status_code=400, detail="Razorpay checkout supports INR or USD.")

    monthly_eq_usd = float(tier["yearly_monthly_usd"] if interval == "yearly" else tier["monthly_usd"])
    total_usd = monthly_eq_usd * (12.0 if interval == "yearly" else 1.0)
    rate = _usd_inr_rate() if cur == "INR" else 1.0
    amount_minor = max(100, int(round(total_usd * rate * 100)))

    return {
        "plan_id": canonical_id,
        "plan_name": spec["name"],
        "spec": spec,
        "tier": tier,
        "tier_index": idx,
        "billing_interval": interval,
        "currency": cur,
        "amount_minor": amount_minor,
        "monthly_eq_usd": monthly_eq_usd,
        "total_usd": total_usd,
        "order_limit": int(tier["order_limit"]),
        "courier_limit": int(tier["courier_limit"]),
        "user_limit": int(tier["user_limit"]),
    }


def _ensure_saas_plan_sync(quote: Dict[str, Any]) -> None:
    plan_id = quote["plan_id"]
    existing = one("SELECT id FROM saas_plans WHERE id = ?", plan_id)
    if existing:
        return
    spec = quote["spec"]
    first_tier = spec["tiers"][0]
    try:
        insert("saas_plans", {
            "id": plan_id,
            "name": spec["name"],
            "price_poisha": int(round(float(first_tier["monthly_usd"]) * 100)),
            "billing_interval": "monthly",
            "order_limit": int(first_tier["order_limit"]),
            "courier_limit": int(first_tier["courier_limit"]),
            "user_limit": int(first_tier["user_limit"]),
            "has_whatsapp": bool(spec.get("has_whatsapp", True)),
            "has_meta_sync": bool(spec.get("has_meta_sync", False)),
            "has_mushak": bool(spec.get("has_mushak", False)),
            "has_multi_brand": bool(spec.get("has_multi_brand", False)),
            "features": json.dumps(spec.get("features", [])),
            "status": "active",
            "created_at": now_iso(),
        })
    except Exception:
        # Safe against concurrent insert races
        pass


def verify_razorpay_checkout_signature(order_id: str, payment_id: str, signature: str, key_secret: str) -> bool:
    if not order_id or not payment_id or not signature or not key_secret:
        return False
    body = f"{order_id.strip()}|{payment_id.strip()}".encode("utf-8")
    expected = hmac.new(key_secret.encode("utf-8"), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature.strip())


def _extract_order_id_from_details(details: Optional[str]) -> str:
    txt = str(details or "")
    for token in txt.replace("(", " ").replace(")", " ").split():
        if token.startswith("order_"):
            return token.strip()
    return ""


def activate_razorpay_invoice_sync(
    merchant_id: int,
    invoice: Dict[str, Any],
    razorpay_order_id: str,
    razorpay_payment_id: str,
    *,
    method_label: str = "Razorpay",
    actor: str = "razorpay",
    billing_interval: Optional[str] = None,
    order_limit: Optional[int] = None,
) -> Dict[str, Any]:
    """Idempotently mark invoice paid and upgrade the merchant plan + settings."""
    already_paid = invoice.get("status") == "paid"
    plan_id = str(invoice.get("plan_id") or "pro").lower()
    spec = PLAN_CATALOG.get(plan_id)

    raw_period = str(invoice.get("billing_period") or "")
    inferred_interval = "yearly" if "yearly" in raw_period.lower() else "monthly"
    interval = "yearly" if (billing_interval or inferred_interval) == "yearly" else "monthly"

    cur_code = "USD" if ":USD" in raw_period or "(USD" in raw_period else "INR"
    if not order_limit and spec:
        order_limit = int(spec["tiers"][0]["order_limit"])
    elif not order_limit:
        p_row = one("SELECT order_limit FROM saas_plans WHERE id = ?", plan_id)
        order_limit = int(p_row["order_limit"]) if p_row and p_row.get("order_limit") else 20000

    next_days = 365 if interval == "yearly" else 30
    next_dt = datetime.now(timezone.utc) + timedelta(days=next_days)
    next_charge_label = f"{next_dt.day} {next_dt.strftime('%b %Y')}"
    plan_name = spec["name"] if spec else plan_id.capitalize()

    monthly_major_val = round((int(invoice.get("amount") or 0) / 100.0) / (12.0 if interval == "yearly" else 1.0), 2)
    details_str = f"{method_label} · {razorpay_payment_id} ({razorpay_order_id})"

    with tx():
        if not already_paid:
            update("billing_invoices", int(invoice["id"]), {
                "status": "paid",
                "payment_method": "card",
                "payment_details": details_str,
                "paid_at": now_iso(),
                "last_attempt_at": now_iso(),
            })

        merchant_row = get_merchant(merchant_id)
        settings = get_settings(merchant_id)
        sub_cfg = dict(settings.get("subscription") or {})
        update("merchants", merchant_id, {
            "plan": plan_id,
            "plan_price": int(invoice.get("amount") or 0),
            "order_limit": int(order_limit),
            "status": "active",
            "paused_reason": "",
        })
        sub_cfg.update({
            "plan": plan_id,
            "plan_label": f"{plan_name} ({interval.capitalize()})",
            "billing_interval": interval,
            "currency": cur_code,
            "price_taka_month": monthly_major_val,
            "orders_limit": int(order_limit),
            "payment_method": method_label,
            "razorpay_order_id": razorpay_order_id,
            "razorpay_payment_id": razorpay_payment_id,
            "next_charge_date": next_charge_label,
            "status": "active",
            "updated_at": now_iso(),
        })
        update_settings(merchant_id, {"subscription": sub_cfg}, actor)

    if not already_paid:
        try:
            log_audit(
                merchant_id=merchant_id,
                action="subscription_upgraded_razorpay",
                actor=actor,
                entity="billing_invoices",
                entity_id=str(invoice["id"]),
                details={
                    "plan_id": plan_id,
                    "billing_interval": interval,
                    "amount_minor": int(invoice.get("amount") or 0),
                    "currency": cur_code,
                    "razorpay_order_id": razorpay_order_id,
                    "razorpay_payment_id": razorpay_payment_id,
                    "merchant_name": merchant_row.get("name"),
                },
            )
        except Exception as exc:
            logger.warning("Failed to audit Razorpay upgrade: %s", exc)

    return {
        "invoice_id": int(invoice["id"]),
        "plan_id": plan_id,
        "plan_name": plan_name,
        "billing_interval": interval,
        "order_limit": int(order_limit),
        "already_paid": already_paid,
    }


def _format_invoice_row(inv: Dict[str, Any]) -> Dict[str, Any]:
    raw_period = str(inv.get("billing_period") or "")
    cur = "USD" if ":USD" in raw_period or "(USD" in raw_period else ("INR" if ":INR" in raw_period or "(INR" in raw_period else "BDT")
    return {
        "id": int(inv["id"]),
        "plan_id": inv.get("plan_id"),
        "amount_minor": int(inv.get("amount") or 0),
        "currency": cur,
        "billing_period": raw_period,
        "status": inv.get("status"),
        "payment_method": inv.get("payment_method"),
        "payment_details": inv.get("payment_details") or "",
        "paid_at": inv.get("paid_at"),
        "created_at": inv.get("created_at"),
    }


@router.get("/plans")
def get_billing_plans(current: Dict[str, Any] = Depends(require_agency_owner)):
    m_id = current["merchantId"]
    merchant = get_merchant(m_id)
    settings = get_settings(m_id)
    sub_cfg = settings.get("subscription") or {}
    key_id, _ = get_razorpay_credentials()
    rate = _usd_inr_rate()
    default_cur = "USD" if str(settings.get("currency") or "").upper() == "USD" else "INR"

    invoices_raw = db_all(
        "SELECT * FROM billing_invoices WHERE merchant_id = ? ORDER BY id DESC LIMIT 25",
        m_id,
    )
    return {
        "razorpay_configured": is_razorpay_configured(),
        "razorpay_key_id": key_id if is_razorpay_configured() else None,
        "usd_to_inr_rate": rate,
        "default_checkout_currency": default_cur,
        "current_plan": {
            "id": sub_cfg.get("plan") or merchant.get("plan") or "starter",
            "label": sub_cfg.get("plan_label") or str(merchant.get("plan") or "starter").capitalize(),
            "order_limit": int(sub_cfg.get("orders_limit") or merchant.get("order_limit") or 5000),
            "billing_interval": sub_cfg.get("billing_interval") or "monthly",
        },
        "plans": list(PLAN_CATALOG.values()),
        "invoices": [_format_invoice_row(r) for r in invoices_raw],
    }


@router.get("/invoices")
def list_billing_invoices(current: Dict[str, Any] = Depends(require_agency_owner)):
    m_id = current["merchantId"]
    rows = db_all(
        "SELECT * FROM billing_invoices WHERE merchant_id = ? ORDER BY id DESC LIMIT 50",
        m_id,
    )
    return {"invoices": [_format_invoice_row(r) for r in rows]}


@router.post("/razorpay/create-order")
async def create_razorpay_order(
    payload: RazorpayOrderRequest,
    request: Request,
    current: Dict[str, Any] = Depends(require_agency_owner),
):
    _order_limiter.check(f"{current['merchantId']}:{_client_ip(request)}", detail="too many payment order requests")
    key_id, key_secret = get_razorpay_credentials()
    if not key_id or not key_secret:
        raise HTTPException(
            status_code=503,
            detail="Razorpay is not configured on the server yet. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Vercel environment variables.",
        )

    m_id = current["merchantId"]
    actor = current["actor"]
    user = current["user"]
    quote = _resolve_plan_quote(
        payload.plan_id,
        payload.billing_interval,
        payload.tier_index,
        payload.currency,
    )

    def _create_pending_invoice_sync() -> int:
        _ensure_saas_plan_sync(quote)
        period_tag = f"{today()[:7]} ({quote['billing_interval']}:{quote['currency']})"
        return insert("billing_invoices", {
            "merchant_id": m_id,
            "plan_id": quote["plan_id"],
            "amount": quote["amount_minor"],
            "billing_period": period_tag,
            "status": "pending",
            "payment_method": "card",
            "payment_details": f"Razorpay order initializing ({quote['plan_name']})",
            "attempt_count": 1,
            "max_attempts": 3,
            "last_attempt_at": now_iso(),
            "created_at": now_iso(),
        })

    invoice_id = await asyncio.to_thread(_create_pending_invoice_sync)
    order_req = {
        "amount": quote["amount_minor"],
        "currency": quote["currency"],
        "receipt": f"cb_inv_{invoice_id}",
        "notes": {
            "merchant_id": str(m_id),
            "invoice_id": str(invoice_id),
            "plan_id": quote["plan_id"],
            "billing_interval": quote["billing_interval"],
            "order_limit": str(quote["order_limit"]),
        },
    }

    try:
        async with httpx.AsyncClient(timeout=12.0, verify=True, follow_redirects=False) as client:
            rzp_res = await client.post(
                f"{RAZORPAY_API_BASE}/orders",
                auth=(key_id, key_secret),
                json=order_req,
                headers={"Accept": "application/json"},
            )
    except Exception as exc:
        await asyncio.to_thread(
            update,
            "billing_invoices",
            invoice_id,
            {"status": "failed", "payment_details": f"Razorpay API unreachable: {str(exc)[:120]}"},
        )
        raise HTTPException(status_code=502, detail="Unable to reach Razorpay Orders API. Please try again.")

    if not rzp_res.is_success:
        err_msg = "Razorpay rejected order creation."
        try:
            err_json = rzp_res.json()
            err_msg = (err_json.get("error") or {}).get("description") or err_msg
        except Exception:
            pass
        await asyncio.to_thread(
            update,
            "billing_invoices",
            invoice_id,
            {"status": "failed", "payment_details": f"Razorpay error: {str(err_msg)[:140]}"},
        )
        raise HTTPException(status_code=502, detail=err_msg)

    rzp_order = rzp_res.json()
    rzp_order_id = str(rzp_order.get("id") or "").strip()
    if not rzp_order_id:
        raise HTTPException(status_code=502, detail="Razorpay did not return an order ID.")

    await asyncio.to_thread(
        update,
        "billing_invoices",
        invoice_id,
        {"payment_details": f"Razorpay pending · {rzp_order_id}"},
    )
    merchant = await asyncio.to_thread(get_merchant, m_id)

    return {
        "ok": True,
        "key_id": key_id,
        "order_id": rzp_order_id,
        "invoice_id": invoice_id,
        "amount_minor": quote["amount_minor"],
        "currency": quote["currency"],
        "plan_id": quote["plan_id"],
        "plan_name": quote["plan_name"],
        "billing_interval": quote["billing_interval"],
        "order_limit": quote["order_limit"],
        "description": f"Clearbook {quote['plan_name']} ({quote['billing_interval'].capitalize()} · {quote['tier']['label']})",
        "merchant_name": merchant.get("name") or "Clearbook",
        "prefill": {
            "name": user.get("name") or "",
            "email": user.get("email") or "",
            "contact": user.get("whatsapp") or "",
        },
        "actor": actor,
    }


@router.post("/razorpay/verify")
async def verify_razorpay_payment(
    payload: RazorpayVerifyRequest,
    request: Request,
    current: Dict[str, Any] = Depends(require_agency_owner),
):
    _verify_limiter.check(f"{current['merchantId']}:{_client_ip(request)}", detail="too many verification attempts")
    key_id, key_secret = get_razorpay_credentials()
    if not key_id or not key_secret:
        raise HTTPException(status_code=503, detail="Razorpay is not configured on the server.")

    if not verify_razorpay_checkout_signature(
        payload.razorpay_order_id,
        payload.razorpay_payment_id,
        payload.razorpay_signature,
        key_secret,
    ):
        raise HTTPException(status_code=400, detail="Invalid Razorpay payment signature.")

    m_id = current["merchantId"]
    actor = current["actor"]

    def _find_invoice() -> Optional[Dict[str, Any]]:
        if payload.invoice_id:
            inv = one("SELECT * FROM billing_invoices WHERE id = ? AND merchant_id = ?", payload.invoice_id, m_id)
            if inv:
                return inv
        rows = db_all("SELECT * FROM billing_invoices WHERE merchant_id = ? ORDER BY id DESC LIMIT 20", m_id)
        for r in rows:
            if payload.razorpay_order_id in str(r.get("payment_details") or ""):
                return r
        return None

    invoice = await asyncio.to_thread(_find_invoice)
    if not invoice:
        raise HTTPException(status_code=404, detail="Matching pending billing invoice not found for this store.")

    try:
        async with httpx.AsyncClient(timeout=12.0, verify=True, follow_redirects=False) as client:
            pay_res = await client.get(
                f"{RAZORPAY_API_BASE}/payments/{payload.razorpay_payment_id.strip()}",
                auth=(key_id, key_secret),
                headers={"Accept": "application/json"},
            )
            if not pay_res.is_success:
                raise HTTPException(status_code=502, detail="Could not verify payment status with Razorpay.")
            pay_data = pay_res.json()

            if str(pay_data.get("order_id") or "") != payload.razorpay_order_id.strip():
                raise HTTPException(status_code=400, detail="Razorpay payment order ID mismatch.")

            paid_amount = int(pay_data.get("amount") or 0)
            if paid_amount != int(invoice.get("amount") or 0):
                raise HTTPException(status_code=400, detail="Razorpay payment amount mismatch.")

            pay_status = str(pay_data.get("status") or "").lower()
            pay_cur = str(pay_data.get("currency") or "INR").upper()
            if pay_status == "authorized":
                cap_res = await client.post(
                    f"{RAZORPAY_API_BASE}/payments/{payload.razorpay_payment_id.strip()}/capture",
                    auth=(key_id, key_secret),
                    json={"amount": paid_amount, "currency": pay_cur},
                    headers={"Accept": "application/json"},
                )
                if not cap_res.is_success:
                    raise HTTPException(status_code=400, detail="Razorpay payment capture failed.")
                pay_data = cap_res.json()
                pay_status = str(pay_data.get("status") or "").lower()

            if pay_status != "captured":
                raise HTTPException(status_code=400, detail=f"Payment is not captured (status: {pay_status or 'unknown'}).")
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("Razorpay verification API error: %s", exc)
        raise HTTPException(status_code=502, detail="Unable to confirm payment with Razorpay API.")

    notes = pay_data.get("notes") if isinstance(pay_data.get("notes"), dict) else {}
    method = str(pay_data.get("method") or "card").upper()
    method_label = f"Razorpay · {method}"

    activated = await asyncio.to_thread(
        activate_razorpay_invoice_sync,
        m_id,
        invoice,
        payload.razorpay_order_id.strip(),
        payload.razorpay_payment_id.strip(),
        method_label=method_label,
        actor=actor,
        billing_interval=notes.get("billing_interval"),
        order_limit=int(notes["order_limit"]) if str(notes.get("order_limit") or "").isdigit() else None,
    )

    return {
        "ok": True,
        "message": f"Upgraded to Clearbook {activated['plan_name']} cleanly!",
        **activated,
    }
