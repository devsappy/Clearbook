"""
Authentication & Hierarchy Authorization middleware and endpoints.
"""
import asyncio
import hashlib
import os
import secrets
import time as _time
from collections import OrderedDict
from datetime import datetime, timezone, timedelta
from typing import Optional, Dict, Any
from fastapi import APIRouter, Request, Response, HTTPException, Depends
from pydantic import BaseModel
from app.db.session import one, insert, run
from app.domain.merchants import verify_password, get_merchant, get_settings, create_merchant, create_cash_account, hash_password
from app.domain.roles import (
    role_rank, ROLE_LABELS, is_super_admin, is_admin_or_super,
    can_connect_integrations, can_add_misc_expense, can_add_product_expense,
    can_use_whatsapp_expense, can_manage_user_with_role, can_pause_product
)
from app.lib.dates import now_iso, today
from app.lib.logger import get_logger
from app.lib.security import get_client_ip, SlidingWindowLimiter

router = APIRouter(prefix="/api", tags=["Auth"])
logger = get_logger("auth")
SESSION_DAYS = 14
RESET_TOKEN_MINUTES = 30
MAX_RATE_LIMIT_KEYS = 5000
_register_limiter = SlidingWindowLimiter(max_requests=10, window_seconds=900)
_reset_limiter = SlidingWindowLimiter(max_requests=5, window_seconds=900)
_password_change_limiter = SlidingWindowLimiter(max_requests=10, window_seconds=900)


class LoginRequest(BaseModel):
    email: Optional[str] = None
    phone: Optional[str] = None
    identifier: Optional[str] = None
    password: str
    remember_me: bool = True


class RegisterRequest(BaseModel):
    name: str
    store_name: Optional[str] = None
    email: str
    phone: Optional[str] = None
    password: str


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str


class ForgotPasswordRequest(BaseModel):
    identifier: Optional[str] = None
    email: Optional[str] = None


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str


def _client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()[:64]
    return request.client.host if request.client else "unknown"


def _is_secure_request(request: Request) -> bool:
    if os.getenv("COOKIE_SECURE", "").lower() == "true":
        return True
    if request.headers.get("x-forwarded-proto", "").lower() == "https":
        return True
    return request.url.scheme == "https"

_last_session_touch: Dict[str, float] = {}


def _resolve_current_user_sync(token: str, path: str) -> Dict[str, Any]:
    s = one("SELECT * FROM sessions WHERE token = ? AND expires_at > ?", token, now_iso())
    if not s:
        raise HTTPException(status_code=401, detail="session expired or invalid")

    user = one("SELECT * FROM users WHERE id = ?", s['user_id'])
    if not user:
        raise HTTPException(status_code=401, detail="user not found")

    merchant_id = s.get('active_merchant_id') if (user['role'] in ('super_admin', 'admin') and s.get('active_merchant_id')) else user['merchant_id']

    # Lockout check: If merchant is paused or closed, non-admin users are blocked from operational APIs
    exempt_paths = ('/api/me', '/api/auth/session', '/api/auth/logout')
    if user['role'] not in ('super_admin', 'admin') and path not in exempt_paths:
        merchant = one("SELECT status, paused_reason FROM merchants WHERE id = ?", merchant_id)
        if merchant and merchant.get('status') in ('paused', 'closed'):
            if merchant.get('status') == 'closed':
                raise HTTPException(
                    status_code=403,
                    detail="Account closed: This store has been closed. Please contact support."
                )
            reason = merchant.get('paused_reason') or 'Subscription payment overdue'
            raise HTTPException(
                status_code=403,
                detail=f"Account paused: {reason}. Please contact Clearbook Super Admin to settle overdue payment."
            )

    now_mono = _time.monotonic()
    if now_mono - _last_session_touch.get(token, 0.0) > 60.0:
        try:
            run("UPDATE sessions SET last_active_at = ? WHERE token = ?", now_iso(), token)
            _last_session_touch[token] = now_mono
        except Exception:
            pass

    return {
        "user": user,
        "session": s,
        "merchantId": merchant_id,
        "actor": f"user:{user['id']}"
    }


async def get_current_user(request: Request) -> Dict[str, Any]:
    token = request.cookies.get("gm_session")
    if not token:
        raise HTTPException(status_code=401, detail="please sign in")
    return await asyncio.to_thread(_resolve_current_user_sync, token, request.url.path)

