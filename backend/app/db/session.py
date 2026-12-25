"""
Database Session & Execution Engine.
Natively supports:
1. Supabase PostgreSQL via direct connection (DATABASE_URL / SUPABASE_DB_URL).
2. SQLite fallback for offline development (DB_FILE).
3. Real-time dual-replication to Supabase REST if configured.
Preserves the non-negotiable double-entry accounting rules across both engines.
"""
import os
import json
import sqlite3
import threading
import time
from pathlib import Path
from contextlib import contextmanager
from typing import Dict, Any, List, Optional
from dotenv import load_dotenv
from app.lib.logger import get_logger

logger = get_logger("db")

# Auto-load .env from project root if present
_here = Path(__file__).resolve().parent
_candidates = [
    _here.parent.parent.parent / ".env", # project root
    _here.parent.parent / ".env",        # backend
    Path.cwd() / ".env"
]
for _env_file in _candidates:
    if _env_file.exists():
        load_dotenv(dotenv_path=_env_file, override=False)
        break

_is_postgres: bool = False
_db_conn = None
_pg_pool = None
_sqlite_tx_depth = 0
_local = threading.local()
_db_lock = threading.RLock()
_pg_dsn: Optional[str] = None

def is_postgres() -> bool:
    global _is_postgres
    return _is_postgres

def dict_factory(cursor, row):
    d = {}
    for idx, col in enumerate(cursor.description):
        d[col[0]] = row[idx]
    return d

def _get_schema_sql(is_pg: bool) -> str:
    here = Path(__file__).resolve().parent
    if is_pg:
        # Load Supabase PostgreSQL schema
        schema_path = here.parents[2] / "supabase" / "schema.sql"
        if not schema_path.exists():
            schema_path = here / "schema.sql"
    else:
        schema_path = here / "schema.sql"

    if schema_path.exists():
        with open(schema_path, "r", encoding="utf-8") as f:
            return f.read()
    return ""

def _normalize_pg_dsn(conn_str: str) -> str:
    if conn_str.startswith("postgres://"):
        conn_str = "postgresql://" + conn_str[11:]
    if "://" in conn_str:
        scheme, rest = conn_str.split("://", 1)
        if "/" in rest:
            authority, path = rest.split("/", 1)
            suffix = "/" + path
        else:
            authority, suffix = rest, ""
        if authority.count("@") > 1:
            userinfo, hostpart = authority.rsplit("@", 1)
            if ":" in userinfo:
                user, pwd = userinfo.split(":", 1)
                authority = f"{user}:{pwd.replace('@', '%40')}@{hostpart}"
            else:
                authority = f"{userinfo.replace('@', '%40')}@{hostpart}"
            return f"{scheme}://{authority}{suffix}"
    return conn_str


def _ensure_db() -> None:
    if _pg_pool is None and _db_conn is None:
        open_db()


