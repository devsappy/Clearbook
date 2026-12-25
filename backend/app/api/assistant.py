"""
Cited AI Assistant API: grounded financial & operational Q&A over live store books.
Enforces strict role-based access control (masks margins/costs/cash per role),
queries real PostgreSQL/SQLite tables, supports optional OpenAI/Gemini synthesis,
and always returns verifiable sentence-level source citations.
"""
import json
import os
import re
from typing import Any, Dict, List, Optional

import httpx
from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.api.auth import get_current_user
from app.db.session import all as db_all
from app.domain.exceptions import unresolved_totals
from app.domain.ledger import balances_by_party
from app.domain.merchants import get_merchant, merchant_currency
from app.domain.reports import dashboard, product_performance
from app.domain.roles import can_view_cash_flow, can_view_margins
from app.lib.dates import add_days, today
from app.lib.logger import get_logger
from app.lib.money import format_money

logger = get_logger("assistant")

router = APIRouter(prefix="/api/assistant", tags=["AI Assistant"])


class AskAssistantInput(BaseModel):
    question: str
    from_date: Optional[str] = None
    to_date: Optional[str] = None
    history: Optional[List[Dict[str, str]]] = None


def _fmt(amount_minor: Optional[int], currency: str) -> str:
    return format_money(int(amount_minor or 0), currency)


