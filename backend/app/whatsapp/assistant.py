"""
WhatsApp Assistant Conversation Loop.
2-Step Confirmation State Machine:
1. Message -> parse -> draft stored (NOT in ledger) -> confirmation prompt
2. Confirm ("yes" / "হ্যাঁ") -> written to double-entry ledger with source 'whatsapp_confirmed'
3. Cancel ("no" / "না") -> discarded
"""
import json
import re
from typing import Dict, Any, List
from app.db.session import insert, update, one, tx
from app.lib.dates import now_iso, today
from app.lib.money import format_money, format_taka_bn
from app.domain.entries import record_expense, record_withdrawal
from app.domain.merchants import merchant_currency, get_settings
from app.domain.reports import profit_and_loss
from app.whatsapp.parser import parse_message, parse_message_llm, is_yes, is_no
from app.lib.events import event_bus

HEAD_LABELS = {
    'packaging': 'Packaging & Supplies',
    'salary': 'Payroll & Wages',
    'rent': 'Facility & Office Rent',
    'utilities': 'Utilities & Internet',
    'software': 'Software & Domains',
    'transport': 'Shipping & Transport',
    'ad_spend': 'Advertising & Campaigns',
    'other_expense': 'General Expense',
}

HEAD_LABELS_BN = {
    'packaging': 'প্যাকেজিং ও ব্যাগ',
    'salary': 'বেতন ও মজুরি',
    'rent': 'দোকান/অফিস ভাড়া',
    'utilities': 'বিদ্যুৎ ও অন্যান্য বিল',
    'software': 'সফটওয়্যার ও ডোমেইন',
    'transport': 'যাতায়াত ও ভাড়া',
    'ad_spend': 'বিজ্ঞাপন ও বুস্টিং',
    'other_expense': 'অন্যান্য সাধারণ খরচ',
}

# Backwards-compatible default alias (English labels by default)
HEAD_BN = HEAD_LABELS


def _has_bengali(text: str) -> bool:
    return bool(text and re.search(r'[\u0980-\u09FF]', text))


def _prefer_bengali(merchant_id: int, text: str = "") -> bool:
    if _has_bengali(text):
        return True
    try:
        cfg = get_settings(merchant_id) or {}
        wa_cfg = (cfg.get('whatsapp') or {}) if isinstance(cfg, dict) else {}
        lang = ((wa_cfg.get('daily_digest') or {}).get('language') or 'English').strip().lower()
        return lang in ('bn', 'bengali', 'bangla', 'বাংলা')
    except Exception:
        return False


