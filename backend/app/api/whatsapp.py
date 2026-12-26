"""
WhatsApp Assistant API Router.
Provides authenticated endpoints for:
- GET  /api/whatsapp/overview: connection status, daily digest, authorized senders, confirmation log
- GET  /api/whatsapp/conversation: 2-way message history for interactive simulator
- POST /api/whatsapp/simulate: send message into WhatsApp assistant state machine
- POST /api/whatsapp/confirm: confirm pending draft
- POST /api/whatsapp/reject: reject pending draft
"""
import json
import re
from typing import Dict, Any, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from app.api.auth import get_current_user
from app.whatsapp.assistant import handle_incoming, commit_draft, HEAD_LABELS, HEAD_LABELS_BN
from app.domain.merchants import get_settings, update_settings, merchant_currency
from app.db.session import one, all, update
from app.lib.dates import now_iso, today
from app.lib.money import format_money, currency_symbol

router = APIRouter(prefix="/api/whatsapp", tags=["WhatsApp Assistant"])


class SimulateMessageInput(BaseModel):
    text: str
    phone: Optional[str] = None


class DraftDecisionInput(BaseModel):
    draft_id: Optional[int] = None
    note: Optional[str] = None


def _format_dt(val: Any) -> str:
    if not val:
        return ""
    return str(val)[:16].replace("T", ", ")


def _is_bn_lang(digest_cfg: Dict[str, Any]) -> bool:
    lang = str(digest_cfg.get("language") or "English").strip().lower()
    return lang in ("bn", "bengali", "bangla", "বাংলা")