async def require_agency_owner(current: Dict[str, Any] = Depends(get_current_user)):
    role = current["user"]["role"]
    if not can_connect_integrations(role):
        raise HTTPException(
            status_code=403,
            detail="Permission denied: Only Agency Owners, Admins, or Super Admins can connect integrations."
        )
    return current

async def require_admin(current: Dict[str, Any] = Depends(get_current_user)):
    role = current["user"]["role"]
    if not is_admin_or_super(role):
        raise HTTPException(status_code=403, detail="Permission denied: Admin or Super Admin access required.")
    return current

async def require_super_admin(current: Dict[str, Any] = Depends(get_current_user)):
    role = current["user"]["role"]
    if not is_super_admin(role):
        raise HTTPException(status_code=403, detail="Permission denied: Super Admin access required.")
    return current

_login_attempts: "OrderedDict[str, list]" = OrderedDict()

@router.post("/auth/login")
def login(req: LoginRequest, request: Request, response: Response):
    ip = _client_ip(request)
    now = _time.time()
    attempts = [t for t in _login_attempts.get(ip, []) if now - t < 900]
    if len(attempts) >= 5:
        raise HTTPException(status_code=429, detail="too many login attempts")
    _login_attempts[ip] = attempts
    _login_attempts.move_to_end(ip)
    while len(_login_attempts) > MAX_RATE_LIMIT_KEYS:
        _login_attempts.popitem(last=False)

    target = (req.email or req.phone or req.identifier or "").strip().lower()
    if not target:
        raise HTTPException(status_code=400, detail="email or phone number required")

    user = one("SELECT * FROM users WHERE lower(COALESCE(email, '')) = ? OR lower(COALESCE(whatsapp, '')) = ?", target, target)
    if not user or not verify_password(req.password, user.get('password_hash') or ''):
        _login_attempts[ip] = attempts + [now]
        raise HTTPException(status_code=401, detail="wrong email or password")
    _login_attempts.pop(ip, None)

    token = secrets.token_hex(32)
    ttl_days = SESSION_DAYS if req.remember_me else 1
    expires = (datetime.now(timezone.utc) + timedelta(days=ttl_days)).isoformat()
    ua = (request.headers.get("user-agent") or "Browser")[:180]
    try:
        insert('sessions', {
            'token': token,
            'user_id': user['id'],
            'ip_address': ip,
            'device_info': ua,
            'last_active_at': now_iso(),
            'created_at': now_iso(),
            'expires_at': expires,
        })
    except Exception:
        insert('sessions', {
            'token': token,
            'user_id': user['id'],
            'created_at': now_iso(),
            'expires_at': expires,
        })

    response.set_cookie(
        key="gm_session",
        value=token,
        max_age=(SESSION_DAYS * 86400) if req.remember_me else None,
        httponly=True,
        samesite="lax",
        secure=_is_secure_request(request),
        path="/"
    )

    try:
        from app.lib.audit import log_audit
        log_audit(
            merchant_id=user["merchant_id"],
            action="user_login",
            actor=f"user:{user['id']}",
            entity="sessions",
            details={"email": user["email"], "role": user["role"], "name": user["name"]}
        )
    except Exception as exc:
        logger.warning("Failed to record login audit event: %s", exc)

    return {
        "ok": True,
        "user": {
            "id": user['id'],
            "name": user['name'],
            "email": user['email'],
            "role": user['role'],
            "role_label": ROLE_LABELS.get(user['role'], user['role']),
        }
    }