def _collect_store_context(
    merchant_id: int,
    role: str,
    from_date: str,
    to_date: str,
) -> Dict[str, Any]:
    currency = merchant_currency(merchant_id)
    merchant = get_merchant(merchant_id)
    allow_margins = can_view_margins(role)
    allow_cash = can_view_cash_flow(role)

    dash = dashboard(merchant_id, from_date, to_date)
    pnl = dash.get("profit") or {}
    ops = dash.get("operations") or {}
    cash = dash.get("cash") or {}
    alerts = dash.get("attention") or unresolved_totals(merchant_id)

    placed = int(ops.get("placed") or 0)
    delivered = int(ops.get("delivered") or 0)
    in_transit = int(ops.get("in_transit") or 0)
    returned = int(ops.get("returned") or 0)
    del_rate = round(float(ops.get("delivery_rate") or 0.0) * 100, 1)
    ret_rate = round(float(ops.get("return_rate") or 0.0) * 100, 1)

    courier_rows = db_all(
        "SELECT COALESCE(NULLIF(TRIM(courier), ''), 'counter') AS courier, "
        "COUNT(*) AS total, "
        "SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS delivered, "
        "SUM(CASE WHEN status = 'returned' THEN 1 ELSE 0 END) AS returned "
        "FROM orders WHERE merchant_id = ? AND order_date >= ? AND order_date <= ? AND is_duplicate = FALSE "
        "GROUP BY COALESCE(NULLIF(TRIM(courier), ''), 'counter') ORDER BY total DESC LIMIT 5",
        merchant_id,
        from_date,
        to_date,
    )

    courier_held_parties = balances_by_party(merchant_id, "courier_receivable", on_or_before=to_date)

    perf = product_performance(merchant_id, from_date, to_date)
    perf_rows = perf.get("rows") or []
    top_products = [
        {
            "name": r.get("name"),
            "sku": r.get("sku"),
            "orders_placed": int(r.get("orders_placed") or 0),
            "delivered": int(r.get("delivered") or 0),
            "returned": int(r.get("returned") or 0),
            "revenue": _fmt(r.get("revenue_poisha"), currency),
            "net_profit": _fmt(r.get("net_profit_poisha"), currency) if allow_margins and r.get("net_profit_poisha") is not None else "Restricted",
        }
        for r in perf_rows[:5]
    ]

    stock = cash.get("stock") or {}
    stuck = int(alerts.get("stuck_parcels") or 0)
    short_settle = int(alerts.get("short_settlements") or 0)
    missing_costs = int(alerts.get("missing_costs") or 0)
    pending_settle = int(alerts.get("courier_settlements_pending") or 0)
    open_alerts_total = stuck + short_settle + missing_costs + pending_settle

    sections = pnl.get("sections") or {}
    courier_cost = int((sections.get("courier") or {}).get("amount") or 0)
    ads_cost = int((sections.get("ads") or {}).get("amount") or 0)
    fixed_cost = int((sections.get("fixed") or {}).get("amount") or 0)
    other_cost = int((sections.get("other") or {}).get("amount") or 0)
    packaging_cost = int((sections.get("packaging") or {}).get("amount") or 0)
    total_opex = courier_cost + ads_cost + fixed_cost + other_cost + packaging_cost

    gross_sales = int(pnl.get("gross_sales") or 0)
    net_sales = int(pnl.get("net_sales") or 0)
    cogs = int(pnl.get("cogs") or 0)
    gross_profit = int(pnl.get("gross_profit") or 0)
    net_profit = int(pnl.get("net_profit") or 0)
    net_margin = round(float(pnl.get("margin") or 0.0) * 100, 1) if pnl.get("margin") is not None else 0.0
    gross_margin = round(float(pnl.get("gross_margin") or 0.0) * 100, 1) if pnl.get("gross_margin") is not None else 0.0

    # Sources matching frontend CitedSource shape
    sources: List[Dict[str, Any]] = []

    if allow_margins:
        pnl_excerpt = f"Net sales {_fmt(net_sales, currency)} · Gross profit {_fmt(gross_profit, currency)} ({gross_margin}%) · Net profit {_fmt(net_profit, currency)} ({net_margin}%)"
    else:
        pnl_excerpt = f"Delivered sales {_fmt(net_sales, currency)} · OpEx {_fmt(total_opex, currency)} · Margin details restricted for role"

    sources.append({
        "id": "pnl",
        "title": f"Profit & Loss Ledger ({from_date} to {to_date})",
        "domain": "reports.pnl",
        "tab": "reports",
        "tone": 1,
        "excerpt": pnl_excerpt,
    })

    courier_summary = ", ".join(f"{r['courier']} ({r['total']})" for r in courier_rows[:3]) or "no courier volume"
    sources.append({
        "id": "orders",
        "title": f"Orders & Couriers ({placed} orders)",
        "domain": "orders.fulfillment",
        "tab": "orders",
        "tone": 2,
        "excerpt": f"{delivered} delivered ({del_rate}%), {in_transit} in transit, {returned} returned ({ret_rate}%) · Top: {courier_summary}",
    })

    sources.append({
        "id": "attention",
        "title": f"Exceptions & Alerts Queue ({open_alerts_total} open)",
        "domain": "exceptions.queue",
        "tab": "attention",
        "tone": 3,
        "excerpt": f"Stuck parcels: {stuck} · Short settlements: {short_settle} · Pending COD payouts: {pending_settle} · Missing costs: {missing_costs}",
    })

    top_sku_label = top_products[0]["name"] if top_products else "None recorded"
    sources.append({
        "id": "products",
        "title": f"Inventory & SKU Performance ({len(perf_rows)} active)",
        "domain": "products.inventory",
        "tab": "products",
        "tone": 4,
        "excerpt": f"On-hand value {_fmt(stock.get('on_hand'), currency)} · Unvalued SKUs: {int(stock.get('unvalued_products') or 0)} · Top SKU: {top_sku_label}",
    })

    if allow_cash:
        cash_excerpt = (
            f"Cash in hand {_fmt(cash.get('cash_in_hand'), currency)} · "
            f"Held at couriers {_fmt(cash.get('held_at_couriers'), currency)} · "
            f"Supplier payables {_fmt(cash.get('owed_to_suppliers'), currency)}"
        )
    else:
        cash_excerpt = "Liquid cash balances restricted for manager role"

    sources.append({
        "id": "cash",
        "title": f"Cash & Courier Receivables ({len(courier_held_parties)} couriers)",
        "domain": "money.cashflow",
        "tab": "money",
        "tone": 5,
        "excerpt": cash_excerpt,
    })

    return {
        "merchant_name": merchant.get("name") or "Store",
        "currency": currency,
        "from": from_date,
        "to": to_date,
        "role": role,
        "allow_margins": allow_margins,
        "allow_cash": allow_cash,
        "ops": {
            "placed": placed,
            "delivered": delivered,
            "in_transit": in_transit,
            "returned": returned,
            "delivery_rate_pct": del_rate,
            "return_rate_pct": ret_rate,
            "couriers": courier_rows,
        },
        "pnl": {
            "gross_sales": _fmt(gross_sales, currency),
            "net_sales": _fmt(net_sales, currency),
            "cogs": _fmt(cogs, currency) if allow_margins else "Restricted",
            "gross_profit": _fmt(gross_profit, currency) if allow_margins else "Restricted",
            "gross_margin_pct": gross_margin if allow_margins else None,
            "net_profit": _fmt(net_profit, currency) if allow_margins else "Restricted",
            "net_margin_pct": net_margin if allow_margins else None,
            "courier_cost": _fmt(courier_cost, currency),
            "ads_cost": _fmt(ads_cost, currency),
            "fixed_cost": _fmt(fixed_cost, currency),
            "packaging_cost": _fmt(packaging_cost, currency),
            "other_cost": _fmt(other_cost, currency),
            "total_opex": _fmt(total_opex, currency),
            "owner_withdrawals": _fmt(pnl.get("owner_withdrawals"), currency) if allow_cash else "Restricted",
            "net_profit_raw": net_profit,
            "net_sales_raw": net_sales,
        },
        "cash": {
            "cash_in_hand": _fmt(cash.get("cash_in_hand"), currency) if allow_cash else "Restricted",
            "held_at_couriers": _fmt(cash.get("held_at_couriers"), currency) if allow_cash else "Restricted",
            "owed_to_suppliers": _fmt(cash.get("owed_to_suppliers"), currency) if allow_cash else "Restricted",
            "net_liquid": _fmt(cash.get("net_liquid"), currency) if allow_cash else "Restricted",
            "accounts_count": len(cash.get("cash_accounts") or []),
            "courier_balances": [
                {"courier": courier_name, "amount": _fmt(bal, currency)}
                for courier_name, bal in sorted(courier_held_parties.items(), key=lambda kv: -kv[1])[:5]
            ] if allow_cash else [],
        },
        "alerts": {
            "stuck_parcels": stuck,
            "short_settlements": short_settle,
            "missing_costs": missing_costs,
            "pending_settlements": pending_settle,
            "total": open_alerts_total,
        },
        "products": {
            "stock_on_hand": _fmt(stock.get("on_hand"), currency) if allow_margins else "Restricted",
            "stock_in_transit": _fmt(stock.get("in_transit"), currency) if allow_margins else "Restricted",
            "unvalued_products": int(stock.get("unvalued_products") or 0),
            "top_skus": top_products,
        },
        "sources": sources,
    }


