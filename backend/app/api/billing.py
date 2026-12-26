"""
SaaS Subscription Plans & Razorpay Checkout Billing Endpoints.

Allows store owners (and admins) to view Clearbook subscription plans,
create verified server-side Razorpay orders, verify Checkout signatures +
payment capture status, inspect billing invoices, and automatically activate upgrades.
"""
import asyncio
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import time as _time
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional
from urllib.parse import urlencode
import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel

from app.api.auth import require_agency_owner, _client_ip
from app.db.session import all as db_all, insert, one, run as db_run, tx, update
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


class SelfHostedSessionRequest(BaseModel):
    plan_id: str
    billing_interval: str = "monthly"
    tier_index: int = 0
    currency: str = "INR"


class SelfHostedProofRequest(BaseModel):
    invoice_id: int
    token: str
    rail: str = "upi"
    utr: str
    payer_name: Optional[str] = None
    payer_note: Optional[str] = None


_EPHEMERAL_SESSION_SECRET = secrets.token_urlsafe(32)
_DEFAULT_CLEARPAY_INSTRUCTIONS = (
    "Scan the UPI QR code with GPay, PhonePe, Paytm, or BHIM (or pay via bank/wallet), "
    "then submit your 12-digit UTR / transaction reference number below."
)


def _self_hosted_session_secret() -> str:
    secret = (os.getenv("CLEARBOOK_PAY_SESSION_SECRET") or os.getenv("TOKEN_ENCRYPTION_KEY") or "").strip()
    return secret or _EPHEMERAL_SESSION_SECRET


def get_self_hosted_gateway_config(*, include_secret_flag: bool = False) -> Dict[str, Any]:
    """Read Clearbook Pay self-hosted gateway settings from system_config + env fallbacks."""
    stored: Dict[str, Any] = {}
    row = one("SELECT value FROM system_config WHERE config_key = 'clearpay_gateway'")
    if row and row.get("value") is not None:
        raw_val = row["value"]
        if isinstance(raw_val, dict):
            stored = raw_val
        elif isinstance(raw_val, str):
            try:
                parsed = json.loads(raw_val)
                if isinstance(parsed, dict):
                    stored = parsed
            except Exception:
                stored = {}

    upi_id = str(stored.get("upi_id") if "upi_id" in stored else (os.getenv("CLEARBOOK_PAY_UPI_ID") or "")).strip()
    payee_name = str(
        stored.get("payee_name") if "payee_name" in stored else (os.getenv("CLEARBOOK_PAY_PAYEE_NAME") or "Clearbook Technologies")
    ).strip() or "Clearbook Technologies"
    bank_name = str(stored.get("bank_name") if "bank_name" in stored else (os.getenv("CLEARBOOK_PAY_BANK_NAME") or "")).strip()
    bank_account = str(stored.get("bank_account") if "bank_account" in stored else (os.getenv("CLEARBOOK_PAY_BANK_ACCOUNT") or "")).strip()
    bank_ifsc = str(stored.get("bank_ifsc") if "bank_ifsc" in stored else (os.getenv("CLEARBOOK_PAY_BANK_IFSC") or "")).strip()
    wallet_label = str(stored.get("wallet_label") if "wallet_label" in stored else (os.getenv("CLEARBOOK_PAY_WALLET_LABEL") or "")).strip()
    wallet_number = str(stored.get("wallet_number") if "wallet_number" in stored else (os.getenv("CLEARBOOK_PAY_WALLET_NUMBER") or "")).strip()
    instructions = str(
        stored.get("instructions") if "instructions" in stored else (os.getenv("CLEARBOOK_PAY_INSTRUCTIONS") or _DEFAULT_CLEARPAY_INSTRUCTIONS)
    ).strip() or _DEFAULT_CLEARPAY_INSTRUCTIONS
    raw_enabled = stored.get("enabled", True) if "enabled" in stored else True
    supports_upi = bool(upi_id)
    supports_bank = bool(bank_name and bank_account)
    supports_wallet = bool(wallet_number)
    configured = supports_upi or supports_bank or supports_wallet

    out: Dict[str, Any] = {
        "gateway_name": "Clearbook Pay",
        "enabled": bool(raw_enabled) and configured,
        "admin_enabled": bool(raw_enabled),
        "configured": configured,
        "upi_id": upi_id,
        "payee_name": payee_name,
        "bank_name": bank_name,
        "bank_account": bank_account,
        "bank_ifsc": bank_ifsc,
        "wallet_label": wallet_label,
        "wallet_number": wallet_number,
        "instructions": instructions,
        "supports_upi": supports_upi,
        "supports_bank": supports_bank,
        "supports_wallet": supports_wallet,
    }
    if include_secret_flag:
        out["webhook_secret_configured"] = bool(
            (os.getenv("CLEARBOOK_PAY_WEBHOOK_SECRET") or stored.get("webhook_secret") or "").strip()
        )
    return out