@router.post("/auth/register")
def register(req: RegisterRequest, request: Request, response: Response):
    _register_limiter.check(_client_ip(request), detail="too many registration attempts")
    name = (req.name or "").strip()
    if not name or len(name) < 2:
        raise HTTPException(status_code=400, detail="Full name is required (at least 2 characters).")

    email = (req.email or "").strip().lower()
    if not email or "@" not in email or "." not in email:
        raise HTTPException(status_code=400, detail="A valid email address is required.")

    password = req.password or ""
    if len(password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters long.")

    phone = (req.phone or "").strip()
    phone = phone if phone else None

    # Check for existing email
    existing_user = one("SELECT id FROM users WHERE lower(COALESCE(email, '')) = ?", email)
    if existing_user:
        raise HTTPException(status_code=400, detail="An account with this email address already exists. Please sign in.")

    # Check for existing phone if provided
    if phone:
        existing_phone = one("SELECT id FROM users WHERE whatsapp = ?", phone)
        if existing_phone:
            raise HTTPException(status_code=400, detail="An account with this phone number already exists.")

    store_name = (req.store_name or "").strip()
    if not store_name:
        store_name = f"{name}'s Store"

    # 1. Create merchant organization in database
    merchant_id = create_merchant({
        'name': store_name,
    })

    # 2. Create default cash in hand account for double-entry records
    create_cash_account(merchant_id, {
        'name': 'Main Cash in Hand',
        'kind': 'cash',
        'is_default': True,
        'opening_balance': 0,
    }, actor=f"register:{email}")

    # 3. Create user as Agency Owner of the new merchant
    pwd_hash = hash_password(password)
    user_id = insert('users', {
        'merchant_id': merchant_id,
        'name': name,
        'email': email,
        'password_hash': pwd_hash,
        'whatsapp': phone,
        'role': 'agency_owner',
        'created_at': now_iso(),
    })
    user = one("SELECT * FROM users WHERE id = ?", user_id)

    # 4. Generate session token and set cookie
    token = secrets.token_hex(32)
    expires = (datetime.now(timezone.utc) + timedelta(days=SESSION_DAYS)).isoformat()
    ip = _client_ip(request)
    ua = (request.headers.get("user-agent") or "Browser")[:180]
    try:
        insert('sessions', {
            'token': token,
            'user_id': user['id'],
            'ip_address': ip,
            'device_info': ua,
            'last_active_at': now_iso(),
            'created_at': now_iso(),
            'expires_at': expires,
        })
    except Exception:
        insert('sessions', {
            'token': token,
            'user_id': user['id'],
            'created_at': now_iso(),
            'expires_at': expires,
        })

    response.set_cookie(
        key="gm_session",
        value=token,
        max_age=SESSION_DAYS * 86400,
        httponly=True,
        samesite="lax",
        secure=_is_secure_request(request),
        path="/"
    )

    try:
        from app.lib.audit import log_audit
        log_audit(
            merchant_id=merchant_id,
            action="user_registered",
            actor=f"user:{user['id']}",
            entity="users",
            details={"email": user["email"], "role": user["role"], "store": store_name}
        )
    except Exception as exc:
        logger.warning("Failed to record register audit event: %s", exc)

    return {
        "ok": True,
        "message": "Account created successfully.",
        "user": {
            "id": user['id'],
            "name": user['name'],
            "email": user['email'],
            "role": user['role'],
            "merchant_id": merchant_id,
            "role_label": ROLE_LABELS.get(user['role'], user['role']),
        }
    }

@router.post("/auth/logout")
def logout(request: Request, response: Response):
    token = request.cookies.get("gm_session")
    if token:
        run("DELETE FROM sessions WHERE token = ?", token)
    response.delete_cookie("gm_session", path="/")
    return {"ok": True}


@router.post("/auth/change-password")
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    current: Dict[str, Any] = Depends(get_current_user),
):
    user = current["user"]
    _password_change_limiter.check(f"{user['id']}:{_client_ip(request)}", detail="too many password change attempts")
    if not verify_password(payload.current_password, user.get("password_hash") or ""):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    if len(payload.new_password or "") < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters long.")
    new_hash = hash_password(payload.new_password)
    run("UPDATE users SET password_hash = ? WHERE id = ?", new_hash, user["id"])
    cur_token = request.cookies.get("gm_session") or ""
    run("DELETE FROM sessions WHERE user_id = ? AND token != ?", user["id"], cur_token)
    try:
        from app.lib.audit import log_audit
        log_audit(
            merchant_id=current["merchantId"],
            action="password_changed",
            actor=current["actor"],
            entity="users",
            entity_id=str(user["id"]),
            details={"email": user.get("email")},
        )
    except Exception as exc:
        logger.warning("Failed to record password_changed audit event: %s", exc)
    return {"ok": True, "message": "Password updated successfully. Other sessions have been signed out."}


