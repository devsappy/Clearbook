"""
Financial & Operational Reporting engine.
P&L reads from the double-entry ledger only (Revenue recognised on delivery).
Profit and cash are computed separately and never added together.
"""
from datetime import datetime
from typing import Dict, Any, List, Optional
from app.db.session import one, all
from app.domain.accounts import ACCOUNTS, PL_SECTIONS, accounts_in_section
from app.domain.ledger import balance, balances_by_party
from app.domain.exceptions import unresolved_totals
from app.domain.products import cost_at
from app.lib.dates import today, month_start, add_days
from app.lib.money import format_taka_bn, format_money, currency_symbol

def account_totals(merchant_id: int, from_date: str, to_date: str) -> Dict[str, int]:
    rows = all(
        "SELECT account, SUM(amount) AS s FROM journal_lines WHERE merchant_id = ? AND entry_date >= ? AND entry_date <= ? GROUP BY account",
        merchant_id, from_date, to_date
    )
    return {r['account']: int(r['s']) for r in rows}

def profit_and_loss(merchant_id: int, from_date: str, to_date: str) -> Dict[str, Any]:
    t = account_totals(merchant_id, from_date, to_date)
    sections = {}
    for sec in PL_SECTIONS:
        lines = []
        for acct in accounts_in_section(sec['key']):
            amt = sec['sign'] * t.get(acct, 0)
            lines.append({'account': acct, 'label': ACCOUNTS[acct]['label'], 'amount': amt})
        sections[sec['key']] = {
            'label': sec['label'],
            'amount': sum(l['amount'] for l in lines),
            'lines': lines
        }

    gross = sections['gross_sales']['amount']
    net_sales = gross - sections['returns']['amount'] - sections['held']['amount']
    cogs = sections['cogs']['amount']
    gross_profit = net_sales - cogs
    net_profit = (
        gross_profit
        - sections['courier']['amount']
        - sections['ads']['amount']
        - sections['packaging']['amount']
        - sections['fixed']['amount']
        - sections['other']['amount']
    )

    return {
        'from': from_date,
        'to': to_date,
        'sections': sections,
        'gross_sales': gross,
        'net_sales': net_sales,
        'cogs': cogs,
        'gross_profit': gross_profit,
        'net_profit': net_profit,
        'margin': (net_profit / net_sales) if net_sales else None,
        'gross_margin': (gross_profit / net_sales) if net_sales else None,
        'owner_withdrawals': t.get('owner_drawings', 0),
    }

def stock_value(merchant_id: int, as_of: str) -> Dict[str, Any]:
    rows = all(
        "SELECT p.id, p.name, "
        "COALESCE((SELECT SUM(qty) FROM stock_movements s WHERE s.product_id = p.id AND s.movement_date <= ?), 0) AS on_hand, "
        "COALESCE((SELECT SUM(i.qty) FROM order_items i JOIN orders o ON o.id = i.order_id WHERE i.product_id = p.id AND o.status = 'in_transit' AND o.is_duplicate = FALSE), 0) AS in_transit "
        "FROM products p WHERE p.merchant_id = ?",
        as_of, merchant_id
    )
    # Single-roundtrip price prefetch (exact match for cost_at semantics: latest <= as_of, else earliest)
    price_rows = all(
        "SELECT product_id, purchase_price, effective_from "
        "FROM product_price_history "
        "WHERE merchant_id = ? "
        "ORDER BY product_id, effective_from ASC, id ASC",
        merchant_id
    )
    price_by_prod: Dict[int, int] = {}
    earliest_by_prod: Dict[int, int] = {}
    for pr in price_rows:
        pid = pr['product_id']
        if pid not in earliest_by_prod:
            earliest_by_prod[pid] = pr['purchase_price']
        if str(pr.get('effective_from') or '') <= as_of:
            price_by_prod[pid] = pr['purchase_price']

    on_hand = 0
    in_transit = 0
    unvalued_prods = 0
    unvalued_units = 0

    for r in rows:
        qty = max(0, int(r['on_hand']))
        transit = int(r['in_transit'])
        if not qty and not transit:
            continue
        pid = r['id']
        price = price_by_prod[pid] if pid in price_by_prod else earliest_by_prod.get(pid)
        if price is None:
            unvalued_prods += 1
            unvalued_units += qty + transit
            continue

        on_hand += qty * price
        in_transit += transit * price

    return {
        'total': on_hand + in_transit,
        'on_hand': on_hand,
        'in_transit': in_transit,
        'unvalued_products': unvalued_prods,
        'unvalued_units': unvalued_units,
    }