async def handle_incoming(from_phone: str, text: str) -> List[str]:
    clean_phone = from_phone.replace('+', '').strip()
    user = one("SELECT * FROM users WHERE whatsapp = ? OR whatsapp LIKE ?", clean_phone, f"%{clean_phone[-10:]}")
    if not user:
        if _has_bengali(text):
            return [f"দুঃখিত, এই নম্বরটি ({from_phone}) কোনো মার্চেন্ট অ্যাকাউন্টের সাথে যুক্ত নেই। Settings থেকে WhatsApp নম্বরটি যোগ করুন।"]
        return [f"Sorry, this number ({from_phone}) is not linked to any Clearbook store account. Add your WhatsApp number in Assistant Settings."]

    merchant_id = user['merchant_id']
    m_currency = merchant_currency(merchant_id)
    fmt_amt = lambda v: format_taka_bn(v) if m_currency == 'BDT' else format_money(v, m_currency)

    # 1. Check for pending draft
    pending = one(
        "SELECT * FROM whatsapp_drafts WHERE user_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1",
        user['id']
    )

    if pending:
        pending_bn = _prefer_bengali(merchant_id, f"{text} {pending.get('raw_text') or ''}")
        if is_yes(text):
            return [commit_draft(user, pending, prefer_bn=pending_bn)]
        elif is_no(text):
            update('whatsapp_drafts', pending['id'], {'status': 'rejected', 'decided_at': now_iso()})
            if pending_bn:
                return ["❌ এন্ট্রি বাতিল করা হয়েছে। কোনো তথ্য লেজারে লেখা হয়নি।"]
            return ["❌ Entry discarded. Nothing was written to the ledger."]

    use_bn = _prefer_bengali(merchant_id, text)

    # 2. Check for summary queries
    if any(q in text.lower() for q in ['হিসাব', 'আজকের প্রফিট', 'summary', "today's summary", 'profit', 'আজকের লাভ', 'আজকের হিসাব']):
        pnl = profit_and_loss(merchant_id, today(), today())
        sales = fmt_amt(pnl['gross_sales'])
        cogs = fmt_amt(pnl['cogs'])
        net = fmt_amt(pnl['net_profit'])
        if use_bn:
            sign = "লাভ" if pnl['net_profit'] >= 0 else "লোকসান"
            return [f"📊 আজকের সংক্ষিপ্ত হিসাব:\n• ডেলিভারি সেলস: {sales}\n• পণ্যের ক্রয়মূল্য (COGS): {cogs}\n• আজকের নিট {sign}: {net}"]
        sign_en = "profit" if pnl['net_profit'] >= 0 else "loss"
        return [
            f"📊 Today's Summary ({m_currency}):\n"
            f"• Delivered Sales: {sales}\n"
            f"• Cost of Goods Sold (COGS): {cogs}\n"
            f"• Net {sign_en}: {net}"
        ]

    # 3. Parse new expense message
    parsed = parse_message(text)
    parser_type = 'regex'

    needs_llm = not parsed['amount'] or parsed['head'] == 'other_expense' or bool(re.search(r'\b\d+\s*[kK]\b', text))
    if needs_llm:
        llm_res = await parse_message_llm(text)
        if llm_res and llm_res.get('amount'):
            parsed = llm_res
            parser_type = 'llm_openai'

    if not parsed['amount']:
        if use_bn:
            return ["টাকার পরিমাণ বুঝতে পারিনি। অনুগ্রহ করে অঙ্ক স্পষ্টভাবে লিখুন (যেমন: 'packaging 500', 'packaging $25', বা 'ভাড়া ১৫০০০ টাকা')।"]
        return ["Could not read the amount. Please include a clear number (for example: 'packaging $45' or 'salary 1500')."]

    draft_payload = {
        'intent': parsed['intent'],
        'amount': parsed['amount'],
        'head': parsed['head'],
        'date': today(),
        'note': parsed.get('note') or f"WhatsApp: {text}",
    }

    insert('whatsapp_drafts', {
        'merchant_id': merchant_id,
        'user_id': user['id'],
        'status': 'pending',
        'stage': 'confirm',
        'intent': parsed['intent'],
        'draft': json.dumps(draft_payload),
        'raw_text': text,
        'parser': parser_type,
        'created_at': now_iso(),
    })

    amt_str = fmt_amt(parsed['amount'])
    if use_bn:
        head_name = HEAD_LABELS_BN.get(parsed['head'], parsed['head'])
        return [
            f"📝 এই এন্ট্রিটি ড্রাফট করা হয়েছে:\n"
            f"  খাত: {head_name}\n"
            f"  পরিমাণ: {amt_str}\n"
            f"  তারিখ: {today()}\n\n"
            f"নিশ্চিত করতে 'হ্যাঁ' লিখুন, অথবা বাতিল করতে 'না' লিখুন।"
        ]

    head_name = HEAD_LABELS.get(parsed['head'], parsed['head'])
    return [
        f"📝 Draft entry ready:\n"
        f"  Category: {head_name}\n"
        f"  Amount: {amt_str}\n"
        f"  Date: {today()}\n\n"
        f"Reply 'yes' to confirm or 'no' to cancel."
    ]


def commit_draft(user: Dict[str, Any], pending: Dict[str, Any], prefer_bn: bool | None = None) -> str:
    m = user['merchant_id']
    d = json.loads(pending['draft']) if isinstance(pending['draft'], str) else pending['draft']
    use_bn = _prefer_bengali(m, pending.get('raw_text') or '') if prefer_bn is None else prefer_bn
    ctx = {'source': 'whatsapp_confirmed', 'actor': f"user:{user['id']}", 'draft_id': pending['id']}

    with tx():
        if d.get('intent') in ('expense', 'other'):
            jid = record_expense(m, {'head': d['head'], 'amount': d['amount'], 'date': d['date'], 'note': d['note']}, ctx)
            ref = f"জার্নাল #{jid}" if use_bn else f"Journal #{jid}"
            from app.domain.exceptions import raised_unmatched_expense
            if d['head'] == 'other_expense':
                raised_unmatched_expense(m, d['amount'], jid, d.get('note') or '', f"user:{user['id']}")
        elif d.get('intent') == 'withdrawal':
            jid = record_withdrawal(m, {'amount': d['amount'], 'date': d['date'], 'note': d['note']}, ctx)
            ref = f"উত্তোলন #{jid}" if use_bn else f"Withdrawal #{jid}"
        else:
            raise ValueError(f"unknown intent {d.get('intent')}")

        update('whatsapp_drafts', pending['id'], {'status': 'confirmed', 'decided_at': now_iso(), 'result_ref': ref})

    event_bus.broadcast('whatsapp_confirmed', {'ref': ref, 'intent': d['intent']}, m)
    if use_bn:
        return f"✅ লিখে রাখা হয়েছে ({ref})। ড্যাশবোর্ডে 'WhatsApp' ট্যাগসহ দেখা যাবে।"
    return f"✅ Posted to ledger ({ref}). Tagged 'WhatsApp' on your dashboard."