@router.get("/overview")
def get_whatsapp_overview(current: Dict[str, Any] = Depends(get_current_user)):
    """
    Returns connection telemetry, daily digest config, authorized senders,
    active pending draft, and confirmation audit log.
    """
    m_id = current["merchantId"]
    user = current["user"]
    m_currency = merchant_currency(m_id)
    sym = currency_symbol(m_currency)

    # 1. Connection telemetry
    users_with_phone = all(
        "SELECT id, name, role, whatsapp FROM users WHERE merchant_id = ? AND whatsapp IS NOT NULL AND whatsapp != ''",
        m_id
    )
    biz_phone = user.get("whatsapp") or (users_with_phone[0]["whatsapp"] if users_with_phone else "+1 555-0100")
    if not biz_phone.startswith("+"):
        biz_phone = f"+{biz_phone}"

    newest_draft = one(
        "SELECT created_at FROM whatsapp_drafts WHERE merchant_id = ? ORDER BY id DESC LIMIT 1",
        m_id
    )
    last_msg_in = _format_dt(newest_draft["created_at"]) if newest_draft else "None"

    cur_month_prefix = f"{today()[:7]}-01"
    month_drafts_row = one(
        "SELECT COUNT(*) as c FROM whatsapp_drafts WHERE merchant_id = ? AND status = 'confirmed' AND created_at >= ?",
        m_id, cur_month_prefix
    )
    entries_month = int(month_drafts_row["c"]) if month_drafts_row else 0

    newest_journal = one(
        "SELECT created_at FROM journals WHERE merchant_id = ? ORDER BY id DESC LIMIT 1",
        m_id
    )
    ledger_sync = _format_dt(newest_journal["created_at"]) if newest_journal else today()

    # 2. Daily digest configuration (English & UTC default unless customized)
    m_settings = get_settings(m_id) or {}
    wa_cfg = (m_settings.get("whatsapp") or {}) if isinstance(m_settings, dict) else {}
    digest_cfg = wa_cfg.get("daily_digest") or {}
    use_bn = _is_bn_lang(digest_cfg)
    daily_digest = {
        "sends_at": digest_cfg.get("sends_at") or "09:00",
        "timezone": digest_cfg.get("timezone") or "UTC",
        "language": digest_cfg.get("language") or "English",
        "contains": digest_cfg.get("contains") or "Yesterday's profit, returns, unresolved count",
        "last_sent": f"{today()}, {digest_cfg.get('sends_at') or '09:00'}",
    }

    # 3. Authorized senders list
    all_users = all(
        "SELECT id, name, role, whatsapp FROM users WHERE merchant_id = ? ORDER BY id ASC",
        m_id
    )
    authorized_senders = []
    for u in all_users:
        phone = u.get("whatsapp") or "Not registered"
        if phone != "Not registered" and not phone.startswith("+"):
            phone = f"+{phone}"
        role_label = u.get("role", "staff").replace("_", " ").capitalize()
        authorized_senders.append({
            "id": u["id"],
            "person": u["name"],
            "role": role_label,
            "number": phone,
            "may_send": "Operating expenses & cash entries" if u.get("role") in ("owner", "admin", "manager", "agency_owner") else f"Expenses up to {sym}5,000",
            "needs_confirmation": "Always",
        })

    # 4. Confirmation log
    raw_logs = all(
        "SELECT id, created_at, decided_at, raw_text, draft, status, result_ref "
        "FROM whatsapp_drafts WHERE merchant_id = ? ORDER BY id DESC LIMIT 50",
        m_id
    )
    labels_map = HEAD_LABELS_BN if use_bn else HEAD_LABELS
    confirmation_log = []
    for l in raw_logs:
        try:
            d = json.loads(l["draft"]) if isinstance(l["draft"], str) else l["draft"]
        except Exception:
            d = {}
        head_name = labels_map.get(d.get("head", ""), d.get("head", ""))
        amount_poisha = d.get("amount", 0)
        understood_summary = f"{head_name} · {format_money(amount_poisha, m_currency)}" if head_name else "Expense entry"

        confirmation_log.append({
            "id": l["id"],
            "when": _format_dt(l["created_at"]),
            "what_was_said": l["raw_text"],
            "what_we_understood": understood_summary,
            "answer": l["status"],
            "answer_time": _format_dt(l.get("decided_at")) if l.get("decided_at") else None,
            "result_ref": l.get("result_ref"),
        })

    # 5. Pending draft
    pending = one(
        "SELECT * FROM whatsapp_drafts WHERE user_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1",
        user["id"]
    )
    pending_draft_data = None
    if pending:
        try:
            d = json.loads(pending["draft"]) if isinstance(pending["draft"], str) else pending["draft"]
        except Exception:
            d = {}
        pending_draft_data = {
            "id": pending["id"],
            "raw_text": pending["raw_text"],
            "head": d.get("head"),
            "head_label": labels_map.get(d.get("head", ""), d.get("head", "")),
            "amount_poisha": d.get("amount", 0),
            "amount_taka": (d.get("amount", 0) / 100),
            "currency": m_currency,
            "date": d.get("date", today()),
            "note": d.get("note", ""),
            "created_at": pending["created_at"],
        }

    return {
        "connected": True,
        "connection": {
            "business_number": biz_phone,
            "last_message_in": last_msg_in,
            "failed_sends_30d": 0,
            "entries_created_this_month": entries_month,
        },
        "ledger_last_synced": ledger_sync,
        "daily_digest": daily_digest,
        "authorized_senders": authorized_senders,
        "confirmation_log": confirmation_log,
        "pending_draft": pending_draft_data,
    }