def cash_position(merchant_id: int, as_of: str) -> Dict[str, Any]:
    accounts = all("SELECT * FROM cash_accounts WHERE merchant_id = ?", merchant_id)
    # Batched balance aggregation in 1 query across all accounts
    bal_rows = all(
        """
        SELECT account, party, COALESCE(SUM(amount), 0) AS b
        FROM journal_lines
        WHERE merchant_id = ? AND entry_date <= ?
          AND account IN ('cash', 'courier_receivable', 'courier_claims', 'supplier_payable')
        GROUP BY account, party
        """,
        merchant_id, as_of
    )
    cash_by_party = {str(r['party']): int(r['b']) for r in bal_rows if r['account'] == 'cash' and r['party']}
    cash_no_party = sum(int(r['b']) for r in bal_rows if r['account'] == 'cash' and not r['party'])

    couriers_held = sum(int(r['b']) for r in bal_rows if r['account'] == 'courier_receivable')
    courier_claims = sum(int(r['b']) for r in bal_rows if r['account'] == 'courier_claims')
    supplier_payables = sum(int(r['b']) for r in bal_rows if r['account'] == 'supplier_payable')

    cash_accts = []
    for a in accounts:
        b = cash_by_party.get(str(a['id']), 0)
        if len(accounts) == 1 and cash_no_party and not b:
            b += cash_no_party
        cash_accts.append({
            'id': a['id'],
            'name': a['name'],
            'kind': a['kind'],
            'balance': b
        })

    cash_total = sum(a['balance'] for a in cash_accts) or cash_no_party
    stock = stock_value(merchant_id, as_of)

    return {
        'as_of': as_of,
        'cash_in_hand': cash_total,
        'cash_accounts': cash_accts,
        'held_at_couriers': couriers_held,
        'claims_against_couriers': courier_claims,
        'owed_to_suppliers': -supplier_payables,
        'stock': stock,
        'net_liquid': cash_total + couriers_held + supplier_payables,
    }

def dashboard(merchant_id: int, from_date: str, to_date: str) -> Dict[str, Any]:
    pnl = profit_and_loss(merchant_id, from_date, to_date)
    cash = cash_position(merchant_id, to_date)
    attention = unresolved_totals(merchant_id)

    # Operations metrics
    orders_row = one(
        "SELECT COUNT(*) AS placed, "
        "COALESCE(SUM(CASE WHEN status = 'in_transit' THEN 1 ELSE 0 END), 0) AS in_transit, "
        "COALESCE(SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END), 0) AS delivered, "
        "COALESCE(SUM(CASE WHEN status = 'returned' THEN 1 ELSE 0 END), 0) AS returned "
        "FROM orders WHERE merchant_id = ? AND order_date >= ? AND order_date <= ? AND is_duplicate = FALSE",
        merchant_id, from_date, to_date
    )

    placed = int(orders_row['placed']) if orders_row else 0
    delivered = int(orders_row['delivered']) if orders_row else 0
    returned = int(orders_row['returned']) if orders_row else 0
    in_transit = int(orders_row['in_transit']) if orders_row else 0
    delivery_rate = (delivered / placed) if placed > 0 else None
    return_rate = (returned / placed) if placed > 0 else None

    # Today's profit
    today_pnl = profit_and_loss(merchant_id, today(), today())

    return {
        'profit': pnl,
        'today_profit': today_pnl['net_profit'],
        'cash': cash,
        'attention': attention,
        'operations': {
            'placed': placed,
            'in_transit': in_transit,
            'delivered': delivered,
            'returned': returned,
            'delivery_rate': delivery_rate,
            'return_rate': return_rate,
        }
    }

