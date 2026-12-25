"""
Exception Queue API: list / detail / resolve / snooze.

The queue is where everything that could not reconcile lands. Resolving an
exception posts the CORRECT accounting entry automatically — the frontend only ever
sends the chosen action (plus a small per-type payload).
"""
import json
from typing import Dict, Any, Optional, List
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from app.api.auth import get_current_user
from app.domain.exceptions import (
    list_exceptions, get_exception, resolve, resolve_short_settlement, seed_reason_codes,
    unresolved_totals, scan_merchant, EXCEPTION_TYPES,
)
from app.db.session import all as db_all
from app.lib.dates import today, add_days, month_start

router = APIRouter(prefix="/api/exceptions", tags=["Exception Queue"])

# Resolution actions in plain words per exception type (mirrors EXCEPTION_TYPES)
ACTIONS = {t: cfg['actions'] for t, cfg in EXCEPTION_TYPES.items()}
ACTIONS['missing_cost'] = ACTIONS['product_without_price']


class ResolveInput(BaseModel):
    action: Optional[str] = None
    reason_code: Optional[str] = None          # short_settlement: partial_delivery | delivery_discount | courier_short
    head: Optional[str] = None                 # unmatched_expense: expense head from the chart
    purchase_price: Optional[float] = None     # product_without_price: taka
    target_order_id: Optional[int] = None      # zero_settlement confirm_exchange
    cash_account_id: Optional[int] = None      # unsettled_cod confirm_received
    date: Optional[str] = None
    note: Optional[str] = None


class SnoozeInput(BaseModel):
    until: Optional[str] = None                # 'YYYY-MM-DD'; default: 7 days from today
    days: Optional[int] = None


from datetime import datetime, timezone