@router.get("/conversation")
def get_whatsapp_conversation(current: Dict[str, Any] = Depends(get_current_user)):
    """
    Returns message thread history for the 2-way conversation simulator.
    """
    m_id = current["merchantId"]
    m_currency = merchant_currency(m_id)
    m_settings = get_settings(m_id) or {}
    wa_cfg = (m_settings.get("whatsapp") or {}) if isinstance(m_settings, dict) else {}
    digest_cfg = wa_cfg.get("daily_digest") or {}
    use_bn_default = _is_bn_lang(digest_cfg)

    drafts = list(reversed(all(
        "SELECT * FROM whatsapp_drafts WHERE merchant_id = ? ORDER BY id DESC LIMIT 20",
        m_id
    )))

    messages = []
    for d in drafts:
        try:
            payload = json.loads(d["draft"]) if isinstance(d["draft"], str) else d["draft"]
        except Exception:
            payload = {}

        row_bn = use_bn_default or bool(re.search(r'[\u0980-\u09FF]', d.get("raw_text") or ""))
        labels_map = HEAD_LABELS_BN if row_bn else HEAD_LABELS
        head_name = labels_map.get(payload.get("head", ""), payload.get("head", "General Expense"))
        amt_poisha = payload.get("amount", 0)
        amt_val = amt_poisha / 100
        amt_str = format_money(amt_poisha, m_currency)

        messages.append({
            "id": f"msg-user-{d['id']}",
            "sender": "user",
            "text": d["raw_text"],
            "timestamp": _format_dt(d["created_at"]),
            "status": "delivered",
        })

        if row_bn:
            preview_text = (
                f"📝 এই এন্ট্রিটি ড্রাফট করা হয়েছে:\n"
                f"  ধরন: খরচ — {head_name}\n"
                f"  টাকা: {amt_str}\n"
                f"  তারিখ: {payload.get('date', today())}\n\n"
                f"ঠিক আছে? হ্যাঁ / না"
            )
        else:
            preview_text = (
                f"📝 Draft entry ready:\n"
                f"  Type: Expense — {head_name}\n"
                f"  Amount: {amt_str}\n"
                f"  Date: {payload.get('date', today())}\n\n"
                f"Confirm entry? Yes / No"
            )

        messages.append({
            "id": f"msg-bot-preview-{d['id']}",
            "sender": "bot",
            "text": preview_text,
            "timestamp": _format_dt(d["created_at"]),
            "draft_card": {
                "head": head_name,
                "amount": amt_val,
                "date": payload.get("date", today()),
                "status": d["status"],
            }
        })

        if d["status"] == "confirmed":
            messages.append({
                "id": f"msg-user-confirm-{d['id']}",
                "sender": "user",
                "text": "হ্যাঁ" if row_bn else "Yes",
                "timestamp": _format_dt(d.get("decided_at") or d["created_at"]),
                "status": "delivered",
            })
            ref_num = d.get('result_ref') or f"EXP-{d['id']}"
            messages.append({
                "id": f"msg-bot-committed-{d['id']}",
                "sender": "bot",
                "text": (
                    f'সেভ হয়েছে। {payload.get("date", today())}-এর খরচে {head_name} {amt_str} যোগ হলো। এন্ট্রি নম্বর {ref_num} · চাইলে উত্তর দিন "বাতিল" লিখে।'
                    if row_bn
                    else f"✅ Saved. Added {head_name} ({amt_str}) on {payload.get('date', today())}. Entry {ref_num}."
                ),
                "timestamp": _format_dt(d.get("decided_at") or d["created_at"]),
            })
        elif d["status"] == "rejected":
            messages.append({
                "id": f"msg-user-reject-{d['id']}",
                "sender": "user",
                "text": "না" if row_bn else "No",
                "timestamp": _format_dt(d.get("decided_at") or d["created_at"]),
                "status": "delivered",
            })
            messages.append({
                "id": f"msg-bot-rejected-{d['id']}",
                "sender": "bot",
                "text": (
                    "❌ এন্ট্রি বাতিল করা হয়েছে। কোনো তথ্য লেজারে লেখা হয়নি।"
                    if row_bn
                    else "❌ Entry discarded. Nothing was written to the ledger."
                ),
                "timestamp": _format_dt(d.get("decided_at") or d["created_at"]),
            })

    return {"messages": messages}


@router.post("/simulate")
async def simulate_whatsapp_message(
    data: SimulateMessageInput,
    current: Dict[str, Any] = Depends(get_current_user)
):
    """
    Sends message into WhatsApp conversation state machine.
    """
    user = current["user"]
    m_id = current["merchantId"]
    phone = data.phone or user.get("whatsapp")
    if not phone:
        phone = f"1555{user['id']:07d}"
        update("users", user["id"], {"whatsapp": phone})

    replies = await handle_incoming(phone, data.text.strip())

    pending = one(
        "SELECT * FROM whatsapp_drafts WHERE user_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1",
        user["id"]
    )
    pending_draft_data = None
    if pending:
        try:
            d = json.loads(pending["draft"]) if isinstance(pending["draft"], str) else pending["draft"]
        except Exception:
            d = {}
        m_settings = get_settings(m_id) or {}
        wa_cfg = (m_settings.get("whatsapp") or {}) if isinstance(m_settings, dict) else {}
        use_bn = _is_bn_lang(wa_cfg.get("daily_digest") or {}) or bool(re.search(r'[\u0980-\u09FF]', pending.get("raw_text") or ""))
        labels_map = HEAD_LABELS_BN if use_bn else HEAD_LABELS
        pending_draft_data = {
            "id": pending["id"],
            "raw_text": pending["raw_text"],
            "head": d.get("head"),
            "head_label": labels_map.get(d.get("head", ""), d.get("head", "")),
            "amount_poisha": d.get("amount", 0),
            "amount_taka": (d.get("amount", 0) / 100),
            "date": d.get("date", today()),
            "note": d.get("note", ""),
        }

    return {
        "ok": True,
        "replies": replies,
        "pending_draft": pending_draft_data
    }


