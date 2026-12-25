"""
Authentication & Hierarchy Authorization middleware and endpoints.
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
from collections import OrderedDict
from datetime import datetime, timezone, timedelta
from typing import Optional, Dict, Any
from urllib.parse import urlencode, urlparse
import httpx
from fastapi import APIRouter, Request, Response, HTTPException, Depends, Query
from fastapi.responses import RedirectResponse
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
GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"
GOOGLE_STATE_COOKIE = "cb_google_oauth"
GOOGLE_STATE_TTL_SECONDS = 600
_register_limiter = SlidingWindowLimiter(max_requests=10, window_seconds=900)
_reset_limiter = SlidingWindowLimiter(max_requests=5, window_seconds=900)
_password_change_limiter = SlidingWindowLimiter(max_requests=10, window_seconds=900)
_sso_limiter = SlidingWindowLimiter(max_requests=20, window_seconds=900)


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


def _issue_session(request: Request, response: Response, user_id: int, remember_me: bool = True) -> str:
    """Create a persistent session record and attach the HttpOnly gm_session cookie."""
    token = secrets.token_hex(32)
    ttl_days = SESSION_DAYS if remember_me else 1
    expires = (datetime.now(timezone.utc) + timedelta(days=ttl_days)).isoformat()
    ip = _client_ip(request)
    ua = (request.headers.get("user-agent") or "Browser")[:180]
    try:
        insert('sessions', {
            'token': token,
            'user_id': user_id,
            'ip_address': ip,
            'device_info': ua,
            'last_active_at': now_iso(),
            'created_at': now_iso(),
            'expires_at': expires,
        })
    except Exception:
        insert('sessions', {
            'token': token,
            'user_id': user_id,
            'created_at': now_iso(),
            'expires_at': expires,
        })

    response.set_cookie(
        key="gm_session",
        value=token,
        max_age=(SESSION_DAYS * 86400) if remember_me else None,
        httponly=True,
        samesite="lax",
        secure=_is_secure_request(request),
        path="/",
    )
    return token


def _is_google_oauth_configured() -> bool:
    return bool(
        (os.getenv("GOOGLE_CLIENT_ID") or "").strip()
        and (os.getenv("GOOGLE_CLIENT_SECRET") or "").strip()
    )


def _is_trusted_origin(origin: str, request: Request) -> bool:
    parsed = urlparse(origin)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return False
    norm = f"{parsed.scheme}://{parsed.netloc}".lower()
    req_host = (request.headers.get("host") or "").strip().lower()
    if req_host and parsed.netloc.lower() == req_host:
        return True
    env_origins = [
        o.strip().rstrip("/").lower()
        for o in (
            os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
            + [os.getenv("FRONTEND_URL") or "", os.getenv("NEXT_PUBLIC_SITE_URL") or ""]
        )
        if o and o.strip()
    ]
    if norm in env_origins:
        return True
    regex = (os.getenv("CORS_ORIGIN_REGEX") or "").strip()
    if regex:
        try:
            if re.fullmatch(regex, norm):
                return True
        except re.error:
            pass
    return False


def _resolve_public_origin(request: Request) -> str:
    xf_host = (request.headers.get("x-forwarded-host") or "").split(",")[0].strip()
    xf_proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "https").split(",")[0].strip().lower()
    if xf_proto not in ("http", "https"):
        xf_proto = "https"
    if xf_host:
        candidate = f"{xf_proto}://{xf_host}"
        if _is_trusted_origin(candidate, request):
            return candidate.rstrip("/")
    req_host = (request.headers.get("host") or "").split(",")[0].strip()
    is_local_host = req_host.startswith("127.0.0.1:") or req_host.startswith("localhost:") or req_host in ("127.0.0.1", "localhost")
    if is_local_host:
        ref = request.headers.get("referer") or request.headers.get("origin") or ""
        if ref:
            p = urlparse(ref)
            if p.scheme in ("http", "https") and p.netloc and (p.netloc.startswith("localhost") or p.netloc.startswith("127.0.0.1")):
                cand = f"{p.scheme}://{p.netloc}".rstrip("/")
                if _is_trusted_origin(cand, request):
                    return cand
    configured = (os.getenv("FRONTEND_URL") or os.getenv("NEXT_PUBLIC_SITE_URL") or "").strip().rstrip("/")
    if req_host and not is_local_host:
        scheme = "https" if _is_secure_request(request) else (request.url.scheme or "http")
        return f"{scheme}://{req_host}".rstrip("/")
    if configured and request.url.hostname != "testserver":
        if not is_local_host or configured.startswith("http://localhost") or configured.startswith("http://127.0.0.1"):
            return configured
    return str(request.base_url).rstrip("/")


def _resolve_google_redirect_uri(request: Request, origin_override: Optional[str] = None) -> str:
    explicit = (os.getenv("GOOGLE_REDIRECT_URI") or "").strip()
    if explicit:
        return explicit
    base = (origin_override or _resolve_public_origin(request)).rstrip("/")
    return f"{base}/api/auth/sso/google/callback"


def _sanitize_next_path(raw_next: Optional[str]) -> str:
    cand = (raw_next or "").strip()
    if not cand.startswith("/") or cand.startswith("//") or "\\" in cand:
        return "/dashboard"
    return cand


def _oauth_signing_key() -> bytes:
    raw = (
        os.getenv("OAUTH_STATE_SECRET")
        or os.getenv("TOKEN_ENCRYPTION_KEY")
        or os.getenv("GOOGLE_CLIENT_SECRET")
        or os.getenv("SECRET_KEY")
        or ""
    ).strip()
    return hashlib.sha256(f"clearbook-google-oauth-v1:{raw}".encode("utf-8")).digest()


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(val: str) -> bytes:
    pad = "=" * ((4 - len(val) % 4) % 4)
    return base64.urlsafe_b64decode(val + pad)


def _sign_oauth_state(payload: Dict[str, Any]) -> str:
    body = _b64url_encode(json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8"))
    sig = hmac.new(_oauth_signing_key(), body.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{body}.{sig}"


def _verify_oauth_state(raw_cookie: str, query_state: str) -> Optional[Dict[str, Any]]:
    if not raw_cookie or "." not in raw_cookie or not query_state:
        return None
    body, sig = raw_cookie.rsplit(".", 1)
    expected_sig = hmac.new(_oauth_signing_key(), body.encode("ascii"), hashlib.sha256).hexdigest()
    if not secrets.compare_digest(sig, expected_sig):
        return None
    try:
        payload = json.loads(_b64url_decode(body).decode("utf-8"))
    except Exception:
        return None
    if not isinstance(payload, dict):
        return None
    if float(payload.get("exp") or 0) <= _time.time():
        return None
    if not secrets.compare_digest(str(payload.get("state") or ""), str(query_state)):
        return None
    return payload


def _oauth_error_redirect(
    request: Request, code: str, mode: str = "signin", plan: str = "", origin_override: Optional[str] = None
) -> RedirectResponse:
    base_path = "/signup" if mode == "register" else "/login"
    params = {"auth_error": code}
    if plan:
        params["plan"] = plan
    base = (origin_override or _resolve_public_origin(request)).rstrip("/")
    target = f"{base}{base_path}?{urlencode(params)}"
    resp = RedirectResponse(url=target, status_code=302)
    resp.delete_cookie(GOOGLE_STATE_COOKIE, path="/")
    return resp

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

    _issue_session(request, response, user['id'], remember_me=req.remember_me)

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
    _issue_session(request, response, user['id'], remember_me=True)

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
    if not (user.get("password_hash") or ""):
        raise HTTPException(
            status_code=400,
            detail="This account signs in via Google and has no local password yet. Use Forgot password on sign-in to set one.",
        )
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


@router.get("/auth/providers")
def auth_providers():
    """Returns which external OAuth providers are configured on the server."""
    return {
        "google": _is_google_oauth_configured(),
        "apple": False,
    }


def _find_or_create_google_user_sync(email: str, display_name: str, google_sub: str = "") -> Dict[str, Any]:
    existing = one("SELECT * FROM users WHERE lower(COALESCE(email, '')) = ?", email)
    if existing:
        if (existing.get("status") or "active").lower() in ("disabled", "inactive", "suspended"):
            raise ValueError("account_disabled")
        try:
            from app.lib.audit import log_audit
            log_audit(
                merchant_id=existing["merchant_id"],
                action="user_login_google",
                actor=f"user:{existing['id']}",
                entity="sessions",
                details={"email": email, "google_sub": google_sub[:32]},
            )
        except Exception as exc:
            logger.warning("Failed to record Google login audit event: %s", exc)
        return existing

    clean_name = (display_name or "").strip() or email.split("@")[0]
    if len(clean_name) < 2:
        clean_name = f"{clean_name} User"
    store_name = f"{clean_name}'s Store"
    merchant_id = create_merchant({"name": store_name})
    create_cash_account(
        merchant_id,
        {
            "name": "Main Cash in Hand",
            "kind": "cash",
            "is_default": True,
            "opening_balance": 0,
        },
        actor=f"oauth:google:{email}",
    )
    user_id = insert(
        "users",
        {
            "merchant_id": merchant_id,
            "name": clean_name,
            "email": email,
            "password_hash": None,
            "whatsapp": None,
            "role": "agency_owner",
            "created_at": now_iso(),
        },
    )
    user = one("SELECT * FROM users WHERE id = ?", user_id)
    try:
        from app.lib.audit import log_audit
        log_audit(
            merchant_id=merchant_id,
            action="user_registered_google",
            actor=f"user:{user['id']}",
            entity="users",
            details={
                "email": email,
                "role": user["role"],
                "store": store_name,
                "google_sub": google_sub[:32],
            },
        )
    except Exception as exc:
        logger.warning("Failed to record Google register audit event: %s", exc)
    return user


@router.get("/auth/sso/google")
def google_sso_start(
    request: Request,
    mode: str = Query("signin"),
    next_path: str = Query("/dashboard", alias="next"),
    plan: str = Query(""),
):
    """Starts Google OAuth 2.0 + PKCE login/signup flow."""
    _sso_limiter.check(_client_ip(request), detail="too many sign-in attempts")
    clean_mode = "register" if mode == "register" else "signin"
    clean_plan = (plan or "").strip()[:32]

    if not _is_google_oauth_configured():
        return _oauth_error_redirect(request, "google_not_configured", clean_mode, clean_plan)

    client_id = (os.getenv("GOOGLE_CLIENT_ID") or "").strip()
    public_origin = _resolve_public_origin(request)
    redirect_uri = _resolve_google_redirect_uri(request, public_origin)
    state = secrets.token_urlsafe(24)
    verifier = secrets.token_urlsafe(48)
    challenge = _b64url_encode(hashlib.sha256(verifier.encode("ascii")).digest())

    cookie_token = _sign_oauth_state({
        "state": state,
        "verifier": verifier,
        "origin": public_origin,
        "next": _sanitize_next_path(next_path),
        "mode": clean_mode,
        "plan": clean_plan,
        "exp": int(_time.time()) + GOOGLE_STATE_TTL_SECONDS,
    })

    query = urlencode({
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "prompt": "select_account",
    })
    resp = RedirectResponse(url=f"{GOOGLE_AUTH_URL}?{query}", status_code=302)
    resp.set_cookie(
        key=GOOGLE_STATE_COOKIE,
        value=cookie_token,
        max_age=GOOGLE_STATE_TTL_SECONDS,
        httponly=True,
        samesite="lax",
        secure=_is_secure_request(request),
        path="/",
    )
    return resp


@router.get("/auth/sso/google/callback")
async def google_sso_callback(
    request: Request,
    code: Optional[str] = Query(None),
    state: Optional[str] = Query(None),
    error: Optional[str] = Query(None),
):
    """Handles Google OAuth 2.0 callback, provisions/links user, and issues gm_session cookie."""
    _sso_limiter.check(_client_ip(request), detail="too many sign-in attempts")
    raw_cookie = request.cookies.get(GOOGLE_STATE_COOKIE) or ""
    oauth_ctx = _verify_oauth_state(raw_cookie, state or "") if state else None
    fallback_mode = (oauth_ctx or {}).get("mode", "signin")
    fallback_plan = (oauth_ctx or {}).get("plan", "")
    saved_origin = (oauth_ctx or {}).get("origin") or None

    if error:
        return _oauth_error_redirect(request, "google_cancelled", fallback_mode, fallback_plan, saved_origin)
    if not oauth_ctx or not code:
        return _oauth_error_redirect(request, "google_state_invalid", fallback_mode, fallback_plan, saved_origin)
    if not _is_google_oauth_configured():
        return _oauth_error_redirect(request, "google_not_configured", fallback_mode, fallback_plan, saved_origin)

    client_id = (os.getenv("GOOGLE_CLIENT_ID") or "").strip()
    client_secret = (os.getenv("GOOGLE_CLIENT_SECRET") or "").strip()
    redirect_uri = _resolve_google_redirect_uri(request, saved_origin)

    try:
        async with httpx.AsyncClient(timeout=10.0, verify=True, follow_redirects=False) as http_client:
            tok_res = await http_client.post(
                GOOGLE_TOKEN_URL,
                data={
                    "client_id": client_id,
                    "client_secret": client_secret,
                    "code": code,
                    "code_verifier": oauth_ctx["verifier"],
                    "grant_type": "authorization_code",
                    "redirect_uri": redirect_uri,
                },
                headers={"Accept": "application/json"},
            )
            if not tok_res.is_success:
                logger.warning("Google OAuth token exchange failed: HTTP %s", tok_res.status_code)
                return _oauth_error_redirect(request, "google_exchange_failed", fallback_mode, fallback_plan, saved_origin)

            access_token = (tok_res.json().get("access_token") or "").strip()
            if not access_token:
                return _oauth_error_redirect(request, "google_exchange_failed", fallback_mode, fallback_plan, saved_origin)

            info_res = await http_client.get(
                GOOGLE_USERINFO_URL,
                headers={"Authorization": f"Bearer {access_token}", "Accept": "application/json"},
            )
            if not info_res.is_success:
                logger.warning("Google OAuth userinfo failed: HTTP %s", info_res.status_code)
                return _oauth_error_redirect(request, "google_exchange_failed", fallback_mode, fallback_plan, saved_origin)
            profile = info_res.json()
    except Exception as exc:
        logger.warning("Google OAuth request exception: %s", exc)
        return _oauth_error_redirect(request, "google_exchange_failed", fallback_mode, fallback_plan, saved_origin)

    email = (profile.get("email") or "").strip().lower()
    email_verified = profile.get("email_verified") is True or str(profile.get("email_verified")).lower() == "true"
    if not email or "@" not in email or not email_verified:
        return _oauth_error_redirect(request, "google_email_unverified", fallback_mode, fallback_plan, saved_origin)

    display_name = (profile.get("name") or "").strip()
    google_sub = str(profile.get("sub") or "").strip()

    try:
        user = await asyncio.to_thread(_find_or_create_google_user_sync, email, display_name, google_sub)
    except ValueError as exc:
        code_err = "account_disabled" if "account_disabled" in str(exc) else "google_exchange_failed"
        return _oauth_error_redirect(request, code_err, fallback_mode, fallback_plan, saved_origin)

    next_path = _sanitize_next_path(oauth_ctx.get("next"))
    target_base = (saved_origin or _resolve_public_origin(request)).rstrip("/")
    target_url = f"{target_base}{next_path}"
    resp = RedirectResponse(url=target_url, status_code=302)
    resp.delete_cookie(GOOGLE_STATE_COOKIE, path="/")
    _issue_session(request, resp, user["id"], remember_me=True)
    return resp
