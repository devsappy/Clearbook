"""
FastAPI Main Application entry point for nirvul360.
"""
import os
import re
import sys
import uuid
from pathlib import Path
from contextlib import asynccontextmanager
from typing import Optional, Dict, Any
from fastapi import FastAPI, Depends, HTTPException, Request, Query
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv

# Ensure backend directory is always on sys.path (supports serverless entrypoints loading app.main directly)
_backend_dir = str(Path(__file__).resolve().parent.parent)
if _backend_dir not in sys.path:
    sys.path.insert(0, _backend_dir)

# Automatically load .env from project root if present
root_dir = Path(__file__).resolve().parent.parent.parent
env_file = root_dir / ".env"
if env_file.exists():
    load_dotenv(dotenv_path=env_file, override=True)
else:
    load_dotenv(override=True)

from app.lib.logger import get_logger, set_request_id, reset_request_id

logger = get_logger("main")

from app.db.session import open_db
from app.domain.exceptions import seed_reason_codes
from app.domain.roles import can_view_margins
from app.api.auth import router as auth_router
from app.api.dashboard import router as dashboard_router
from app.api.orders import router as orders_router
from app.api.money import router as money_router
from app.api.integrations import router as integrations_router
from app.api.events import router as events_router
from app.api.webhooks import router as webhooks_router
from app.api.admin import router as admin_router
from app.api.products import router as products_router
from app.api.exceptions import router as exceptions_router
from app.api.settlements import router as settlements_router
from app.api.reports import router as reports_router
from app.api.pos import router as pos_router
from app.api.suppliers import router as suppliers_router
from app.api.team import router as team_router
from app.api.whatsapp import router as whatsapp_router
from app.api.assistant import router as assistant_router
from app.api.billing import router as billing_router
from app.api.auth import get_current_user
from app.lib.scheduler import start_scheduler, stop_scheduler

_db_ready: bool = False
_db_boot_error: Optional[str] = None


def _mask_dsn_secrets(msg: str) -> str:
    return re.sub(r"://([^:@]+):([^@]+)@", r"://\1:***@", str(msg or ""))


@asynccontextmanager
async def lifespan(app: FastAPI):
    global _db_ready, _db_boot_error
    _db_ready = False
    _db_boot_error = None
    # Determine DB path / connection (Direct Supabase PostgreSQL vs local SQLite)
    pg_url = os.getenv("DATABASE_URL") or os.getenv("SUPABASE_DB_URL") or os.getenv("SUPABASE_POSTGRES_URL")
    try:
        if pg_url:
            logger.info("Initializing connection to Supabase PostgreSQL...")
            open_db(pg_url)
            seed_reason_codes()
            _db_ready = True
        else:
            if os.getenv("REQUIRE_SUPABASE", "false").lower() in ("true", "1", "yes"):
                raise RuntimeError("CRITICAL: Only Supabase PostgreSQL is permitted. DATABASE_URL must be configured.")
            db_file = os.getenv("DB_FILE")
            if not db_file:
                db_file = "/tmp/gross.db" if os.getenv("VERCEL") else str(Path(__file__).resolve().parent.parent / "data" / "gross.db")
            needs_seed = not os.path.exists(db_file)
            open_db(db_file)
            if needs_seed:
                try:
                    from seed import seed
                    seed()
                except Exception as e:
                    logger.warning("Auto-seed warning: %s", e)
            seed_reason_codes()
            _db_ready = True
    except Exception as exc:
        _db_ready = False
        _db_boot_error = f"{type(exc).__name__}: {_mask_dsn_secrets(str(exc))}"
        logger.exception("Database startup warning (%s)", _db_boot_error)

    await start_scheduler()
    logger.info("Clearbook (FastAPI) active — Engine ready.")
    try:
        yield
    finally:
        await stop_scheduler()

app = FastAPI(
    title="Clearbook API",
    description="Universal double-entry accounting and analytics engine for commerce",
    version="2.0.0",
    lifespan=lifespan
)