def get_self_hosted_webhook_secret() -> str:
    env_secret = (os.getenv("CLEARBOOK_PAY_WEBHOOK_SECRET") or "").strip()
    if env_secret:
        return env_secret
    row = one("SELECT value FROM system_config WHERE config_key = 'clearpay_gateway'")
    if row and row.get("value") is not None:
        raw = row["value"]
        if isinstance(raw, str):
            try:
                raw = json.loads(raw)
            except Exception:
                raw = {}
        if isinstance(raw, dict):
            return str(raw.get("webhook_secret") or "").strip()
    return ""


def save_self_hosted_gateway_config(patch: Dict[str, Any], actor: str) -> Dict[str, Any]:
    """Persist Clearbook Pay merchant receiver details cleanly into system_config."""
    row = one("SELECT value FROM system_config WHERE config_key = 'clearpay_gateway'")
    existing: Dict[str, Any] = {}
    if row and row.get("value") is not None:
        raw = row["value"]
        if isinstance(raw, str):
            try:
                raw = json.loads(raw)
            except Exception:
                raw = {}
        if isinstance(raw, dict):
            existing = dict(raw)

    allowed_text_keys = (
        "upi_id",
        "payee_name",
        "bank_name",
        "bank_account",
        "bank_ifsc",
        "wallet_label",
        "wallet_number",
        "instructions",
    )
    for k in allowed_text_keys:
        if k in patch and patch[k] is not None:
            existing[k] = str(patch[k]).strip()[:280]
    if "enabled" in patch and patch["enabled"] is not None:
        existing["enabled"] = bool(patch["enabled"])
    if patch.get("webhook_secret") is not None:
        ws = str(patch["webhook_secret"]).strip()
        if ws:
            existing["webhook_secret"] = ws

    serialized = json.dumps(existing)
    if row:
        db_run(
            "UPDATE system_config SET value = ?, updated_at = ?, updated_by = ? WHERE config_key = 'clearpay_gateway'",
            serialized,
            now_iso(),
            actor,
        )
    else:
        insert("system_config", {
            "config_key": "clearpay_gateway",
            "value": serialized,
            "description": "Clearbook Pay self-hosted payment gateway settings",
            "updated_at": now_iso(),
            "updated_by": actor,
        })
    return get_self_hosted_gateway_config(include_secret_flag=True)