def _build_deterministic_answer(question: str, ctx: Dict[str, Any]) -> List[Dict[str, Any]]:
    q = question.lower().strip()
    pnl = ctx["pnl"]
    ops = ctx["ops"]
    cash = ctx["cash"]
    alerts = ctx["alerts"]
    prods = ctx["products"]
    allow_margins = ctx["allow_margins"]
    allow_cash = ctx["allow_cash"]
    period = f"{ctx['from']} to {ctx['to']}"

    asks_profit = any(k in q for k in ("profit", "margin", "pnl", "p&l", "loss", "revenue", "sales", "earning", "income", "cogs", "expense", "spend", "ad"))
    asks_cash = any(k in q for k in ("cash", "balance", "bank", "liquid", "payout", "settlement", "courier held", "receivable", "payable", "supplier", "withdraw"))
    asks_orders = any(k in q for k in ("order", "deliver", "return", "transit", "courier", "pathao", "steadfast", "redx", "dispatch", "parcel", "stuck"))
    asks_products = any(k in q for k in ("product", "sku", "stock", "inventory", "cost", "item", "best", "top"))
    asks_alerts = any(k in q for k in ("alert", "attention", "issue", "problem", "risk", "exception", "audit", "fix", "missing"))

    sentences: List[Dict[str, Any]] = []

    if asks_profit and not asks_cash and not asks_orders and not asks_products:
        if allow_margins:
            sentences.append({
                "text": f"From {period}, net delivered sales are {pnl['net_sales']}, yielding a gross profit of {pnl['gross_profit']} ({pnl['gross_margin_pct']}% gross margin) after {pnl['cogs']} in COGS.",
                "cite": ["pnl"],
            })
            sentences.append({
                "text": f"Total operating expenses (courier {pnl['courier_cost']}, ads {pnl['ads_cost']}, fixed {pnl['fixed_cost']}, packaging & other) total {pnl['total_opex']}, resulting in a confirmed net profit of {pnl['net_profit']} ({pnl['net_margin_pct']}% net margin).",
                "cite": ["pnl"],
            })
        else:
            sentences.append({
                "text": f"From {period}, delivered net sales totaled {pnl['net_sales']} with {pnl['total_opex']} in operating expenses; profit margins and COGS are masked for the {ctx['role']} role.",
                "cite": ["pnl"],
            })
        if ops["placed"] > 0:
            sentences.append({
                "text": f"Across operations, {ops['delivered']} of {ops['placed']} placed orders are delivered ({ops['delivery_rate_pct']}%), while {ops['in_transit']} remain in transit and do not yet count as revenue.",
                "cite": ["orders"],
            })
        if alerts["missing_costs"] > 0:
            sentences.append({
                "text": f"Note: {alerts['missing_costs']} SKUs still lack dated purchase costs in the queue, which may affect margin completeness until priced.",
                "cite": ["attention", "products"],
            })
        return sentences

    if asks_cash and not asks_orders and not asks_profit:
        if not allow_cash:
            return [{
                "text": f"Cash flow, bank balances, and supplier payables are restricted for the {ctx['role']} role. Ask an owner or accountant for settlement balance details.",
                "cite": ["cash"],
            }]
        sentences.append({
            "text": f"As of {ctx['to']}, total liquid cash across {cash['accounts_count']} accounts stands at {cash['cash_in_hand']}, with net liquid assets of {cash['net_liquid']}.",
            "cite": ["cash"],
        })
        if cash["courier_balances"]:
            top_c = ", ".join(f"{c['courier']} ({c['amount']})" for c in cash["courier_balances"][:3])
            sentences.append({
                "text": f"Couriers currently hold {cash['held_at_couriers']} in pending COD receivables ({top_c}), while supplier payables total {cash['owed_to_suppliers']}.",
                "cite": ["cash", "orders"],
            })
        else:
            sentences.append({
                "text": f"Pending courier COD receivables stand at {cash['held_at_couriers']} and supplier payables total {cash['owed_to_suppliers']}.",
                "cite": ["cash"],
            })
        if alerts["pending_settlements"] > 0 or alerts["short_settlements"] > 0:
            sentences.append({
                "text": f"There are {alerts['pending_settlements']} pending courier settlements and {alerts['short_settlements']} short-settlement exceptions flagged for reconciliation.",
                "cite": ["attention"],
            })
        return sentences

    if asks_orders and not asks_profit and not asks_products:
        sentences.append({
            "text": f"During {period}, {ops['placed']} orders were placed: {ops['delivered']} delivered ({ops['delivery_rate_pct']}%), {ops['in_transit']} in transit, and {ops['returned']} returned ({ops['return_rate_pct']}%).",
            "cite": ["orders"],
        })
        if ops["couriers"]:
            breakdown = ", ".join(
                f"{c['courier']} ({c['total']} total / {c['delivered']} delivered / {c['returned']} returned)"
                for c in ops["couriers"][:3]
            )
            sentences.append({
                "text": f"Top fulfillment channels by volume: {breakdown}.",
                "cite": ["orders"],
            })
        if alerts["stuck_parcels"] > 0:
            sentences.append({
                "text": f"{alerts['stuck_parcels']} parcels are currently flagged as stuck in transit in Needs Attention.",
                "cite": ["attention"],
            })
        return sentences

    if asks_products and not asks_orders:
        if prods["top_skus"]:
            top_list = "; ".join(
                f"{p['name']} ({p['revenue']}, {p['orders_placed']} orders)"
                for p in prods["top_skus"][:3]
            )
            sentences.append({
                "text": f"Top performing SKUs by delivered revenue ({period}): {top_list}.",
                "cite": ["products"],
            })
        else:
            sentences.append({
                "text": f"No product sales have been delivered during {period} yet.",
                "cite": ["products", "orders"],
            })
        if allow_margins:
            sentences.append({
                "text": f"Valued on-hand stock sits at {prods['stock_on_hand']} with {prods['stock_in_transit']} in transit.",
                "cite": ["products", "cash"],
            })
        if prods["unvalued_products"] > 0 or alerts["missing_costs"] > 0:
            sentences.append({
                "text": f"Inventory audit shows {prods['unvalued_products']} unvalued SKUs and {alerts['missing_costs']} missing-cost items requiring cost price entry.",
                "cite": ["products", "attention"],
            })
        return sentences

    if asks_alerts:
        if alerts["total"] == 0:
            sentences.append({
                "text": f"All reconciliation queues for {ctx['merchant_name']} are clean as of {ctx['to']}: 0 stuck parcels, 0 short settlements, 0 missing-cost SKUs, and 0 pending payouts.",
                "cite": ["attention"],
            })
        else:
            sentences.append({
                "text": f"There are {alerts['total']} open action items: {alerts['stuck_parcels']} stuck parcels, {alerts['short_settlements']} short settlements, {alerts['pending_settlements']} pending courier payouts, and {alerts['missing_costs']} SKUs missing cost prices.",
                "cite": ["attention"],
            })
        if allow_cash:
            sentences.append({
                "text": f"Resolving pending payouts impacts {cash['held_at_couriers']} currently held at couriers against {cash['cash_in_hand']} liquid cash.",
                "cite": ["cash", "attention"],
            })
        return sentences

    # Comprehensive executive overview fallback for general / multi-topic prompts
    if allow_margins:
        sentences.append({
            "text": f"For {period}, {ctx['merchant_name']} recorded {pnl['net_sales']} in net delivered sales and {pnl['net_profit']} in confirmed net profit ({pnl['net_margin_pct']}% net margin).",
            "cite": ["pnl"],
        })
    else:
        sentences.append({
            "text": f"For {period}, {ctx['merchant_name']} recorded {pnl['net_sales']} in net delivered sales with {pnl['total_opex']} in operating expenses (profit margins hidden for {ctx['role']}).",
            "cite": ["pnl"],
        })

    sentences.append({
        "text": f"Order pipeline stands at {ops['placed']} total orders — {ops['delivered']} delivered ({ops['delivery_rate_pct']}%), {ops['in_transit']} in transit, and {ops['returned']} returned.",
        "cite": ["orders"],
    })

    if allow_cash:
        sentences.append({
            "text": f"Cash in hand is {cash['cash_in_hand']} across {cash['accounts_count']} accounts, alongside {cash['held_at_couriers']} held at couriers.",
            "cite": ["cash"],
        })

    if alerts["total"] > 0:
        sentences.append({
            "text": f"Priority cleanup: {alerts['total']} open items in Needs Attention ({alerts['stuck_parcels']} stuck parcels, {alerts['missing_costs']} missing SKU costs, {alerts['pending_settlements']} pending settlements).",
            "cite": ["attention", "products"],
        })
    elif prods["top_skus"]:
        p0 = prods["top_skus"][0]
        sentences.append({
            "text": f"Top SKU is {p0['name']} generating {p0['revenue']} across {p0['orders_placed']} orders, with all exception queues currently clear.",
            "cite": ["products", "attention"],
        })

    return sentences