_cors_origins = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",") if o.strip()]
_cors_origin_regex = os.getenv("CORS_ORIGIN_REGEX") or None
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_origin_regex=_cors_origin_regex,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def request_context_middleware(request: Request, call_next):
    req_id = (request.headers.get("x-request-id") or "").strip()[:32] or uuid.uuid4().hex[:12]
    token = set_request_id(req_id)
    try:
        # CSRF Origin/Referer check for browser cookie-authenticated unsafe requests
        if (
            request.method in ("POST", "PUT", "PATCH", "DELETE")
            and request.cookies.get("gm_session")
            and not request.url.path.startswith("/webhooks/")
        ):
            origin_hdr = request.headers.get("origin") or request.headers.get("referer")
            if origin_hdr:
                from urllib.parse import urlparse
                import re as _re
                parsed = urlparse(origin_hdr)
                req_origin = f"{parsed.scheme}://{parsed.netloc}".lower() if parsed.scheme and parsed.netloc else ""
                host_hdr = (request.headers.get("host") or "").lower()
                same_host = parsed.netloc.lower() == host_hdr if host_hdr else False
                allowed_list = {o.lower().rstrip("/") for o in _cors_origins}
                regex_ok = bool(_cors_origin_regex and _re.fullmatch(_cors_origin_regex, req_origin))
                if req_origin and not (same_host or req_origin in allowed_list or regex_ok):
                    return JSONResponse(
                        status_code=403,
                        content={"detail": "CSRF origin validation failed"},
                        headers={"X-Request-ID": req_id},
                    )

        response = await call_next(request)
        response.headers["X-Request-ID"] = req_id
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        return response
    finally:
        reset_request_id(token)


@app.exception_handler(ValueError)
async def value_error_exception_handler(request: Request, exc: ValueError):
    detail = str(exc)
    status_code = 404 if "not found" in detail.lower() else 400
    return JSONResponse(status_code=status_code, content={"detail": detail})


@app.exception_handler(RuntimeError)
async def runtime_error_exception_handler(request: Request, exc: RuntimeError):
    msg = _mask_dsn_secrets(str(exc))
    if "DATABASE_URL" in msg or "Supabase" in msg or "SQLite is strictly disabled" in msg or "PostgreSQL" in msg:
        logger.error("Database unavailable on %s %s: %s", request.method, request.url.path, msg)
        return JSONResponse(status_code=503, content={"detail": msg})
    logger.exception("Unhandled RuntimeError on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})

app.include_router(auth_router)
app.include_router(dashboard_router)
app.include_router(orders_router)
app.include_router(money_router)
app.include_router(integrations_router)
app.include_router(events_router)
app.include_router(webhooks_router)
app.include_router(admin_router)
app.include_router(products_router)
app.include_router(exceptions_router)
app.include_router(settlements_router)
app.include_router(reports_router)
app.include_router(pos_router)
app.include_router(suppliers_router)
app.include_router(team_router)
app.include_router(whatsapp_router)
app.include_router(assistant_router)
app.include_router(billing_router)

@app.get("/api/dashboard/pnl")
def dashboard_pnl(
    from_date: Optional[str] = Query(None, alias="from_date"),
    to_date: Optional[str] = Query(None, alias="to_date"),
    from_param: Optional[str] = Query(None, alias="from"),
    to_param: Optional[str] = Query(None, alias="to"),
    period: Optional[str] = Query(None),
    current: dict = Depends(get_current_user)
):
    role = (current.get("user") or {}).get("role", "")
    if not can_view_margins(role):
        raise HTTPException(status_code=403, detail="Permission denied: P&L is restricted to owners.")
    from app.domain.reports import profit_and_loss
    from app.lib.dates import today
    m_id = current.get("merchantId") or (current.get("user") or {}).get("merchant_id")
    t = today()
    f = from_param or from_date
    t_val = to_param or to_date or t
    if not f:
        if period:
            from app.api.reports import _resolve_period_dates
            f, t_val = _resolve_period_dates(period, None, None)
        else:
            f = f"{t_val[:7]}-01"

    res = profit_and_loss(m_id, f, t_val)

    # Calculate total operating expenses across operating sections
    expense_section_keys = {"courier", "ads", "packaging", "fixed", "other"}
    total_expenses = sum(
        res.get("sections", {}).get(k, {}).get("amount", 0)
        or res.get("sections", {}).get(k, {}).get("total_poisha", 0)
        for k in expense_section_keys
    )

    # Ensure total_poisha is populated on each section for consistency
    for s in res.get("sections", {}).values():
        if "total_poisha" not in s:
            s["total_poisha"] = s.get("amount", 0)

    res["total_expenses"] = total_expenses
    res["expenses"] = total_expenses
    res["total_operating_expenses_poisha"] = total_expenses
    return res

@app.get("/health")
@app.get("/api/health")
def health_check():
    from app.db import session as _db_session
    connected = bool(_db_ready or _db_session._pg_pool is not None or _db_session._db_conn is not None)
    return {
        "status": "ok" if (connected or _db_boot_error is None) else "degraded",
        "db_connected": connected,
        "db_error": None if connected else _db_boot_error,
        "framework": "FastAPI",
        "engine": "Python 3.11",
    }

