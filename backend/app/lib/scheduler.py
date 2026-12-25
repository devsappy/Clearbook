"""
Background scheduler for recurring overheads and periodic accounting maintenance.
"""
import asyncio
from datetime import timedelta
import os
import time
from typing import Any, Dict, Optional

from app.db.session import all, insert, one, run, tx, update
from app.domain.entries import record_expense
from app.domain.expenses import invalidate_expenses_cache
from app.lib.dates import now_iso, now_utc, today
from app.lib.logger import get_logger

logger = get_logger("scheduler")

_scheduler_task: Optional[asyncio.Task] = None
_stop_event: Optional[asyncio.Event] = None


def _next_month_date(yyyy_mm: str, day: int) -> str:
    year = int(yyyy_mm[:4])
    month = int(yyyy_mm[5:7])
    nm = month + 1 if month < 12 else 1
    ny = year if month < 12 else year + 1
    return f"{ny:04d}-{nm:02d}-{day:02d}"


def run_due_recurring_expenses_once(as_of_date: Optional[str] = None) -> Dict[str, int]:
    """
    Executes active recurring expenses whose scheduled day has arrived for `as_of_date`
    and have not yet posted in that calendar month.
    """
    d = as_of_date or today()
    cur_month = d[:7]
    cur_day = int(d[8:10])
    start_ts = time.perf_counter()

    due_rows = all(
        """
        SELECT r.*
        FROM recurring_expenses r
        JOIN merchants m ON m.id = r.merchant_id
        WHERE COALESCE(m.status, 'active') = 'active'
          AND r.posts_on_day <= ?
        ORDER BY r.id ASC
        """,
        cur_day,
    )

    stats = {"checked": 0, "posted": 0, "skipped": 0, "errors": 0}
    for r in due_rows:
        if not r.get("active"):
            continue
        stats["checked"] += 1
        m_id = int(r["merchant_id"])
        rec_id = int(r["id"])
        run_key = f"recurring:{rec_id}:{cur_month}"

        last_posted = str(r.get("last_posted_date") or "")
        already = one(
            "SELECT 1 FROM scheduler_runs WHERE merchant_id = ? AND job = ? AND run_key = ?",
            m_id, "recurring_expense", run_key,
        )
        if already or last_posted.startswith(cur_month):
            stats["skipped"] += 1
            continue

        try:
            with tx():
                record_expense(
                    m_id,
                    {
                        "head": r["head"],
                        "amount": int(r["amount"]),
                        "date": d,
                        "cash_account_id": r.get("cash_account_id"),
                        "note": r.get("note") or f"Recurring: {r['name']}",
                    },
                    {"source": "system", "actor": "scheduler"},
                )
                update(
                    "recurring_expenses",
                    rec_id,
                    {
                        "last_posted_date": d,
                        "next_date": _next_month_date(cur_month, int(r["posts_on_day"])),
                        "updated_at": now_iso(),
                    },
                )
                insert(
                    "scheduler_runs",
                    {
                        "merchant_id": m_id,
                        "job": "recurring_expense",
                        "run_key": run_key,
                        "ran_at": now_iso(),
                    },
                )
            invalidate_expenses_cache(m_id)
            stats["posted"] += 1
        except Exception as exc:
            stats["errors"] += 1
            logger.warning("Recurring expense #%s (merchant %s) failed: %s", rec_id, m_id, exc)

    duration_ms = int((time.perf_counter() - start_ts) * 1000)
    status = "partial" if stats["errors"] > 0 and stats["posted"] > 0 else ("failed" if stats["errors"] > 0 else "ok")
    _record_job_run(("recurring_expenses", "recurring_expense_post"), status, duration_ms)
    return stats


def _record_job_run(
    job_keys: tuple,
    status: str,
    duration_ms: int,
    error_message: Optional[str] = None,
) -> None:
    try:
        now_s = now_iso()
        for jk in job_keys:
            existing_job = one("SELECT job_key FROM scheduled_jobs WHERE job_key = ?", jk)
            if not existing_job:
                continue
            if status == "ok":
                run(
                    "UPDATE scheduled_jobs SET last_run_at = ?, last_success_at = ?, "
                    "duration_ms = ?, status = 'ok', consecutive_failures = 0, error_message = NULL, updated_at = ? "
                    "WHERE job_key = ?",
                    now_s, now_s, duration_ms, now_s, jk,
                )
            else:
                run(
                    "UPDATE scheduled_jobs SET last_run_at = ?, duration_ms = ?, status = ?, "
                    "error_message = COALESCE(?, error_message), updated_at = ? WHERE job_key = ?",
                    now_s, duration_ms, status, error_message, now_s, jk,
                )
    except Exception:
        pass


def run_exception_scans_once() -> Dict[str, int]:
    """Runs exception detection across all active merchants."""
    from app.domain.exceptions import scan_merchant

    start_ts = time.perf_counter()
    merchants = all("SELECT id FROM merchants WHERE COALESCE(status, 'active') = 'active' ORDER BY id ASC")
    stats = {"scanned": 0, "errors": 0}
    last_err: Optional[str] = None
    for m in merchants:
        try:
            scan_merchant(int(m["id"]))
            stats["scanned"] += 1
        except Exception as exc:
            stats["errors"] += 1
            last_err = str(exc)
            logger.warning("Exception scan failed for merchant %s: %s", m.get("id"), exc)

    duration_ms = int((time.perf_counter() - start_ts) * 1000)
    status = "partial" if stats["errors"] > 0 and stats["scanned"] > 0 else ("failed" if stats["errors"] > 0 else "ok")
    _record_job_run(("exception_scan", "stuck_parcel_scan"), status, duration_ms, last_err)
    return stats