@router.post("/confirm")
def confirm_whatsapp_draft(current: Dict[str, Any] = Depends(get_current_user)):
    """
    Confirms active pending draft for current user.
    """
    user = current["user"]
    pending = one(
        "SELECT * FROM whatsapp_drafts WHERE user_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1",
        user["id"]
    )
    if not pending:
        raise HTTPException(status_code=400, detail="No pending draft waiting for confirmation")

    reply = commit_draft(user, pending)
    return {"ok": True, "reply": reply}


@router.post("/reject")
def reject_whatsapp_draft(current: Dict[str, Any] = Depends(get_current_user)):
    """
    Rejects active pending draft for current user.
    """
    user = current["user"]
    m_id = current["merchantId"]
    pending = one(
        "SELECT * FROM whatsapp_drafts WHERE user_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1",
        user["id"]
    )
    if not pending:
        raise HTTPException(status_code=400, detail="No pending draft waiting for rejection")

    update("whatsapp_drafts", pending["id"], {"status": "rejected", "decided_at": now_iso()})
    m_settings = get_settings(m_id) or {}
    wa_cfg = (m_settings.get("whatsapp") or {}) if isinstance(m_settings, dict) else {}
    use_bn = _is_bn_lang(wa_cfg.get("daily_digest") or {}) or bool(re.search(r'[\u0980-\u09FF]', pending.get("raw_text") or ""))
    return {
        "ok": True,
        "reply": "❌ এন্ট্রি বাতিল করা হয়েছে। কোনো তথ্য লেজারে লেখা হয়নি।" if use_bn else "❌ Entry discarded. Nothing was written to the ledger."
    }


class WhatsAppSettingsInput(BaseModel):
    sends_at: Optional[str] = None
    language: Optional[str] = None
    sender_user_id: Optional[int] = None
    sender_whatsapp: Optional[str] = None


@router.put("/settings")
def update_whatsapp_settings(
    data: WhatsAppSettingsInput,
    current: Dict[str, Any] = Depends(get_current_user),
):
    """Updates daily digest preferences or a team member's authorized WhatsApp number."""
    m_id = current["merchantId"]
    role = current["user"].get("role", "")
    if role not in ("super_admin", "admin", "agency_owner", "owner", "manager"):
        raise HTTPException(status_code=403, detail="Only owners and managers can update WhatsApp settings.")

    if data.sends_at is not None or data.language is not None:
        cur_s = get_settings(m_id) or {}
        wa_cfg = dict(cur_s.get("whatsapp") or {}) if isinstance(cur_s, dict) else {}
        digest_cfg = dict(wa_cfg.get("daily_digest") or {})
        if data.sends_at is not None:
            digest_cfg["sends_at"] = data.sends_at.strip()[:5] or "09:00"
        if data.language is not None:
            digest_cfg["language"] = data.language.strip() or "English"
        wa_cfg["daily_digest"] = digest_cfg
        update_settings(m_id, {**cur_s, "whatsapp": wa_cfg})

    if data.sender_user_id is not None and data.sender_whatsapp is not None:
        target = one("SELECT id FROM users WHERE id = ? AND merchant_id = ?", data.sender_user_id, m_id)
        if not target:
            raise HTTPException(status_code=404, detail="Team member not found.")
        digits = "".join(ch for ch in data.sender_whatsapp if ch.isdigit())
        if len(digits) < 10:
            raise HTTPException(status_code=400, detail="Enter a valid phone number with country/area digits.")
        update("users", target["id"], {"whatsapp": digits})

    return {"ok": True}