@router.post("/auth/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, request: Request):
    _reset_limiter.check(_client_ip(request), detail="too many password reset requests")
    target = (payload.identifier or payload.email or "").strip().lower()
    if not target:
        raise HTTPException(status_code=400, detail="Email or phone number is required.")
    user = one(
        "SELECT id, email, merchant_id FROM users WHERE lower(COALESCE(email, '')) = ? OR lower(COALESCE(whatsapp, '')) = ?",
        target,
        target,
    )
    if user:
        raw_token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
        expires_at = (datetime.now(timezone.utc) + timedelta(minutes=RESET_TOKEN_MINUTES)).isoformat()
        run("DELETE FROM password_resets WHERE user_id = ?", user["id"])
        insert("password_resets", {
            "token_hash": token_hash,
            "user_id": user["id"],
            "expires_at": expires_at,
            "created_at": now_iso(),
        })
        smtp_host = os.getenv("SMTP_HOST")
        if smtp_host and user.get("email"):
            try:
                import smtplib
                from email.message import EmailMessage
                msg = EmailMessage()
                msg["Subject"] = "Clearbook Password Reset Code"
                msg["From"] = os.getenv("SMTP_FROM", "no-reply@clearbook.app")
                msg["To"] = user["email"]
                msg.set_content(f"Your password reset token (valid {RESET_TOKEN_MINUTES} minutes): {raw_token}")
                with smtplib.SMTP(smtp_host, int(os.getenv("SMTP_PORT", "587")), timeout=10) as s:
                    if os.getenv("SMTP_USER") and os.getenv("SMTP_PASS"):
                        s.starttls()
                        s.login(os.getenv("SMTP_USER", ""), os.getenv("SMTP_PASS", ""))
                    s.send_message(msg)
            except Exception as exc:
                logger.warning("Failed to send reset email: %s", exc)
        else:
            env_name = (os.getenv("APP_ENV") or os.getenv("ENV") or "development").strip().lower()
            if env_name != "production":
                logger.info("Generated password reset token for user_id=%s token=%s", user["id"], raw_token)
    return {
        "ok": True,
        "message": "If an account matches that email or phone, reset instructions have been issued.",
    }


@router.post("/auth/reset-password")
def reset_password(payload: ResetPasswordRequest, request: Request):
    _reset_limiter.check(_client_ip(request), detail="too many password reset attempts")
    raw_token = (payload.token or "").strip()
    if not raw_token:
        raise HTTPException(status_code=400, detail="Reset token is required.")
    if len(payload.new_password or "") < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters long.")
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    now_str = datetime.now(timezone.utc).isoformat()
    rec = one(
        "SELECT * FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?",
        token_hash,
        now_str,
    )
    if not rec:
        raise HTTPException(status_code=400, detail="Reset token is invalid or expired.")
    new_hash = hash_password(payload.new_password)
    run("UPDATE users SET password_hash = ? WHERE id = ?", new_hash, rec["user_id"])
    run("UPDATE password_resets SET used_at = ? WHERE token_hash = ?", now_str, token_hash)
    run("DELETE FROM sessions WHERE user_id = ?", rec["user_id"])
    return {"ok": True, "message": "Password reset successfully. Please sign in with your new password."}

def _build_session_payload(user: Dict[str, Any], m_id: int) -> Dict[str, Any]:
    m = get_merchant(m_id)
    settings = get_settings(m_id)
    role = user.get('role', 'agency_owner')

    return {
        "user": {
            "id": user['id'],
            "name": user['name'],
            "email": user['email'],
            "whatsapp": user.get('whatsapp'),
            "role": role,
            "role_label": ROLE_LABELS.get(role, role),
            "rank": role_rank(role),
        },
        "merchant": {
            "id": m['id'],
            "name": m['name'],
            "currency": settings.get('currency', 'USD'),
            "currency_symbol": settings.get('currency_symbol', '$'),
            "status": m.get('status') or 'active',
            "paused_reason": m.get('paused_reason'),
        },
        "today": today(),
        "meta": {
            "hierarchy": {
                "role": role,
                "role_label": ROLE_LABELS.get(role, role),
                "rank": role_rank(role),
                "can_connect_courier": can_connect_integrations(role),
                "can_connect_meta_ads": can_connect_integrations(role),
                "can_connect_whatsapp": can_connect_integrations(role),
                "can_add_misc_expense": can_add_misc_expense(role),
                "can_add_product_expense": can_add_product_expense(role),
                "can_use_whatsapp_expense": can_use_whatsapp_expense(role),
                "can_pause_product": can_pause_product(role),
                "is_admin_or_super": is_admin_or_super(role),
                "is_super_admin": is_super_admin(role),
            }
        }
    }


@router.get("/auth/session")
async def session_probe(request: Request):
    """Non-throwing session status probe so public routes never trigger 401 console errors."""
    token = request.cookies.get("gm_session")
    if not token:
        return {"authenticated": False, "user": None, "merchant": None}
    try:
        current = await asyncio.to_thread(_resolve_current_user_sync, token, "/api/auth/session")
        return {"authenticated": True, **_build_session_payload(current["user"], current["merchantId"])}
    except HTTPException:
        return {"authenticated": False, "user": None, "merchant": None}


@router.get("/me")
def me(current: Dict[str, Any] = Depends(get_current_user)):
    return _build_session_payload(current["user"], current["merchantId"])
