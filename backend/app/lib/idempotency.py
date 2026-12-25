"""
Request idempotency helper backed by idempotency_keys.
Prevents duplicate double-entry postings when clients retry POST mutations.
"""
import json
from typing import Any, Callable, Dict, Optional
from app.db.session import insert, one
from app.lib.dates import now_iso


def execute_idempotent(
    merchant_id: int,
    endpoint: str,
    raw_key: Optional[str],
    fn: Callable[[], Dict[str, Any]],
) -> Dict[str, Any]:
    """
    Executes `fn()` once per `(merchant_id, endpoint, raw_key)` and returns the cached JSON response on retries.
    When `raw_key` is absent or blank, executes `fn()` directly without caching.
    """
    if not raw_key or not raw_key.strip():
        return fn()

    key = raw_key.strip()[:128]
    idem_key = f"{merchant_id}:{endpoint}:{key}"

    existing = one("SELECT response_json FROM idempotency_keys WHERE idem_key = ?", idem_key)
    if existing and existing.get("response_json"):
        return json.loads(existing["response_json"])

    result = fn()
    payload = json.dumps(result, default=str)
    try:
        insert("idempotency_keys", {
            "idem_key": idem_key,
            "merchant_id": merchant_id,
            "endpoint": endpoint,
            "response_json": payload,
            "created_at": now_iso(),
        })
    except Exception:
        raced = one("SELECT response_json FROM idempotency_keys WHERE idem_key = ?", idem_key)
        if raced and raced.get("response_json"):
            return json.loads(raced["response_json"])
    return result
