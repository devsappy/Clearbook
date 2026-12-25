"""WhatsApp Cloud API client."""
import os
from typing import Optional, Dict, Any
import httpx
from app.lib.logger import get_logger
from app.lib.security import decrypt_secret

logger = get_logger("whatsapp.client")


class DisabledError(Exception):
    pass


async def send_text(
    phone: str,
    text: str,
    merchant_settings: Optional[Dict[str, Any]] = None,
    token: Optional[str] = None,
    phone_number_id: Optional[str] = None,
) -> dict:
    wa_cfg = ((merchant_settings or {}).get("integrations") or {}).get("whatsapp") or {}
    raw_tok = token or wa_cfg.get("access_token") or os.getenv("WHATSAPP_TOKEN") or os.getenv("WHATSAPP_ACCESS_TOKEN")
    resolved_token = decrypt_secret(raw_tok) if raw_tok else ""
    resolved_phone_id = phone_number_id or wa_cfg.get("phone_number_id") or os.getenv("WHATSAPP_PHONE_NUMBER_ID")
    if not resolved_token or not resolved_phone_id:
        raise DisabledError("no_credentials")

    url = f"https://graph.facebook.com/v18.0/{resolved_phone_id}/messages"
    payload = {"messaging_product": "whatsapp", "to": phone, "type": "text", "text": {"body": text}}
    headers = {"Authorization": f"Bearer {resolved_token}"}
    async with httpx.AsyncClient(timeout=30.0) as c:
        r = await c.post(url, json=payload, headers=headers)
        r.raise_for_status()
        if not r.content:
            return {"ok": True}
        try:
            return r.json()
        except ValueError:
            logger.warning("Non-JSON response from WhatsApp Cloud API (status=%s)", r.status_code)
            return {"ok": True, "raw": r.text[:200]}