def _sign_checkout_token(invoice_id: int, merchant_id: int, ref_code: str, ttl_seconds: int = 86400) -> str:
    payload = {
        "iid": int(invoice_id),
        "mid": int(merchant_id),
        "ref": str(ref_code),
        "exp": int(_time.time()) + int(ttl_seconds),
    }
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = hmac.new(_self_hosted_session_secret().encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"


def _verify_checkout_token(token: str, expected_invoice_id: Optional[int] = None) -> Dict[str, Any]:
    parts = (token or "").strip().split(".")
    if len(parts) != 2:
        raise HTTPException(status_code=403, detail="Invalid Clearbook Pay checkout link.")
    b64, sig = parts
    expected_sig = hmac.new(_self_hosted_session_secret().encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected_sig, sig):
        raise HTTPException(status_code=403, detail="Invalid or tampered Clearbook Pay session signature.")
    try:
        padded = b64 + "=" * (-len(b64) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=403, detail="Malformed Clearbook Pay checkout session token.")
    if int(payload.get("exp") or 0) < int(_time.time()):
        raise HTTPException(status_code=403, detail="Clearbook Pay checkout session has expired. Create a new checkout session.")
    if expected_invoice_id is not None and int(payload.get("iid") or -1) != int(expected_invoice_id):
        raise HTTPException(status_code=403, detail="Checkout token does not match requested invoice.")
    return payload


def _build_upi_uri(upi_id: str, payee_name: str, ref_code: str, plan_name: str, amount_inr_minor: int) -> Optional[str]:
    clean_upi = (upi_id or "").strip()
    if not clean_upi:
        return None
    amount_major = f"{max(100, int(amount_inr_minor)) / 100.0:.2f}"
    query = urlencode({
        "pa": clean_upi,
        "pn": (payee_name or "Clearbook")[:40],
        "tr": ref_code[:35],
        "tn": f"Clearbook {plan_name}"[:50],
        "am": amount_major,
        "cu": "INR",
    })
    return f"upi://pay?{query}"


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


def activate_paid_subscription_invoice_sync(
    merchant_id: int,
    invoice: Dict[str, Any],
    external_ref: str,
    transaction_ref: str,
    *,
    payment_method_col: Optional[str] = None,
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

    cur_code = "USD" if ":USD" in raw_period or "(USD" in raw_period else ("INR" if ":INR" in raw_period or "(INR" in raw_period else "INR")
    raw_details = str(invoice.get("payment_details") or "")
    if not order_limit:
        tier_match = re.search(r"(\d+)\s+orders", raw_details, re.IGNORECASE)
        if tier_match:
            order_limit = int(tier_match.group(1))
        elif spec:
            order_limit = int(spec["tiers"][0]["order_limit"])
        else:
            p_row = one("SELECT order_limit FROM saas_plans WHERE id = ?", plan_id)
            order_limit = int(p_row["order_limit"]) if p_row and p_row.get("order_limit") else 20000

    next_days = 365 if interval == "yearly" else 30
    next_dt = datetime.now(timezone.utc) + timedelta(days=next_days)
    next_charge_label = f"{next_dt.day} {next_dt.strftime('%b %Y')}"
    plan_name = spec["name"] if spec else plan_id.capitalize()

    monthly_major_val = round((int(invoice.get("amount") or 0) / 100.0) / (12.0 if interval == "yearly" else 1.0), 2)
    details_str = f"{method_label} · {transaction_ref} ({external_ref})"
    final_pm_col = payment_method_col or str(invoice.get("payment_method") or "bank")
    if final_pm_col not in ("bkash", "card", "nagad", "bank"):
        final_pm_col = "bank"

    with tx():
        if not already_paid:
            update("billing_invoices", int(invoice["id"]), {
                "status": "paid",
                "payment_method": final_pm_col,
                "payment_details": details_str,
                "paid_at": now_iso(),
                "last_attempt_at": now_iso(),
            })

        merchant_row = get_merchant(merchant_id)
        if not merchant_row:
            raise HTTPException(status_code=404, detail="Merchant not found")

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
            "payment_reference": transaction_ref,
            "external_reference": external_ref,
            "next_charge_date": next_charge_label,
            "status": "active",
            "updated_at": now_iso(),
        })
        if actor.startswith("razorpay"):
            sub_cfg["razorpay_order_id"] = external_ref
            sub_cfg["razorpay_payment_id"] = transaction_ref
        update_settings(merchant_id, {"subscription": sub_cfg}, actor)

    if not already_paid:
        try:
            audit_action = (
                "subscription_upgraded_razorpay"
                if actor.startswith("razorpay")
                else "subscription_upgraded_clearpay"
            )
            log_audit(
                merchant_id=merchant_id,
                action=audit_action,
                actor=actor,
                entity="billing_invoices",
                entity_id=str(invoice["id"]),
                details={
                    "plan_id": plan_id,
                    "billing_interval": interval,
                    "amount_minor": int(invoice.get("amount") or 0),
                    "currency": cur_code,
                    "external_ref": external_ref,
                    "transaction_ref": transaction_ref,
                    "merchant_name": merchant_row.get("name"),
                },
            )
        except Exception as exc:
            logger.warning("Failed to audit subscription upgrade: %s", exc)

    return {
        "invoice_id": int(invoice["id"]),
        "plan_id": plan_id,
        "plan_name": plan_name,
        "billing_interval": interval,
        "order_limit": int(order_limit),
        "already_paid": already_paid,
    }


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
    """Backward-compatible alias for Razorpay checkout and webhook verification."""
    return activate_paid_subscription_invoice_sync(
        merchant_id,
        invoice,
        razorpay_order_id,
        razorpay_payment_id,
        payment_method_col="card",
        method_label=method_label,
        actor=actor,
        billing_interval=billing_interval,
        order_limit=order_limit,
    )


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
        "self_hosted_gateway": get_self_hosted_gateway_config(include_secret_flag=False),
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