def _serialize(
    e: Dict[str, Any],
    orders_map: Optional[Dict[int, Dict[str, Any]]] = None,
    products_map: Optional[Dict[int, Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    value = int(e.get('value') or 0)
    etype = e.get('type')
    exc_type = 'product_without_price' if etype == 'missing_cost' else etype

    raw_details = e.get('details')
    details = {}
    if isinstance(raw_details, str):
        try:
            details = json.loads(raw_details)
        except Exception:
            details = {}
    elif isinstance(raw_details, dict):
        details = raw_details

    raised_at_val = e.get('raised_at')
    age_days = 0
    if raised_at_val:
        try:
            if isinstance(raised_at_val, datetime):
                dt = raised_at_val if raised_at_val.tzinfo else raised_at_val.replace(tzinfo=timezone.utc)
            else:
                dt = datetime.fromisoformat(str(raised_at_val).replace("Z", "+00:00"))
                if not dt.tzinfo:
                    dt = dt.replace(tzinfo=timezone.utc)
            now = datetime.now(timezone.utc)
            age_days = max(0, (now - dt).days)
        except Exception:
            age_days = 0

    order_ref = None
    customer_name = None
    order_total_taka = None
    settled_total_taka = None
    oid = e.get('order_id')
    if oid:
        o_row = orders_map.get(oid) if orders_map is not None else None
        if o_row is None and orders_map is None:
            o = db_all("SELECT id, external_id, customer_name, total, cod_amount FROM orders WHERE id = ?", oid)
            o_row = o[0] if o else None
        if o_row:
            order_ref = o_row.get('external_id')
            customer_name = o_row.get('customer_name')
            order_total_taka = round((o_row.get('total') or 0) / 100, 2)
    if details:
        order_ref = order_ref or details.get('order_ref') or details.get('consignment_id') or details.get('external_id')
        customer_name = customer_name or details.get('customer_name')
        ot = details.get('order_total_poisha') if details.get('order_total_poisha') is not None else (details.get('order_total') if details.get('order_total') is not None else details.get('order_cod'))
        if ot is not None:
            order_total_taka = round(int(ot) / 100.0, 2)
        st_amt = details.get('settled_poisha') if details.get('settled_poisha') is not None else details.get('settled_amount')
        if st_amt is not None:
            settled_total_taka = round(int(st_amt) / 100.0, 2)

    product_sku = None
    pid = e.get('product_id')
    if pid:
        p_row = products_map.get(pid) if products_map is not None else None
        if p_row is None and products_map is None:
            p = db_all("SELECT id, sku, name FROM products WHERE id = ?", pid)
            p_row = p[0] if p else None
        if p_row:
            product_sku = p_row.get('sku')
            if not customer_name:
                customer_name = p_row.get('name')
    if not product_sku and details:
        product_sku = details.get('sku')
    if not customer_name and details:
        customer_name = details.get('name')

    return {
        'id': e['id'],
        'type': exc_type,
        'legacy_type': etype,
        'label': e.get('resolution'),
        'status': e['status'],
        'value_poisha': value,
        'value_taka': round(value / 100, 2),
        'order_id': oid,
        'product_id': pid,
        'courier': e.get('courier'),
        'settlement_row_id': e.get('settlement_row_id'),
        'order_ref': order_ref or f"ORD-{oid}" if oid else None,
        'customer_name': customer_name or 'Customer',
        'product_sku': product_sku,
        'order_total_taka': order_total_taka,
        'settled_total_taka': settled_total_taka,
        'age_days': age_days,
        'details': details,
        'raised_at': raised_at_val.isoformat() if isinstance(raised_at_val, datetime) else raised_at_val,
        'raised_by': e.get('raised_by'),
        'snoozed_until': e.get('snoozed_until'),
        'resolution': e.get('resolution'),
        'resolution_data': e.get('resolution_data'),
        'resolved_at': e.get('resolved_at').isoformat() if isinstance(e.get('resolved_at'), datetime) else e.get('resolved_at'),
        'resolved_by': e.get('resolved_by'),
        'actions': ACTIONS.get(exc_type, []),
    }


@router.get("")
def list_exception_queue(
    status: str = Query('open'),
    period: Optional[str] = Query(None),
    from_date: Optional[str] = Query(None, alias="from"),
    to_date: Optional[str] = Query(None, alias="to"),
    sort: str = Query('oldest'), # oldest | newest
    current: Dict[str, Any] = Depends(get_current_user),
):
    """
    GET /api/exceptions?status=open|resolved|all&from=&to=&sort=oldest|newest
    """
    m_id = current["merchantId"]
    if status not in ('open', 'resolved', 'all'):
        raise HTTPException(status_code=400, detail="status must be open, resolved or all")

    if period and not from_date and not to_date:
        t_d = today()
        if period == "this_month":
            from_date, to_date = month_start(t_d), t_d
        elif period in ("quarter", "this_quarter"):
            cur_year = int(t_d[:4])
            cur_month = int(t_d[5:7])
            q_start_m = ((cur_month - 1) // 3) * 3 + 1
            from_date, to_date = f"{cur_year}-{q_start_m:02d}-01", t_d
        elif period in ("year", "this_year"):
            from_date, to_date = f"{t_d[:4]}-01-01", t_d

    if status == 'all':
        sql = "SELECT * FROM exception_queue WHERE merchant_id = ?"
        params: List[Any] = [m_id]
    else:
        sql = "SELECT * FROM exception_queue WHERE merchant_id = ? AND status = ?"
        params = [m_id, status]
    if from_date:
        sql += " AND raised_at >= ?"
        params.append(f"{from_date}T00:00:00.000Z" if len(from_date) == 10 else from_date)
    if to_date:
        sql += " AND raised_at <= ?"
        params.append(f"{to_date}T23:59:59.999Z" if len(to_date) == 10 else to_date)
    
    if sort == 'oldest':
        sql += " ORDER BY raised_at ASC"
    else:
        sql += " ORDER BY raised_at DESC"
        
    rows = db_all(sql, *params)

    order_ids = list({r['order_id'] for r in rows if r.get('order_id')})
    product_ids = list({r['product_id'] for r in rows if r.get('product_id')})

    orders_map: Dict[int, Dict[str, Any]] = {}
    if order_ids:
        ph = ", ".join(["?"] * len(order_ids))
        for orow in db_all(
            f"SELECT id, external_id, customer_name, total, cod_amount FROM orders WHERE merchant_id = ? AND id IN ({ph})",
            m_id, *order_ids,
        ):
            orders_map[orow['id']] = orow

    products_map: Dict[int, Dict[str, Any]] = {}
    if product_ids:
        ph = ", ".join(["?"] * len(product_ids))
        for prow in db_all(
            f"SELECT id, sku, name FROM products WHERE merchant_id = ? AND id IN ({ph})",
            m_id, *product_ids,
        ):
            products_map[prow['id']] = prow

    context_refs = {
        'order_ids': order_ids,
        'product_ids': product_ids,
    }

    totals = unresolved_totals(m_id)
    items = [_serialize(e, orders_map=orders_map, products_map=products_map) for e in rows]
    
    oldest_days = max([item['age_days'] for item in items if item['status'] == 'open'] or [0])

    last_sync_time = None
    try:
        sync_row = db_all("SELECT last_sync_at FROM integration_connections WHERE merchant_id = ? ORDER BY id DESC LIMIT 1", m_id)
        if sync_row and sync_row[0].get('last_sync_at'):
            last_sync_time = sync_row[0]['last_sync_at']
    except Exception:
        last_sync_time = None

    return {
        'count': totals['count'],
        'total_unresolved_poisha': totals['total'],
        'total_unresolved_taka': round(totals['total'] / 100, 2),
        'oldest_days': oldest_days,
        'last_sync_time': last_sync_time,
        'unresolved_by_type': totals['by_type'],
        **context_refs,
        'items': items,
    }


@router.post("/scan")
def scan_merchant_exceptions(current: Dict[str, Any] = Depends(get_current_user)):
    """POST /api/exceptions/scan -> runs merchant discrepancy & parcel watchdog scan."""
    m_id = current["merchantId"]
    result = scan_merchant(m_id)
    totals = unresolved_totals(m_id)
    from app.api.dashboard import invalidate_dashboard_cache
    invalidate_dashboard_cache(m_id)
    return {"ok": True, "scanned": result, "count": totals.get("count", 0)}


@router.get("/{exception_id}")
def exception_detail(exception_id: int, current: Dict[str, Any] = Depends(get_current_user)):
    """
    GET /api/exceptions/{id} → the same shape as one list item, plus the full
    context payload in `details`.
    """
    m_id = current["merchantId"]
    try:
        e = get_exception(m_id, exception_id)
    except ValueError as err:
        raise HTTPException(status_code=404, detail=str(err))
    return _serialize(e)


@router.post("/{exception_id}/resolve")
def resolve_exception(
    exception_id: int,
    body: ResolveInput,
    current: Dict[str, Any] = Depends(get_current_user),
):
    """
    POST /api/exceptions/{id}/resolve

    Body per type:
      stuck_parcel:          {"action": "mark_lost" | "mark_delivered" | "keep_waiting"}
      missing_parcel:        {"action": "confirm_loss" | "file_claim"}
      short_settlement:      {"action": "partial_delivery",
                              "reason_code": "partial_delivery" | "delivery_discount" | "courier_short"}
      zero_settlement:       {"action": "confirm_free_delivery" | "confirm_exchange" |
                                          "courier_error" | "file_claim"}
      unsettled_cod:         {"action": "confirm_received" | "chase",
                              "cash_account_id": int?, "date": "YYYY-MM-DD"?}
      product_without_price: {"action": "add_purchase_price", "purchase_price": 350.00}  // taka
      unmatched_expense:     {"action": "assign_category", "head": "packaging"}
      duplicate_order:       {"action": "confirm_duplicate" | "confirm_genuine"}

    The accounting entry posts automatically; the exception is resolved in the same
    transaction; audit log + event are written.

    Response: {"ok": true, "status": "resolved", "exception_id": n, ...action extras}
    """
    m_id = current["merchantId"]
    actor = current["actor"]
    try:
        result = resolve(m_id, exception_id, body.action, body.model_dump(), actor)
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))
    from app.api.dashboard import invalidate_dashboard_cache
    invalidate_dashboard_cache(m_id)
    return {"ok": True, **result}


@router.post("/{exception_id}/snooze")
def snooze_exception(
    exception_id: int,
    body: SnoozeInput,
    current: Dict[str, Any] = Depends(get_current_user),
):
    """
    POST /api/exceptions/{id}/snooze     body: {"until": "YYYY-MM-DD"} or {"days": 7}
    Response: {"ok": true, "id": n, "snoozed_until": "YYYY-MM-DD", "status": "open"}
    """
    from app.db.session import update
    m_id = current["merchantId"]
    try:
        e = get_exception(m_id, exception_id)
    except ValueError as err:
        raise HTTPException(status_code=404, detail=str(err))
    if e['status'] != 'open':
        raise HTTPException(status_code=400, detail="exception already resolved")

    until = body.until
    if not until:
        until = add_days(today(), max(1, body.days or 7))
    update('exception_queue', exception_id, {'snoozed_until': until})

    from app.lib.audit import log_audit
    from app.lib.events import event_bus
    from app.api.dashboard import invalidate_dashboard_cache
    invalidate_dashboard_cache(m_id)
    event_bus.broadcast('exception_snoozed', {'exceptionId': exception_id, 'until': until}, m_id)
    log_audit(merchant_id=m_id, action="exception_snoozed", actor=current["actor"],
              entity="exception_queue", entity_id=exception_id,
              details={"snoozed_until": until})

    return {"ok": True, "id": exception_id, "snoozed_until": until, "status": "open"}