def _scheduler_disabled() -> bool:
    if os.getenv("PYTEST_CURRENT_TEST") or os.getenv("VERCEL"):
        return True
    return os.getenv("DISABLE_SCHEDULER", "").lower() in ("1", "true", "yes")


async def _scheduler_loop(interval_seconds: int) -> None:
    assert _stop_event is not None
    # Brief warm-up wait before first pass
    try:
        await asyncio.wait_for(_stop_event.wait(), timeout=2.0)
        return
    except asyncio.TimeoutError:
        pass

    while not _stop_event.is_set():
        try:
            stats = await asyncio.to_thread(run_due_recurring_expenses_once)
            if stats["posted"] or stats["errors"]:
                logger.info("Recurring expenses sweep: %s", stats)
            await asyncio.to_thread(run_exception_scans_once)
            await asyncio.to_thread(prune_stale_tokens_and_keys)
        except Exception:
            logger.exception("Background scheduler sweep failed")

        try:
            await asyncio.wait_for(_stop_event.wait(), timeout=interval_seconds)
        except asyncio.TimeoutError:
            continue


def prune_stale_tokens_and_keys(retention_days: int = 7) -> Dict[str, int]:
    """Deletes expired sessions, idempotency keys, webhook delivery records, and stale password resets."""
    days = max(1, int(retention_days))
    start_ts = time.perf_counter()
    cutoff = (now_utc() - timedelta(days=days)).isoformat()
    now_s = now_utc().isoformat()
    deleted = {"idempotency_keys": 0, "webhook_deliveries": 0, "password_resets": 0, "sessions": 0}
    try:
        before_idem = one("SELECT COUNT(*) AS c FROM idempotency_keys WHERE created_at < ?", cutoff)
        deleted["idempotency_keys"] = int(before_idem["c"]) if before_idem else 0
        run("DELETE FROM idempotency_keys WHERE created_at < ?", cutoff)

        before_wh = one("SELECT COUNT(*) AS c FROM webhook_deliveries WHERE received_at < ?", cutoff)
        deleted["webhook_deliveries"] = int(before_wh["c"]) if before_wh else 0
        run("DELETE FROM webhook_deliveries WHERE received_at < ?", cutoff)

        before_pr = one(
            "SELECT COUNT(*) AS c FROM password_resets WHERE (used_at IS NOT NULL OR expires_at < ?) AND created_at < ?",
            now_s, cutoff,
        )
        deleted["password_resets"] = int(before_pr["c"]) if before_pr else 0
        run(
            "DELETE FROM password_resets WHERE (used_at IS NOT NULL OR expires_at < ?) AND created_at < ?",
            now_s, cutoff,
        )

        before_sess = one("SELECT COUNT(*) AS c FROM sessions WHERE expires_at < ?", now_s)
        deleted["sessions"] = int(before_sess["c"]) if before_sess else 0
        run("DELETE FROM sessions WHERE expires_at < ?", now_s)
    except Exception as exc:
        logger.warning("Failed pruning stale tokens/keys: %s", exc)
    duration_ms = int((time.perf_counter() - start_ts) * 1000)
    _record_job_run(("session_cleanup", "token_cleanup"), "ok", duration_ms)
    return deleted


def dispatch_scheduled_job(job_key: str) -> Dict[str, Any]:
    """Executes supported built-in scheduled jobs synchronously when retried from Admin Console."""
    if job_key in ("recurring_expenses", "recurring_expense_post"):
        res = run_due_recurring_expenses_once()
        return {"status": "ok" if res["errors"] == 0 else "failed", "dispatched": True, "result": res}
    if job_key in ("exception_scan", "stuck_parcel_scan"):
        res = run_exception_scans_once()
        return {"status": "ok" if res["errors"] == 0 else "failed", "dispatched": True, "result": res}
    if job_key in ("session_cleanup", "token_cleanup"):
        res = prune_stale_tokens_and_keys()
        return {"status": "ok", "dispatched": True, "result": res}
    return {"status": "triggered", "dispatched": False}


async def start_scheduler() -> None:
    global _scheduler_task, _stop_event
    if _scheduler_disabled():
        logger.debug("Scheduler disabled in test/opt-out environment.")
        return
    if _scheduler_task and not _scheduler_task.done():
        return
    try:
        interval = max(10, int(os.getenv("SCHEDULER_INTERVAL_SECONDS", "300")))
    except ValueError:
        interval = 300
    _stop_event = asyncio.Event()
    _scheduler_task = asyncio.create_task(_scheduler_loop(interval))
    logger.info("Background scheduler started (interval=%ss).", interval)


async def stop_scheduler() -> None:
    global _scheduler_task, _stop_event
    if _stop_event is not None:
        _stop_event.set()
    if _scheduler_task is not None:
        try:
            await asyncio.wait_for(_scheduler_task, timeout=5.0)
        except asyncio.TimeoutError:
            _scheduler_task.cancel()
        except Exception:
            pass
    _scheduler_task = None
    _stop_event = None