def parse_clearpay_invoice_metadata(invoice: Dict[str, Any]) -> Dict[str, Any]:
    """Extract ref_code, tier order_limit, submitted UTR, rail, and payer info from a Clearbook Pay invoice."""
    invoice_id = int(invoice["id"])
    raw_period = str(invoice.get("billing_period") or "")
    cur = "USD" if ":USD" in raw_period or "(USD" in raw_period else "INR"
    interval = "yearly" if "yearly" in raw_period.lower() else "monthly"
    details = str(invoice.get("payment_details") or "")

    ref_match = re.search(r"[\[\(](CBPAY-\d+)[\]\)]", details)
    ref_code = ref_match.group(1) if ref_match else f"CBPAY-{invoice_id}"

    limit_match = re.search(r"(\d+)\s+orders", details, re.IGNORECASE)
    order_limit = int(limit_match.group(1)) if limit_match else None

    utr_match = (
        re.search(r"UTR:([A-Z0-9._:/-]{4,64})", details)
        or re.search(r"·\s*([A-Z0-9._:/-]{4,64})\s*\(CBPAY-\d+\)", details)
    )
    submitted_utr = utr_match.group(1) if utr_match else None

    payer_match = re.search(r"Payer:([^·]+)", details)
    payer_name = payer_match.group(1).strip() if payer_match else None

    rail_label = "Direct"
    if "· UPI ·" in details or "Clearbook Pay (UPI)" in details:
        rail_label = "UPI"
    elif "Bank Transfer" in details or "Clearbook Pay (Bank" in details:
        rail_label = "Bank Transfer"
    elif invoice.get("payment_method") == "bkash":
        rail_label = "bKash"
    elif invoice.get("payment_method") == "nagad":
        rail_label = "Nagad"
    elif "· Wallet ·" in details or "Wallet" in details:
        rail_label = "Wallet"

    return {
        "ref_code": ref_code,
        "currency": cur,
        "billing_interval": interval,
        "order_limit": order_limit,
        "submitted_utr": submitted_utr,
        "proof_submitted": bool(submitted_utr),
        "payer_name": payer_name,
        "rail_label": rail_label,
    }


def _build_self_hosted_session_view(
    invoice: Dict[str, Any],
    token: str,
    gateway_cfg: Dict[str, Any],
) -> Dict[str, Any]:
    invoice_id = int(invoice["id"])
    merchant_id = int(invoice["merchant_id"])
    merchant = get_merchant(merchant_id) or {"name": f"Workspace #{merchant_id}"}
    plan_id = str(invoice.get("plan_id") or "pro").lower()
    spec = PLAN_CATALOG.get(plan_id)
    plan_name = spec["name"] if spec else plan_id.capitalize()
    details = str(invoice.get("payment_details") or "")
    meta = parse_clearpay_invoice_metadata(invoice)

    cur = meta["currency"]
    interval = meta["billing_interval"]
    ref_code = meta["ref_code"]
    order_limit = (
        int(meta["order_limit"])
        if meta["order_limit"]
        else (int(spec["tiers"][0]["order_limit"]) if spec else int(merchant.get("order_limit") or 20000))
    )
    submitted_utr = meta["submitted_utr"]

    amount_minor = int(invoice.get("amount") or 0)
    rate = _usd_inr_rate()
    upi_inr_minor = amount_minor if cur == "INR" else max(100, int(round((amount_minor / 100.0) * rate * 100)))
    upi_uri = (
        _build_upi_uri(
            gateway_cfg.get("upi_id", ""),
            gateway_cfg.get("payee_name", "Clearbook"),
            ref_code,
            plan_name,
            upi_inr_minor,
        )
        if gateway_cfg.get("supports_upi")
        else None
    )

    return {
        "ok": True,
        "invoice_id": invoice_id,
        "merchant_id": merchant_id,
        "merchant_name": merchant.get("name") or f"Workspace #{merchant_id}",
        "ref_code": ref_code,
        "session_token": token,
        "checkout_url": f"/pay?invoice={invoice_id}&token={token}",
        "plan_id": plan_id,
        "plan_name": plan_name,
        "billing_interval": interval,
        "order_limit": order_limit,
        "amount_minor": amount_minor,
        "currency": cur,
        "upi_inr_minor": upi_inr_minor,
        "usd_to_inr_rate": rate,
        "status": str(invoice.get("status") or "pending"),
        "proof_submitted": bool(submitted_utr),
        "submitted_utr": submitted_utr,
        "payment_details": details,
        "paid_at": invoice.get("paid_at"),
        "created_at": invoice.get("created_at"),
        "upi_uri": upi_uri,
        "gateway": {
            "gateway_name": gateway_cfg.get("gateway_name", "Clearbook Pay"),
            "enabled": bool(gateway_cfg.get("enabled")),
            "configured": bool(gateway_cfg.get("configured")),
            "upi_id": gateway_cfg.get("upi_id", ""),
            "payee_name": gateway_cfg.get("payee_name", "Clearbook Technologies"),
            "bank_name": gateway_cfg.get("bank_name", ""),
            "bank_account": gateway_cfg.get("bank_account", ""),
            "bank_ifsc": gateway_cfg.get("bank_ifsc", ""),
            "wallet_label": gateway_cfg.get("wallet_label", ""),
            "wallet_number": gateway_cfg.get("wallet_number", ""),
            "instructions": gateway_cfg.get("instructions", _DEFAULT_CLEARPAY_INSTRUCTIONS),
            "supports_upi": bool(gateway_cfg.get("supports_upi")),
            "supports_bank": bool(gateway_cfg.get("supports_bank")),
            "supports_wallet": bool(gateway_cfg.get("supports_wallet")),
        },
    }