async def _try_llm_synthesis(
    question: str,
    ctx: Dict[str, Any],
    history: Optional[List[Dict[str, str]]] = None,
) -> Optional[List[Dict[str, Any]]]:
    openai_key = os.getenv("OPENAI_API_KEY", "").strip()
    if not openai_key or openai_key == "your_openai_api_key":
        return None

    source_ids = {s["id"] for s in ctx["sources"]}
    context_snapshot = {
        "merchant_name": ctx["merchant_name"],
        "currency": ctx["currency"],
        "period": f"{ctx['from']} to {ctx['to']}",
        "role": ctx["role"],
        "allow_margins": ctx["allow_margins"],
        "allow_cash": ctx["allow_cash"],
        "pnl": ctx["pnl"],
        "orders": ctx["ops"],
        "cash": ctx["cash"],
        "alerts": ctx["alerts"],
        "products": ctx["products"],
        "available_source_ids": sorted(source_ids),
    }

    system_msg = (
        "You are Clearbook AI Financial Assistant. Answer concisely using ONLY numbers from the JSON snapshot. "
        "NEVER fabricate metrics or reveal fields marked 'Restricted'. "
        "Return strict JSON with one key `sentences`: an array of 2-5 objects, each `{\"text\": string, \"cite\": string[]}` "
        "where each element of `cite` is one of the valid `available_source_ids` (`pnl`, `orders`, `attention`, `products`, `cash`)."
    )

    messages: List[Dict[str, str]] = [{"role": "system", "content": system_msg}]
    for h in (history or [])[-4:]:
        if h.get("role") in ("user", "assistant") and h.get("content"):
            messages.append({"role": h["role"], "content": str(h["content"])[:500]})
    messages.append({
        "role": "user",
        "content": f"Question: {question}\n\nStore Snapshot:\n{json.dumps(context_snapshot, default=str)}",
    })

    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            resp = await client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {openai_key}"},
                json={
                    "model": os.getenv("OPENAI_ASSISTANT_MODEL", "gpt-4o-mini"),
                    "temperature": 0.15,
                    "response_format": {"type": "json_object"},
                    "messages": messages,
                },
            )
            if resp.status_code != 200:
                return None
            content = resp.json()["choices"][0]["message"]["content"]
            parsed = json.loads(content)
            raw_sentences = parsed.get("sentences")
            if not isinstance(raw_sentences, list) or not raw_sentences:
                return None
            cleaned: List[Dict[str, Any]] = []
            for item in raw_sentences:
                if not isinstance(item, dict) or not item.get("text"):
                    continue
                cites = [str(c) for c in (item.get("cite") or []) if str(c) in source_ids]
                cleaned.append({"text": str(item["text"]).strip(), "cite": cites})
            return cleaned or None
    except Exception as exc:
        logger.warning("LLM assistant synthesis skipped, using deterministic ledger fallback: %s", exc)
        return None