def product_performance(merchant_id: int, from_date: str, to_date: str) -> Dict[str, Any]:
    """
    One row per product that had orders in the period. Revenue counts delivered
    value only, COGS at the delivery-date cost, courier charges apportioned across
    the products in each order. Ad spend cannot be attributed to products (no
    campaign→product mapping in the schema), so it stays blank per row and is
    reported once at the top level as unattributed_ad_spend_total.
    """
    from app.domain.products import cost_at

    rows = all(
        "SELECT i.product_id, p.name, p.sku, o.id AS order_id, o.status, o.total, "
        "o.is_duplicate, o.order_date, o.delivered_date, i.qty, i.unit_price, i.line_total "
        "FROM orders o JOIN order_items i ON i.order_id = o.id JOIN products p ON p.id = i.product_id "
        "WHERE o.merchant_id = ? AND o.order_date >= ? AND o.order_date <= ? AND o.is_duplicate = FALSE",
        merchant_id, from_date, to_date
    )

    prods: Dict[int, Dict[str, Any]] = {}
    for r in rows:
        pid = r['product_id']
        pr = prods.setdefault(pid, {
            'product_id': pid, 'name': r['name'], 'sku': r['sku'],
            '_orders': set(), '_delivered': set(), '_returned': set(),
        })
        pr['_orders'].add(r['order_id'])
        if r['status'] == 'delivered':
            pr['_delivered'].add(r['order_id'])
        elif r['status'] == 'returned':
            pr['_returned'].add(r['order_id'])

    # Delivered value per product (delivered_date inside the window)
    value_rows = all(
        "SELECT i.product_id, COALESCE(SUM(i.line_total), 0) AS v "
        "FROM orders o JOIN order_items i ON i.order_id = o.id "
        "WHERE o.merchant_id = ? AND o.status = 'delivered' AND o.is_duplicate = FALSE "
        "AND o.delivered_date >= ? AND o.delivered_date <= ? "
        "GROUP BY i.product_id",
        merchant_id, from_date, to_date
    )
    revenue_by_pid = {r['product_id']: int(r['v']) for r in value_rows}

    # COGS and courier charges straight from the ledger (delivered postings)
    cogs_rows = all(
        "SELECT l.product_id, COALESCE(SUM(l.amount), 0) AS s "
        "FROM journal_lines l JOIN journals j ON j.id = l.journal_id "
        "WHERE l.merchant_id = ? AND l.account = 'cogs' AND l.entry_date >= ? AND l.entry_date <= ? "
        "GROUP BY l.product_id",
        merchant_id, from_date, to_date
    )
    cogs_by_pid = {r['product_id']: int(r['s']) for r in cogs_rows}

    fee_rows = all(
        "SELECT j.order_id, COALESCE(SUM(l.amount), 0) AS s "
        "FROM journals j JOIN journal_lines l ON l.journal_id = j.id "
        "WHERE j.merchant_id = ? AND l.account IN ('courier_delivery','courier_cod_fee','courier_return_fee') "
        "AND l.entry_date >= ? AND l.entry_date <= ? AND j.order_id IS NOT NULL "
        "GROUP BY j.order_id",
        merchant_id, from_date, to_date
    )
    fees_by_order = {r['order_id']: int(r['s']) for r in fee_rows}

    # Apportion per-order courier fees across products by line value
    line_rows = all(
        "SELECT i.order_id, i.product_id, i.line_total FROM order_items i "
        "JOIN orders o ON o.id = i.order_id WHERE o.merchant_id = ? AND o.is_duplicate = FALSE",
        merchant_id
    )
    courier_share: Dict[int, int] = {}
    fee_orders: Dict[int, List[Dict[str, Any]]] = {}
    for lr in line_rows:
        if lr['order_id'] in fees_by_order:
            fee_orders.setdefault(lr['order_id'], []).append(lr)
    for order_id, lines in fee_orders.items():
        total_fee = fees_by_order[order_id]
        total_val = sum(l['line_total'] for l in lines) or 1
        allocated = 0
        for l in lines:
            share = int(total_fee * l['line_total'] // total_val)
            courier_share[l['product_id']] = courier_share.get(l['product_id'], 0) + share
            allocated += share
        biggest = max(lines, key=lambda l: l['line_total'])
        courier_share[biggest['product_id']] += total_fee - allocated

    ad_total = all(
        "SELECT COALESCE(SUM(amount), 0) AS s FROM journal_lines "
        "WHERE merchant_id = ? AND account = 'ad_spend' AND entry_date >= ? AND entry_date <= ?",
        merchant_id, from_date, to_date
    )
    unattributed_ads = int(ad_total[0]['s']) if ad_total else 0

    items = []
    for pid, pr in prods.items():
        placed = len(pr['_orders'])
        delivered = len(pr['_delivered'])
        returned = len(pr['_returned'])
        revenue = revenue_by_pid.get(pid, 0)
        cogs = cogs_by_pid.get(pid, 0)
        gross_profit = revenue - cogs
        courier_cost = courier_share.get(pid, 0)
        # Ad spend has no product attribution yet — left blank per spec.
        ad_spend = None
        net_profit = gross_profit - courier_cost
        net_margin = (net_profit / revenue) if revenue else None
        items.append({
            'product_id': pid,
            'name': pr['name'],
            'sku': pr['sku'],
            'orders_placed': placed,
            'delivered': delivered,
            'returned': returned,
            'delivered_pct': round(delivered / placed, 3) if placed else None,
            'returned_pct': round(returned / placed, 3) if placed else None,
            'revenue_poisha': revenue,
            'cogs_poisha': cogs,
            'gross_profit_poisha': gross_profit,
            'ad_spend_poisha': ad_spend,
            'courier_cost_poisha': courier_cost,
            'net_profit_poisha': net_profit,
            'net_margin': round(net_margin, 3) if net_margin is not None else None,
        })

    items.sort(key=lambda r: r['net_profit_poisha'], reverse=True)
    return {
        'from': from_date,
        'to': to_date,
        'unattributed_ad_spend_poisha': unattributed_ads,
        'rows': items,
    }


def drilldown(merchant_id: int, metric: str, from_date: str, to_date: str) -> Dict[str, Any]:
    """Trace every number to underlying double-entry journal rows (Non-negotiable rule 10)."""
    sql = (
        "SELECT l.id AS line_id, l.entry_date, l.account, l.party, l.amount, "
        "j.id AS journal_id, j.kind, j.memo, j.source, j.created_by, j.order_id, j.product_id "
        "FROM journal_lines l JOIN journals j ON j.id = l.journal_id "
        "WHERE l.merchant_id = ? AND l.entry_date >= ? AND l.entry_date <= ?"
    )
    params = [merchant_id, from_date, to_date]

    if metric == 'net_profit':
        # Sum of revenue (negative) and expenses (positive)
        sql += " AND l.account IN ('sales', 'sales_returns', 'cogs', 'courier_delivery', 'courier_cod_fee', 'courier_return_fee', 'courier_recovery', 'ad_spend', 'packaging', 'salary', 'rent', 'utilities', 'software', 'transport', 'stock_loss', 'bad_debt', 'other_expense')"
    elif metric.startswith('section:'):
        sec_key = metric.split(':')[1]
        accts = accounts_in_section(sec_key)
        placeholders = ", ".join(["?"] * len(accts))
        sql += f" AND l.account IN ({placeholders})"
        params.extend(accts)
    elif metric == 'gross_profit':
        sql += " AND l.account IN ('sales', 'sales_returns', 'cogs')"

    sql += " ORDER BY l.entry_date DESC, l.id DESC"
    rows = all(sql, *params)
    total = sum(r['amount'] for r in rows)
    return {'metric': metric, 'total': total, 'rows': rows}


def daily_summary_text(merchant_id: int, for_date: Optional[str] = None, conn=None, hide_margins: bool = False) -> str:
    from app.lib.dates import add_days
    d = for_date or today()
    y = add_days(d, -1)
    pnl = profit_and_loss(merchant_id, y, y)
    row = one(
        "SELECT COUNT(*) AS tot, "
        "COALESCE(SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END), 0) AS del, "
        "COALESCE(SUM(CASE WHEN status = 'returned' THEN 1 ELSE 0 END), 0) AS ret "
        "FROM orders WHERE merchant_id = ? AND order_date = ? AND is_duplicate = FALSE",
        merchant_id, y
    )
    delivered = int(row['del']) if row and 'del' in row else 0
    returned = int(row['ret']) if row and 'ret' in row else 0
    placed = int(row['tot']) if row and 'tot' in row else 0
    rr = (returned / placed) if placed else 0
    exc = 0
    try:
        from app.domain.exceptions import unresolved_totals
        exc = unresolved_totals(merchant_id).get('total', 0)
    except Exception:
        pass
    rev = format_taka_bn(pnl['gross_sales'])
    net = "Restricted" if hide_margins else format_taka_bn(pnl['net_profit'])
    text = (
        f"Daily Summary {y}:\n"
        f"Delivered: {delivered}\n"
        f"Revenue: {rev}\n"
        f"Net Profit: {net}\n"
        f"Return rate: {rr * 100:.1f}%\n"
        f"Unresolved exceptions: {exc}"
    )
    return text


def cash_flow_statement(merchant_id: int, from_date: str, to_date: str) -> Dict[str, Any]:
    """
    Computes double-entry cash flow statement from ledger journals on account = 'cash'.
    """
    # 1. Opening Cash
    open_row = one(
        "SELECT COALESCE(SUM(amount), 0) AS s FROM journal_lines WHERE merchant_id = ? AND account = 'cash' AND entry_date < ?",
        merchant_id, from_date
    )
    opening_poisha = int(open_row['s']) if open_row else 0

    # 2. Inflows & Outflows in period
    lines = all(
        """
        SELECT j.kind, j.source, j.memo, l.party, l.amount
        FROM journal_lines l
        JOIN journals j ON j.id = l.journal_id
        WHERE l.merchant_id = ? AND l.account = 'cash'
          AND l.entry_date >= ? AND l.entry_date <= ?
        """,
        merchant_id, from_date, to_date
    )

    inflow_buckets = {'courier_settlement': 0, 'pos_sale': 0, 'owner_capital': 0, 'other_inflow': 0}
    outflow_buckets = {'supplier_payment': 0, 'ad_spend': 0, 'packaging': 0, 'salary': 0, 'rent': 0, 'utilities': 0, 'owner_withdrawal': 0, 'other_expense': 0}

    for l in lines:
        amt = int(l['amount'])
        k = l['kind']
        if amt > 0:
            if k in ('settlement', 'courier_settlement'):
                inflow_buckets['courier_settlement'] += amt
            elif k in ('pos_sale', 'sale'):
                inflow_buckets['pos_sale'] += amt
            elif k in ('owner_capital', 'capital'):
                inflow_buckets['owner_capital'] += amt
            else:
                inflow_buckets['other_inflow'] += amt
        elif amt < 0:
            abs_amt = -amt
            if k in ('supplier_payment', 'purchase'):
                outflow_buckets['supplier_payment'] += abs_amt
            elif k == 'ad_spend':
                outflow_buckets['ad_spend'] += abs_amt
            elif k in ('owner_withdrawal', 'withdrawal'):
                outflow_buckets['owner_withdrawal'] += abs_amt
            elif k in ('expense', 'other_expense'):
                memo = (l.get('memo') or '').lower()
                if 'packaging' in memo:
                    outflow_buckets['packaging'] += abs_amt
                elif 'rent' in memo:
                    outflow_buckets['rent'] += abs_amt
                elif 'salary' in memo:
                    outflow_buckets['salary'] += abs_amt
                elif 'utilities' in memo or 'internet' in memo:
                    outflow_buckets['utilities'] += abs_amt
                else:
                    outflow_buckets['other_expense'] += abs_amt
            elif k in outflow_buckets:
                outflow_buckets[k] += abs_amt
            else:
                outflow_buckets['other_expense'] += abs_amt

    # Deduct opening-balance and delivery-leg entries within the window from operating inflows
    open_lines = all(
        """
        SELECT COALESCE(SUM(l.amount), 0) AS s
        FROM journal_lines l
        JOIN journals j ON j.id = l.journal_id
        WHERE l.merchant_id = ? AND l.account = 'cash'
          AND j.kind IN ('opening_balance', 'opening')
          AND l.entry_date >= ? AND l.entry_date <= ?
        """,
        merchant_id, from_date, to_date
    )
    open_in_period = int(open_lines[0]['s']) if open_lines else 0

    delivery_lines = all(
        """
        SELECT COALESCE(SUM(l.amount), 0) AS s
        FROM journal_lines l
        JOIN journals j ON j.id = l.journal_id
        WHERE l.merchant_id = ? AND l.account = 'cash'
          AND j.kind = 'delivery'
          AND l.entry_date >= ? AND l.entry_date <= ?
        """,
        merchant_id, from_date, to_date
    )
    delivery_in_period = int(delivery_lines[0]['s']) if delivery_lines else 0

    deduct_from_inflows = open_in_period + delivery_in_period
    if open_in_period > 0:
        opening_poisha += open_in_period
    if deduct_from_inflows > 0 and inflow_buckets['other_inflow'] > 0:
        inflow_buckets['other_inflow'] = max(0, inflow_buckets['other_inflow'] - deduct_from_inflows)

    total_in = sum(inflow_buckets.values())
    total_out = sum(outflow_buckets.values())
    net_change = total_in - total_out
    closing_poisha = opening_poisha + net_change

    # Cash accounts breakdown
    accounts = all("SELECT * FROM cash_accounts WHERE merchant_id = ?", merchant_id)
    acct_breakdown = []
    for a in accounts:
        acct_id_str = str(a['id'])
        o_row = one(
            "SELECT COALESCE(SUM(amount), 0) AS s FROM journal_lines WHERE merchant_id = ? AND account = 'cash' AND party = ? AND entry_date < ?",
            merchant_id, acct_id_str, from_date
        )
        c_row = one(
            "SELECT COALESCE(SUM(amount), 0) AS s FROM journal_lines WHERE merchant_id = ? AND account = 'cash' AND party = ? AND entry_date >= ? AND entry_date <= ?",
            merchant_id, acct_id_str, from_date, to_date
        )
        op = int(o_row['s']) if o_row else 0
        ch = int(c_row['s']) if c_row else 0
        acct_breakdown.append({
            'id': a['id'],
            'name': a['name'],
            'kind': a['kind'],
            'opening_poisha': op,
            'opening_taka': op / 100.0,
            'change_poisha': ch,
            'change_taka': ch / 100.0,
            'closing_poisha': op + ch,
            'closing_taka': (op + ch) / 100.0,
        })

    return {
        'from_date': from_date,
        'to_date': to_date,
        'opening_cash_poisha': opening_poisha,
        'opening_cash_taka': opening_poisha / 100.0,
        'inflows': [{'category': k, 'label': k.replace('_', ' ').capitalize(), 'amount_poisha': v, 'amount_taka': v / 100.0} for k, v in inflow_buckets.items() if v > 0],
        'total_inflows_poisha': total_in,
        'total_inflows_taka': total_in / 100.0,
        'outflows': [{'category': k, 'label': k.replace('_', ' ').capitalize(), 'amount_poisha': v, 'amount_taka': v / 100.0} for k, v in outflow_buckets.items() if v > 0],
        'total_outflows_poisha': total_out,
        'total_outflows_taka': total_out / 100.0,
        'net_cash_change_poisha': net_change,
        'net_cash_change_taka': net_change / 100.0,
        'closing_cash_poisha': closing_poisha,
        'closing_cash_taka': closing_poisha / 100.0,
        'accounts_breakdown': acct_breakdown
    }


def analytics_bento(merchant_id: int, from_date: str, to_date: str, currency: str = "USD") -> Dict[str, Any]:
    """
    Computes live 4-card Analytics Bento telemetry strictly from merchant orders and products:
    1) Revenue curve & average order value
    2) Hourly order activity (Online / Web vs POS & Chat) across current and prior 7-day weeks
    3) Product / category treemap across Weekly / Monthly / Yearly windows + channel breakdown
    4) 12-month seasonality radar across current and prior calendar year
    """
    from datetime import timedelta

    def _dt(s: str) -> datetime:
        return datetime.strptime(s[:10], "%Y-%m-%d")

    def _pct_str(cur_v: int, prev_v: int) -> str:
        if prev_v > 0:
            pct = ((cur_v - prev_v) / prev_v) * 100.0
            return f"{pct:.1f}%"
        return "100.0%" if cur_v > 0 else "0.0%"

    d_from = _dt(from_date)
    d_to = _dt(to_date)
    if d_to < d_from:
        d_from, d_to = d_to, d_from
    span_days = max(1, (d_to - d_from).days + 1)
    prev_to = add_days(from_date, -1)
    prev_from = add_days(from_date, -span_days)

    # 1. Revenue trend & period delta
    rev_rows = all(
        "SELECT COALESCE(delivered_date, order_date) AS d, COALESCE(total, 0) AS total "
        "FROM orders WHERE merchant_id = ? AND status = 'delivered' AND is_duplicate = FALSE "
        "AND COALESCE(delivered_date, order_date) >= ? AND COALESCE(delivered_date, order_date) <= ?",
        merchant_id, prev_from, to_date,
    )
    by_day: Dict[str, int] = {}
    cur_rev_minor = 0
    cur_ord_cnt = 0
    prev_rev_minor = 0
    for r in rev_rows:
        d_str = str(r.get("d") or "")[:10]
        amt = int(r.get("total") or 0)
        if d_str >= from_date:
            cur_rev_minor += amt
            cur_ord_cnt += 1
            by_day[d_str] = by_day.get(d_str, 0) + amt
        else:
            prev_rev_minor += amt

    all_days = [(d_from + timedelta(days=i)).strftime("%Y-%m-%d") for i in range(span_days)]
    if len(all_days) == 1:
        single_day = all_days[0]
        series = [
            {"label": prev_to, "value": round(prev_rev_minor / 100)},
            {"label": datetime.strptime(single_day, "%Y-%m-%d").strftime("%b %d"), "value": round(by_day.get(single_day, 0) / 100)},
        ]
    elif len(all_days) <= 45:
        series = [
            {
                "label": datetime.strptime(d_s, "%Y-%m-%d").strftime("%b %d"),
                "value": round(by_day.get(d_s, 0) / 100),
            }
            for d_s in all_days
        ]
    else:
        bucket_size = max(1, (len(all_days) + 29) // 30)
        series = []
        for idx in range(0, len(all_days), bucket_size):
            chunk = all_days[idx: idx + bucket_size]
            val = sum(by_day.get(d_s, 0) for d_s in chunk)
            lbl = datetime.strptime(chunk[-1], "%Y-%m-%d").strftime("%b %d")
            series.append({"label": lbl, "value": round(val / 100)})

    avg_order_major = round((cur_rev_minor / cur_ord_cnt) / 100) if cur_ord_cnt > 0 else 0

    # 2. Hourly order activity across last 3 rolling 7-day weeks
    w0_start = add_days(to_date, -6)
    w1_start = add_days(to_date, -13)
    w2_start = add_days(to_date, -20)
    act_rows = all(
        "SELECT order_date, placed_at, created_at, COALESCE(source, 'manual') AS source, COALESCE(external_id, '') AS external_id "
        "FROM orders WHERE merchant_id = ? AND is_duplicate = FALSE "
        "AND order_date >= ? AND order_date <= ?",
        merchant_id, w2_start, to_date,
    )
    desktop_weeks = [[0] * 24 for _ in range(3)]
    mobile_weeks = [[0] * 24 for _ in range(3)]
    for r in act_rows:
        od = str(r.get("order_date") or "")[:10]
        if od >= w0_start:
            w_idx = 0
        elif od >= w1_start:
            w_idx = 1
        elif od >= w2_start:
            w_idx = 2
        else:
            continue
        ts = str(r.get("placed_at") or r.get("created_at") or "")
        hh = 12
        if len(ts) >= 13 and ts[10] in ("T", " ") and ts[11:13].isdigit():
            hh = min(23, max(0, int(ts[11:13])))
        src = str(r.get("source") or "").lower()
        ext_id = str(r.get("external_id") or "")
        if ext_id.startswith("POS-") or src in ("pos", "whatsapp", "whatsapp_confirmed"):
            mobile_weeks[w_idx][hh] += 1
        else:
            desktop_weeks[w_idx][hh] += 1

    desktop_series = [w + [w[0]] for w in desktop_weeks]
    mobile_series = [w + [w[0]] for w in mobile_weeks]
    cur_week_orders = sum(desktop_weeks[0]) + sum(mobile_weeks[0])
    prev_week_orders = sum(desktop_weeks[1]) + sum(mobile_weeks[1])

    # 3. Categories / Products treemap & channel breakdown across Weekly / Monthly / Yearly
    m_start = add_days(to_date, -29)
    y_start = add_days(to_date, -364)
    w_prev = add_days(w0_start, -7)
    m_prev = add_days(m_start, -30)
    y_prev = add_days(y_start, -365)

    item_rows = all(
        "SELECT o.id AS order_id, COALESCE(o.delivered_date, o.order_date) AS d, "
        "  COALESCE(o.source, 'manual') AS source, COALESCE(o.external_id, '') AS external_id, "
        "  COALESCE(NULLIF(TRIM(o.courier), ''), COALESCE(NULLIF(TRIM(o.source), ''), 'Direct')) AS channel, "
        "  i.product_id, p.name AS product_name, COALESCE(i.line_total, 0) AS line_total "
        "FROM orders o JOIN order_items i ON i.order_id = o.id JOIN products p ON p.id = i.product_id "
        "WHERE o.merchant_id = ? AND o.status = 'delivered' AND o.is_duplicate = FALSE "
        "  AND COALESCE(o.delivered_date, o.order_date) >= ? AND COALESCE(o.delivered_date, o.order_date) <= ?",
        merchant_id, y_prev, to_date,
    )

    def _group_for_source(src: str, ext_id: str = "") -> str:
        s_low = (src or "").lower()
        if ext_id.startswith("POS-") or "pos" in s_low:
            return "pos"
        if "whatsapp" in s_low:
            return "chat"
        if s_low in ("shopify", "custom_website", "woocommerce", "laravel", "daraz", "store_api"):
            return "online"
        if "courier" in s_low:
            return "courier"
        return "direct"

    period_totals = {"w": 0, "w_prev": 0, "m": 0, "m_prev": 0, "y": 0, "y_prev": 0}
    prod_map: Dict[int, Dict[str, Any]] = {}
    channel_map: Dict[str, List[int]] = {}

    for ir in item_rows:
        d_s = str(ir.get("d") or "")[:10]
        amt = int(ir.get("line_total") or 0)
        if amt <= 0:
            continue
        pid = int(ir["product_id"])
        grp = _group_for_source(str(ir.get("source") or ""), str(ir.get("external_id") or ""))
        prod_slot = prod_map.setdefault(
            pid,
            {"name": str(ir.get("product_name") or f"SKU #{pid}"), "group": grp, "vals": [0, 0, 0]},
        )
        ch_raw = str(ir.get("channel") or "Direct")
        ch_name = ch_raw.replace("_", " ").strip().title()
        ch_slot = channel_map.setdefault(ch_name, [0, 0, 0])

        if d_s >= w0_start:
            period_totals["w"] += amt
            prod_slot["vals"][0] += amt
            ch_slot[0] += amt
        elif d_s >= w_prev:
            period_totals["w_prev"] += amt

        if d_s >= m_start:
            period_totals["m"] += amt
            prod_slot["vals"][1] += amt
            ch_slot[1] += amt
        elif d_s >= m_prev:
            period_totals["m_prev"] += amt

        if d_s >= y_start:
            period_totals["y"] += amt
            prod_slot["vals"][2] += amt
            ch_slot[2] += amt
        elif d_s >= y_prev:
            period_totals["y_prev"] += amt

    top_products = sorted(
        prod_map.values(),
        key=lambda p: (p["vals"][2], p["vals"][1], p["vals"][0]),
        reverse=True,
    )[:11]
    category_items = [
        {"name": p["name"], "group": p["group"], "values": [round(v / 100) for v in p["vals"]]}
        for p in top_products
    ]
    top_channels = sorted(channel_map.items(), key=lambda kv: kv[1][2], reverse=True)[:3]
    channel_rows = [
        {
            "label": name,
            "values": [format_money(vals[i], currency, show_decimals=False) for i in range(3)],
        }
        for name, vals in top_channels
    ]

    # 4. 12-month seasonality radar across current & prior year
    cur_yr = int(to_date[:4])
    prev_yr = cur_yr - 1
    yr_rows = all(
        "SELECT COALESCE(delivered_date, order_date) AS d, COALESCE(total, 0) AS total, "
        "  COALESCE(NULLIF(TRIM(courier), ''), COALESCE(NULLIF(TRIM(source), ''), 'Direct')) AS channel "
        "FROM orders WHERE merchant_id = ? AND status = 'delivered' AND is_duplicate = FALSE "
        "  AND COALESCE(delivered_date, order_date) >= ? AND COALESCE(delivered_date, order_date) <= ?",
        merchant_id, f"{prev_yr}-01-01", f"{cur_yr}-12-31",
    )

    yr_buckets: Dict[int, Dict[str, Any]] = {
        cur_yr: {"months": [0] * 12, "count": 0, "total": 0, "channels": {}},
        prev_yr: {"months": [0] * 12, "count": 0, "total": 0, "channels": {}},
    }
    for yr_r in yr_rows:
        d_s = str(yr_r.get("d") or "")[:10]
        if len(d_s) < 7 or not d_s[:4].isdigit() or not d_s[5:7].isdigit():
            continue
        y_num = int(d_s[:4])
        m_num = int(d_s[5:7])
        if y_num not in yr_buckets or not (1 <= m_num <= 12):
            continue
        amt = int(yr_r.get("total") or 0)
        b = yr_buckets[y_num]
        b["months"][m_num - 1] += amt
        b["total"] += amt
        b["count"] += 1
        ch = str(yr_r.get("channel") or "Direct").replace("_", " ").strip().title()
        b["channels"][ch] = b["channels"].get(ch, 0) + 1

    years_payload = []
    for y_num in (cur_yr, prev_yr):
        b = yr_buckets[y_num]
        other_b = yr_buckets.get(y_num - 1, {"total": 0, "count": 0})
        months_major = [round(v / 100) for v in b["months"]]
        active_m = sum(1 for v in b["months"] if v > 0) or (int(to_date[5:7]) if y_num == cur_yr else 12)
        monthly_avg_minor = int(round(b["total"] / max(1, active_m)))
        prev_active_m = sum(1 for v in yr_buckets.get(y_num - 1, {"months": []})["months"] if v > 0) or 12
        prev_avg_minor = int(round(other_b["total"] / max(1, prev_active_m)))
        top_yr_ch = sorted(b["channels"].items(), key=lambda kv: kv[1], reverse=True)[:3]
        years_payload.append({
            "label": str(y_num),
            "values": months_major,
            "stats": [
                {
                    "label": "Monthly avg",
                    "value": round(monthly_avg_minor / 100),
                    "delta": _pct_str(monthly_avg_minor, prev_avg_minor),
                    "note": f"{b['count']:,} orders",
                },
                {
                    "label": "Year total",
                    "value": round(b["total"] / 100),
                    "delta": _pct_str(b["total"], other_b["total"]),
                    "note": f"{b['count']:,} delivered",
                },
            ],
            "rows": [
                {"label": ch_name, "value": f"{cnt:,} orders"}
                for ch_name, cnt in top_yr_ch
            ],
        })

    return {
        "currency": currency,
        "currency_symbol": currency_symbol(currency),
        "revenue": {
            "label": "Revenue",
            "value": round(cur_rev_minor / 100),
            "delta": _pct_str(cur_rev_minor, prev_rev_minor),
            "avg_order": avg_order_major,
            "caption": "Selected period" if from_date != add_days(to_date, -30) else "Last 30 days",
            "series": series,
        },
        "sessions": {
            "label": "Order activity",
            "value": cur_week_orders,
            "delta": _pct_str(cur_week_orders, prev_week_orders),
            "note": "By hour, last 3 weeks",
            "desktop": desktop_series,
            "mobile": mobile_series,
            "labels": {
                "desktop": "Online / Web",
                "mobile": "POS & Chat",
                "prior": "Prior weeks",
                "current": "this week",
            },
        },
        "categories": {
            "title": "Sales by category",
            "groups": [
                {"id": "online", "name": "Online Store", "color": "#7CFF5B", "ink": "dark"},
                {"id": "pos", "name": "POS Retail", "color": "#8B3DFF", "ink": "light"},
                {"id": "courier", "name": "Courier COD", "color": "#FFB800", "ink": "dark"},
                {"id": "chat", "name": "WhatsApp", "color": "#FF5A1F", "ink": "dark"},
                {"id": "direct", "name": "Direct", "color": "#94A3B8", "ink": "dark"},
            ],
            "periods": [
                {
                    "label": "Weekly",
                    "total": round(period_totals["w"] / 100),
                    "delta": _pct_str(period_totals["w"], period_totals["w_prev"]),
                    "compare": f"vs {format_money(period_totals['w_prev'], currency, show_decimals=False)} last week",
                },
                {
                    "label": "Monthly",
                    "total": round(period_totals["m"] / 100),
                    "delta": _pct_str(period_totals["m"], period_totals["m_prev"]),
                    "compare": f"vs {format_money(period_totals['m_prev'], currency, show_decimals=False)} last month",
                },
                {
                    "label": "Yearly",
                    "total": round(period_totals["y"] / 100),
                    "delta": _pct_str(period_totals["y"], period_totals["y_prev"]),
                    "compare": f"vs {format_money(period_totals['y_prev'], currency, show_decimals=False)} last year",
                },
            ],
            "items": category_items,
            "table": {
                "columns": ["Channel", "Weekly", "Monthly", "Yearly"],
                "rows": channel_rows,
            } if channel_rows else None,
        },
        "seasonality": {
            "title": "Seasonality",
            "axis": ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
            "years": years_payload,
        },
    }