@router.post("/self-hosted/create-session")
def create_self_hosted_checkout_session(
    payload: SelfHostedSessionRequest,
    request: Request,
    current: Dict[str, Any] = Depends(require_agency_owner),
):
    _order_limiter.check(f"{current['merchantId']}:{_client_ip(request)}", detail="too many payment session requests")
    gateway_cfg = get_self_hosted_gateway_config(include_secret_flag=False)
    if not gateway_cfg.get("enabled"):
        raise HTTPException(
            status_code=503,
            detail="Clearbook Pay is not configured yet. Configure a UPI ID, bank account, or wallet in Admin Console -> Billing & Plans.",
        )

    m_id = int(current["merchantId"])
    actor = current["actor"]
    quote = _resolve_plan_quote(
        payload.plan_id,
        payload.billing_interval,
        payload.tier_index,
        payload.currency,
    )

    _ensure_saas_plan_sync(quote)
    period_tag = f"{today()[:7]} ({quote['billing_interval']}:{quote['currency']})"
    default_pm = "bank"
    if not gateway_cfg.get("supports_upi") and not gateway_cfg.get("supports_bank") and gateway_cfg.get("supports_wallet"):
        lbl = str(gateway_cfg.get("wallet_label") or "").lower()
        default_pm = "bkash" if "bkash" in lbl else ("nagad" if "nagad" in lbl else "bank")

    invoice_id = insert("billing_invoices", {
        "merchant_id": m_id,
        "plan_id": quote["plan_id"],
        "amount": quote["amount_minor"],
        "billing_period": period_tag,
        "status": "pending",
        "payment_method": default_pm,
        "payment_details": f"Clearbook Pay · {quote['order_limit']} orders · {quote['plan_name']} · Initializing",
        "attempt_count": 1,
        "max_attempts": 3,
        "last_attempt_at": now_iso(),
        "created_at": now_iso(),
    })
    ref_code = f"CBPAY-{invoice_id}"
    update("billing_invoices", int(invoice_id), {
        "payment_details": f"Clearbook Pay [{ref_code}] · {quote['order_limit']} orders · {quote['plan_name']} · Awaiting payment",
    })
    invoice = one("SELECT * FROM billing_invoices WHERE id = ?", int(invoice_id))
    token = _sign_checkout_token(int(invoice_id), m_id, ref_code)

    try:
        log_audit(
            merchant_id=m_id,
            action="clearpay_session_created",
            actor=actor,
            entity="billing_invoices",
            entity_id=str(invoice_id),
            details={"ref_code": ref_code, "plan_id": quote["plan_id"], "currency": quote["currency"], "amount_minor": quote["amount_minor"]},
        )
    except Exception:
        pass

    return _build_self_hosted_session_view(invoice, token, gateway_cfg)


@router.get("/self-hosted/session")
def get_self_hosted_checkout_session(
    invoice_id: int = Query(..., ge=1),
    token: str = Query(..., min_length=10),
):
    claims = _verify_checkout_token(token, expected_invoice_id=invoice_id)
    invoice = one(
        "SELECT * FROM billing_invoices WHERE id = ? AND merchant_id = ?",
        int(invoice_id),
        int(claims["mid"]),
    )
    if not invoice:
        raise HTTPException(status_code=404, detail="Clearbook Pay invoice not found.")
    gateway_cfg = get_self_hosted_gateway_config(include_secret_flag=False)
    return _build_self_hosted_session_view(invoice, token, gateway_cfg)