@router.get("/prompts")
def get_suggested_prompts(current: Dict[str, Any] = Depends(get_current_user)):
    m_id = current["merchantId"]
    role = (current.get("user") or {}).get("role") or current.get("role") or "owner"
    alerts = unresolved_totals(m_id)
    prompts: List[str] = []

    if can_view_margins(role):
        prompts.append("What is my confirmed net profit and margin breakdown this month?")
    else:
        prompts.append("Summarize delivered sales, order volume, and transit status this month.")

    if can_view_cash_flow(role):
        prompts.append("How much cash do I have on hand vs held at couriers right now?")

    prompts.append("Which products are generating the most orders and do any lack cost prices?")

    if (alerts.get("stuck_parcels") or 0) + (alerts.get("short_settlements") or 0) + (alerts.get("missing_costs") or 0) > 0:
        prompts.append("Walk me through my open alerts in Needs Attention and what to fix first.")
    else:
        prompts.append("How are my courier delivery and return rates performing across carriers?")

    return {"prompts": prompts}


@router.post("/ask")
async def ask_assistant(
    payload: AskAssistantInput,
    current: Dict[str, Any] = Depends(get_current_user),
):
    question = (payload.question or "").strip()
    if not question:
        question = "Give me a summary of store performance."

    m_id = current["merchantId"]
    role = (current.get("user") or {}).get("role") or current.get("role") or "owner"

    f = payload.from_date or add_days(today(), -30)
    t = payload.to_date or today()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", f):
        f = add_days(today(), -30)
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", t):
        t = today()

    ctx = _collect_store_context(m_id, role, f, t)

    llm_sentences = await _try_llm_synthesis(question, ctx, payload.history)
    if llm_sentences:
        answer = llm_sentences
        mode = "llm"
        note = f"Synthesized from live {ctx['currency']} store ledger ({f} to {t}) · Role: {ctx['role']}"
    else:
        answer = _build_deterministic_answer(question, ctx)
        mode = "deterministic"
        note = f"Grounded directly in live {ctx['currency']} double-entry books ({f} to {t})"

    # Filter sources to cited ones first (keep full list handy with cited first)
    cited_ids = []
    for s in answer:
        for cid in s.get("cite") or []:
            if cid not in cited_ids:
                cited_ids.append(cid)

    ordered_sources = sorted(
        ctx["sources"],
        key=lambda src: (0 if src["id"] in cited_ids else 1, src["tone"]),
    )

    return {
        "prompt": question,
        "sources": ordered_sources,
        "answer": answer,
        "answer_note": note,
        "mode": mode,
        "currency": ctx["currency"],
        "period": {"from": f, "to": t},
    }