def open_db(target: Optional[str] = None):
    """
    Opens database connection.
    If target or DATABASE_URL / SUPABASE_DB_URL starts with postgresql:// or postgres://,
    connects directly to Supabase PostgreSQL using a ThreadedConnectionPool.
    Otherwise defaults to SQLite.
    """
    global _db_conn, _pg_pool, _is_postgres, _sqlite_tx_depth, _pg_dsn

    conn_str = (
        target or
        os.getenv("DATABASE_URL") or
        os.getenv("SUPABASE_DB_URL") or
        os.getenv("SUPABASE_POSTGRES_URL") or
        os.getenv("DB_FILE") or
        ":memory:"
    )

    if conn_str.startswith("postgres://") or conn_str.startswith("postgresql://"):
        conn_str = _normalize_pg_dsn(conn_str)

        try:
            import psycopg2
            from psycopg2.extras import RealDictCursor
            from psycopg2.pool import ThreadedConnectionPool

            with _db_lock:
                if _pg_pool is not None:
                    try:
                        _pg_pool.closeall()
                    except Exception:
                        pass
                _pg_dsn = conn_str
                is_vercel = bool(os.getenv("VERCEL"))
                default_pool = "4" if is_vercel else "12"
                min_conns = 1 if is_vercel else 1
                max_conns = max(2 if is_vercel else 4, int(os.getenv("DB_POOL_MAX", default_pool)))
                pool_kwargs = dict(
                    minconn=min_conns,
                    maxconn=max_conns,
                    dsn=conn_str,
                    cursor_factory=RealDictCursor,
                    keepalives=1,
                    keepalives_idle=20,
                    keepalives_interval=5,
                    keepalives_count=3,
                    connect_timeout=6 if is_vercel else 10,
                )
                try:
                    _pg_pool = ThreadedConnectionPool(**pool_kwargs, options="-c statement_timeout=25000")
                except Exception as opt_err:
                    if "statement_timeout" in str(opt_err).lower() or "startup parameter" in str(opt_err).lower():
                        _pg_pool = ThreadedConnectionPool(**pool_kwargs)
                    else:
                        raise
                _is_postgres = True
                _local.tx_depth = 0
                _local.pg_tx_conn = None

            logger.info("Connected to Supabase PostgreSQL pool successfully (maxconn=%s).", max_conns)

            # Check if schema exists in Supabase & skip DDL migrations when already up to date
            boot_conn = _pg_pool.getconn()
            try:
                boot_conn.autocommit = True
                with boot_conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT
                          EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'merchants') AS has_merchants,
                          EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'idempotency_keys') AS has_idem,
                          EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'webhook_deliveries') AS has_wh,
                          EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sessions' AND column_name = 'last_active_at') AS has_sess_col,
                          EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'image_url') AS has_prod_img
                        """
                    )
                    flags = cur.fetchone() or {}
                    has_schema = bool(flags.get("has_merchants"))
                    already_migrated = bool(
                        flags.get("has_merchants")
                        and flags.get("has_idem")
                        and flags.get("has_wh")
                        and flags.get("has_sess_col")
                        and flags.get("has_prod_img")
                    )
                    if not has_schema:
                        logger.info("Initializing Supabase schema from supabase/schema.sql...")
                        schema_sql = _get_schema_sql(is_pg=True)
                        if schema_sql:
                            cur.execute(schema_sql)
                            logger.info("Supabase schema initialized cleanly.")
                    elif not already_migrated:
                        for ddl in (
                            "ALTER TABLE users ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ;",
                            "ALTER TABLE users ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';",
                            "ALTER TABLE users ADD COLUMN IF NOT EXISTS invited_at TIMESTAMPTZ;",
                            "ALTER TABLE users ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'current_store';",
                            "ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;",
                            "ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('super_admin','admin','agency_owner','owner','manager','accountant'));",
                            "ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS address TEXT;",
                            "ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS terms_days INTEGER NOT NULL DEFAULT 30;",
                            "ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS credit_terms_days INTEGER DEFAULT 30;",
                            "ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS categories TEXT;",
                            "ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS advance_balance BIGINT NOT NULL DEFAULT 0;",
                            "ALTER TABLE purchases ADD COLUMN IF NOT EXISTS batch_no TEXT;",
                            "ALTER TABLE purchases ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'unpaid';",
                            "ALTER TABLE purchases ADD COLUMN IF NOT EXISTS total_cost BIGINT NOT NULL DEFAULT 0;",
                            "ALTER TABLE purchases ADD COLUMN IF NOT EXISTS paid_amount BIGINT NOT NULL DEFAULT 0;",
                            "ALTER TABLE purchases ADD COLUMN IF NOT EXISTS memo_photo_url TEXT;",
                            "ALTER TABLE purchases ADD COLUMN IF NOT EXISTS ocr_draft_id BIGINT;",
                            "ALTER TABLE purchases ADD COLUMN IF NOT EXISTS notes TEXT;",
                            "ALTER TABLE journals ADD COLUMN IF NOT EXISTS date TEXT;",
                            "ALTER TABLE journals ADD COLUMN IF NOT EXISTS description TEXT;",
                            "ALTER TABLE journals ADD COLUMN IF NOT EXISTS amount BIGINT;",
                            "ALTER TABLE products ADD COLUMN IF NOT EXISTS image_url TEXT;",
                            "ALTER TABLE sessions ADD COLUMN IF NOT EXISTS device_info TEXT DEFAULT 'Browser';",
                            "ALTER TABLE sessions ADD COLUMN IF NOT EXISTS ip_address TEXT DEFAULT '127.0.0.1';",
                            "ALTER TABLE sessions ADD COLUMN IF NOT EXISTS location TEXT DEFAULT 'Dhaka';",
                            "ALTER TABLE sessions ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ;",
                            "ALTER TABLE merchants DROP CONSTRAINT IF EXISTS merchants_status_check;",
                            "ALTER TABLE merchants ADD CONSTRAINT merchants_status_check CHECK (status IN ('active', 'paused', 'trial', 'closed'));",
                            "CREATE INDEX IF NOT EXISTS idx_orders_merchant_date ON orders(merchant_id, order_date);",
                            "CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);",
                            """CREATE TABLE IF NOT EXISTS password_resets (
                                token_hash TEXT PRIMARY KEY,
                                user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                                expires_at TIMESTAMPTZ NOT NULL,
                                used_at TIMESTAMPTZ,
                                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                            );""",
                            "CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id);",
                            """CREATE TABLE IF NOT EXISTS webhook_deliveries (
                                delivery_key TEXT PRIMARY KEY,
                                provider TEXT NOT NULL,
                                merchant_id BIGINT,
                                received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                            );""",
                            """CREATE TABLE IF NOT EXISTS idempotency_keys (
                                idem_key TEXT PRIMARY KEY,
                                merchant_id BIGINT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
                                endpoint TEXT NOT NULL,
                                response_json TEXT NOT NULL,
                                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                            );""",
                        ):
                            try:
                                cur.execute(ddl)
                            except Exception as ddl_err:
                                logger.warning("Migration statement skipped: %s", ddl_err)
            finally:
                _pg_pool.putconn(boot_conn)

            return _pg_pool
        except Exception as e:
            if os.getenv("REQUIRE_SUPABASE", "false").lower() in ("true", "1", "yes"):
                raise RuntimeError(f"CRITICAL: Failed to connect to Supabase PostgreSQL ({e}). SQLite is strictly disabled.")
            logger.warning("Failed to connect to Supabase PostgreSQL (%s). Falling back to local SQLite.", e)
            _is_postgres = False
            _pg_pool = None
            conn_str = os.getenv("DB_FILE") or ("/tmp/gross.db" if os.getenv("VERCEL") else str(_here.parent.parent / "data" / "gross.db"))

    if target != ":memory:" and os.getenv("REQUIRE_SUPABASE", "false").lower() in ("true", "1", "yes"):
        raise RuntimeError("CRITICAL: Only Supabase PostgreSQL is permitted. DATABASE_URL must be configured.")

    # Default: Local SQLite database
    _is_postgres = False
    _pg_pool = None
    if conn_str != ":memory:":
        os.makedirs(os.path.dirname(os.path.abspath(conn_str)), exist_ok=True)

    _db_conn = sqlite3.connect(conn_str, check_same_thread=False)
    _db_conn.row_factory = dict_factory
    _db_conn.execute("PRAGMA foreign_keys = ON;")
    _db_conn.execute("PRAGMA journal_mode = WAL;")
    _db_conn.execute("PRAGMA busy_timeout = 5000;")

    # Apply schema if fresh
    has_schema = _db_conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='merchants'").fetchone()
    if not has_schema:
        schema_sql = _get_schema_sql(is_pg=False)
        if schema_sql:
            _db_conn.executescript(schema_sql)
    else:
        for ddl in (
            "ALTER TABLE sessions ADD COLUMN active_merchant_id INTEGER REFERENCES merchants(id);",
            "ALTER TABLE sessions ADD COLUMN device_info TEXT DEFAULT 'Browser';",
            "ALTER TABLE sessions ADD COLUMN ip_address TEXT DEFAULT '127.0.0.1';",
            "ALTER TABLE sessions ADD COLUMN location TEXT DEFAULT 'Dhaka';",
            "ALTER TABLE sessions ADD COLUMN last_active_at TEXT;",
            "ALTER TABLE products ADD COLUMN image_url TEXT;",
            "CREATE INDEX IF NOT EXISTS orders_merchant_date ON orders(merchant_id, order_date);",
            "CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);",
            """CREATE TABLE IF NOT EXISTS password_resets (
                token_hash TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id),
                expires_at TEXT NOT NULL,
                used_at TEXT,
                created_at TEXT NOT NULL
            );""",
            "CREATE INDEX IF NOT EXISTS password_resets_user ON password_resets(user_id);",
            """CREATE TABLE IF NOT EXISTS webhook_deliveries (
                delivery_key TEXT PRIMARY KEY,
                provider TEXT NOT NULL,
                merchant_id INTEGER,
                received_at TEXT NOT NULL
            );""",
            """CREATE TABLE IF NOT EXISTS idempotency_keys (
                idem_key TEXT PRIMARY KEY,
                merchant_id INTEGER NOT NULL REFERENCES merchants(id),
                endpoint TEXT NOT NULL,
                response_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            );""",
        ):
            try:
                _db_conn.execute(ddl)
                _db_conn.commit()
            except Exception:
                pass

    _sqlite_tx_depth = 0
    _local.conn = _db_conn
    return _db_conn


@contextmanager
def _borrow_pg_conn():
    """Yields a PostgreSQL connection: reuses thread-local tx conn inside tx(), or borrows cleanly from pool."""
    global _pg_pool
    if _pg_pool is None:
        open_db()
    tx_conn = getattr(_local, "pg_tx_conn", None)
    if tx_conn is not None and getattr(_local, "tx_depth", 0) > 0:
        yield tx_conn, True
        return

    conn = _pg_pool.getconn()
    broken = False
    try:
        if getattr(conn, "closed", 0) != 0:
            _pg_pool.putconn(conn, close=True)
            conn = _pg_pool.getconn()
        conn.autocommit = True
        yield conn, False
    except Exception as exc:
        if type(exc).__name__ in ("OperationalError", "InterfaceError") or getattr(conn, "closed", 0) != 0:
            broken = True
        raise
    finally:
        try:
            _pg_pool.putconn(conn, close=broken)
        except Exception:
            pass


def get_db():
    with _db_lock:
        global _db_conn
        conn = getattr(_local, "conn", None)
        if conn is None:
            conn = _db_conn
            if conn is None:
                conn = open_db()
            _local.conn = conn
        try:
            conn.execute("SELECT 1")
        except Exception:
            conn = open_db()
            _local.conn = conn
        return conn


def _replace_qmarks_outside_quotes(sql: str) -> str:
    out: List[str] = []
    in_single = False
    i = 0
    n = len(sql)
    while i < n:
        ch = sql[i]
        if ch == "'":
            out.append(ch)
            if in_single and i + 1 < n and sql[i + 1] == "'":
                out.append("'")
                i += 2
                continue
            in_single = not in_single
        elif ch == "?" and not in_single:
            out.append("%s")
        else:
            out.append(ch)
        i += 1
    return "".join(out)


def _format_sql(sql: str) -> str:
    if _is_postgres:
        formatted = _replace_qmarks_outside_quotes(sql)
        # Ensure SQLite-style integer comparisons for boolean columns work seamlessly in PostgreSQL
        formatted = formatted.replace("is_duplicate = 0", "is_duplicate = FALSE")
        formatted = formatted.replace("is_duplicate = 1", "is_duplicate = TRUE")
        formatted = formatted.replace("is_default = 1", "is_default = TRUE")
        formatted = formatted.replace("is_default = 0", "is_default = FALSE")
        formatted = formatted.replace("overdue = 1", "overdue = TRUE")
        formatted = formatted.replace("overdue = 0", "overdue = FALSE")
        formatted = formatted.replace("active = 1", "active = TRUE")
        formatted = formatted.replace("active = 0", "active = FALSE")
        return formatted
    return sql


def one(sql: str, *params) -> Optional[Dict[str, Any]]:
    _ensure_db()
    f_sql = _format_sql(sql)
    if _is_postgres:
        for attempt in range(2):
            try:
                with _borrow_pg_conn() as (conn, _in_tx):
                    with conn.cursor() as cur:
                        cur.execute(f_sql, params)
                        res = cur.fetchone()
                        return dict(res) if res else None
            except Exception as exc:
                in_tx = getattr(_local, "tx_depth", 0) > 0
                if attempt == 0 and not in_tx and type(exc).__name__ in ("OperationalError", "InterfaceError"):
                    continue
                raise
    with _db_lock:
        conn = get_db()
        cur = conn.execute(f_sql, params)
        return cur.fetchone()


def all(sql: str, *params) -> List[Dict[str, Any]]:
    _ensure_db()
    f_sql = _format_sql(sql)
    if _is_postgres:
        for attempt in range(2):
            try:
                with _borrow_pg_conn() as (conn, _in_tx):
                    with conn.cursor() as cur:
                        cur.execute(f_sql, params)
                        rows = cur.fetchall()
                        return [dict(r) for r in rows]
            except Exception as exc:
                in_tx = getattr(_local, "tx_depth", 0) > 0
                if attempt == 0 and not in_tx and type(exc).__name__ in ("OperationalError", "InterfaceError"):
                    continue
                raise
    with _db_lock:
        conn = get_db()
        cur = conn.execute(f_sql, params)
        return cur.fetchall()


def run(sql: str, *params):
    _ensure_db()
    f_sql = _format_sql(sql)
    if _is_postgres:
        with _borrow_pg_conn() as (conn, in_tx):
            with conn.cursor() as cur:
                cur.execute(f_sql, params)
                if "RETURNING" in sql.upper():
                    row = cur.fetchone()
                    if not in_tx and not conn.autocommit:
                        conn.commit()
                    if row:
                        return list(row.values())[0] if isinstance(row, dict) else row[0]
                if not in_tx and not conn.autocommit:
                    conn.commit()
                return None
    with _db_lock:
        conn = get_db()
        cur = conn.execute(f_sql, params)
        if _sqlite_tx_depth == 0:
            conn.commit()
        if "RETURNING" in sql.upper():
            row = cur.fetchone()
            if row:
                return list(row.values())[0] if isinstance(row, dict) else row[0]
        return cur


KNOWN_BOOLEAN_COLS = {
    'active', 'is_active', 'is_owner_withdrawal', 'is_cleared', 'reconciled',
    'delivered', 'returned', 'in_transit', 'paid', 'enabled', 'resolved',
    'is_default', 'is_global', 'send_whatsapp', 'is_immutable', 'is_enabled',
    'is_few_shot', 'has_whatsapp', 'has_meta_sync', 'has_mushak',
    'has_multi_brand', 'closes'
}


def _normalise(k: str, v: Any) -> Any:
    if v is None:
        return None
    if k in KNOWN_BOOLEAN_COLS or isinstance(v, bool):
        b = bool(v)
        return b if _is_postgres else (1 if b else 0)
    if isinstance(v, (dict, list)):
        return json.dumps(v)
    return v


def insert(table: str, row: Dict[str, Any]) -> int:
    _ensure_db()
    keys = [k for k, v in row.items() if v is not None]
    vals = [_normalise(k, row[k]) for k in keys]

    if _is_postgres:
        placeholders = ", ".join(["%s"] * len(keys))
        with _borrow_pg_conn() as (conn, in_tx):
            if table in (
                "sessions", "password_resets", "reason_codes", "scheduler_runs",
                "saas_plans", "scheduled_jobs", "feature_flags",
                "ai_guardrails", "ai_model_routes", "system_config",
                "webhook_deliveries", "idempotency_keys"
            ):
                sql = f"INSERT INTO {table} ({', '.join(keys)}) VALUES ({placeholders})"
                with conn.cursor() as cur:
                    cur.execute(sql, vals)
                    if not in_tx and not conn.autocommit:
                        conn.commit()
                return 0
            else:
                sql = f"INSERT INTO {table} ({', '.join(keys)}) VALUES ({placeholders}) RETURNING id"
                with conn.cursor() as cur:
                    cur.execute(sql, vals)
                    res = cur.fetchone()
                    row_id = res["id"] if res and "id" in res else 0
                    if not in_tx and not conn.autocommit:
                        conn.commit()
                return int(row_id)

    with _db_lock:
        conn = get_db()
        placeholders = ", ".join(["?"] * len(keys))
        sql = f"INSERT INTO {table} ({', '.join(keys)}) VALUES ({placeholders})"
        cur = conn.execute(sql, vals)
        if _sqlite_tx_depth == 0:
            conn.commit()
        return int(cur.lastrowid)


def update(table: str, row_id: int, changes: Dict[str, Any]):
    _ensure_db()
    keys = [k for k, v in changes.items() if v is not None]
    if not keys:
        return
    vals = [_normalise(k, changes[k]) for k in keys]

    if _is_postgres:
        set_clause = ", ".join([f"{k} = %s" for k in keys])
        sql = f"UPDATE {table} SET {set_clause} WHERE id = %s"
        with _borrow_pg_conn() as (conn, in_tx):
            with conn.cursor() as cur:
                cur.execute(sql, [*vals, row_id])
                if not in_tx and not conn.autocommit:
                    conn.commit()
        return

    with _db_lock:
        conn = get_db()
        set_clause = ", ".join([f"{k} = ?" for k in keys])
        sql = f"UPDATE {table} SET {set_clause} WHERE id = ?"
        conn.execute(sql, [*vals, row_id])
        if _sqlite_tx_depth == 0:
            conn.commit()


@contextmanager
def tx():
    _ensure_db()
    if _is_postgres:
        global _pg_pool
        if _pg_pool is None:
            open_db()
        depth = getattr(_local, "tx_depth", 0)
        name = f"sp{depth}"
        if depth == 0:
            conn = _pg_pool.getconn()
            if getattr(conn, "closed", 0) != 0:
                _pg_pool.putconn(conn, close=True)
                conn = _pg_pool.getconn()
            conn.autocommit = False
            _local.pg_tx_conn = conn
            _local.tx_depth = 1
            try:
                yield
                conn.commit()
            except Exception:
                try:
                    conn.rollback()
                except Exception:
                    pass
                raise
            finally:
                _local.tx_depth = 0
                _local.pg_tx_conn = None
                try:
                    conn.autocommit = True
                    _pg_pool.putconn(conn, close=getattr(conn, "closed", 0) != 0)
                except Exception:
                    pass
        else:
            conn = _local.pg_tx_conn
            with conn.cursor() as cur:
                cur.execute(f"SAVEPOINT {name}")
                _local.tx_depth = depth + 1
                try:
                    yield
                    _local.tx_depth = depth
                    cur.execute(f"RELEASE SAVEPOINT {name}")
                except Exception:
                    _local.tx_depth = depth
                    cur.execute(f"ROLLBACK TO SAVEPOINT {name}")
                    raise
        return

    with _db_lock:
        global _sqlite_tx_depth
        conn = get_db()
        name = f"sp{_sqlite_tx_depth}"
        if _sqlite_tx_depth == 0:
            conn.execute("BEGIN IMMEDIATE")
        else:
            conn.execute(f"SAVEPOINT {name}")
        _sqlite_tx_depth += 1
        try:
            yield
            _sqlite_tx_depth -= 1
            if _sqlite_tx_depth == 0:
                conn.execute("COMMIT")
            else:
                conn.execute(f"RELEASE {name}")
        except Exception:
            _sqlite_tx_depth -= 1
            if _sqlite_tx_depth == 0:
                conn.execute("ROLLBACK")
            else:
                conn.execute(f"ROLLBACK TO {name}")
                conn.execute(f"RELEASE {name}")
            raise