@router.post("/self-hosted/submit-proof")
def submit_self_hosted_payment_proof(
    payload: SelfHostedProofRequest,
    request: Request,
):
    claims = _verify_checkout_token(payload.token, expected_invoice_id=payload.invoice_id)
    m_id = int(claims["mid"])
    _verify_limiter.check(f"clearpay:{m_id}:{_client_ip(request)}", detail="too many proof submissions")

    clean_utr = re.sub(r"\s+", "", (payload.utr or "")).upper()
    if not re.fullmatch(r"[A-Z0-9._:/-]{6,64}", clean_utr):
        raise HTTPException(
            status_code=400,
            detail="Enter a valid UTR / transaction reference (6–64 alphanumeric characters).",
        )

    invoice = one(
        "SELECT * FROM billing_invoices WHERE id = ? AND merchant_id = ?",
        int(payload.invoice_id),
        m_id,
    )
    if not invoice:
        raise HTTPException(status_code=404, detail="Clearbook Pay invoice not found.")
    if invoice.get("status") == "paid":
        return {
            "ok": True,
            "already_paid": True,
            "status": "paid",
            "message": "This invoice is already paid and your Clearbook plan is active.",
        }
    if invoice.get("status") == "cancelled":
        raise HTTPException(status_code=400, detail="This Clearbook Pay checkout invoice was cancelled.")

    # Duplicate UTR guard across all invoices
    utr_marker = f"UTR:{clean_utr}"
    existing_others = db_all("SELECT id, payment_details FROM billing_invoices WHERE id != ? ORDER BY id DESC LIMIT 500", int(invoice["id"]))
    for other in existing_others:
        other_details = str(other.get("payment_details") or "").upper()
        if utr_marker in other_details or f"· {clean_utr} (" in other_details:
            raise HTTPException(
                status_code=409,
                detail="This UTR / transaction reference has already been submitted on another invoice.",
            )

    gateway_cfg = get_self_hosted_gateway_config(include_secret_flag=False)
    rail_norm = (payload.rail or "upi").strip().lower()
    if rail_norm not in ("upi", "bank", "wallet"):
        rail_norm = "upi"
    rail_label = "UPI" if rail_norm == "upi" else ("Bank Transfer" if rail_norm == "bank" else (gateway_cfg.get("wallet_label") or "Wallet"))

    pm_col = "bank"
    if rail_norm == "wallet":
        wlbl = str(gateway_cfg.get("wallet_label") or "").lower()
        pm_col = "bkash" if "bkash" in wlbl else ("nagad" if "nagad" in wlbl else "bank")

    old_details = str(invoice.get("payment_details") or "")
    ref_match = re.search(r"\[(CBPAY-\d+)\]", old_details)
    ref_code = ref_match.group(1) if ref_match else f"CBPAY-{invoice['id']}"
    limit_match = re.search(r"(\d+)\s+orders", old_details, re.IGNORECASE)
    limit_tag = f"{limit_match.group(1)} orders" if limit_match else ""

    clean_payer = re.sub(r"[\r\n|]+", " ", (payload.payer_name or "")).strip()[:48]
    clean_note = re.sub(r"[\r\n|]+", " ", (payload.payer_note or "")).strip()[:80]
    parts = [f"Clearbook Pay [{ref_code}]"]
    if limit_tag:
        parts.append(limit_tag)
    parts.append(rail_label)
    parts.append(utr_marker)
    if clean_payer:
        parts.append(f"Payer:{clean_payer}")
    if clean_note:
        parts.append(clean_note)
    parts.append("Awaiting Verification")
    new_details = " · ".join(parts)

    update("billing_invoices", int(invoice["id"]), {
        "status": "pending",
        "payment_method": pm_col,
        "payment_details": new_details,
        "last_attempt_at": now_iso(),
    })

    try:
        log_audit(
            merchant_id=m_id,
            action="clearpay_proof_submitted",
            actor=f"clearpay:{ref_code}",
            entity="billing_invoices",
            entity_id=str(invoice["id"]),
            details={"ref_code": ref_code, "rail": rail_norm, "utr": clean_utr},
        )
    except Exception:
        pass

    updated_inv = one("SELECT * FROM billing_invoices WHERE id = ?", int(invoice["id"]))
    session_view = _build_self_hosted_session_view(updated_inv, payload.token, gateway_cfg)
    return {
        **session_view,
        "message": "Payment reference submitted! Your Clearbook plan activates immediately once verified.",
    }
