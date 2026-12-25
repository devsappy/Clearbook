"""
Real-time Server-Sent Events (SSE) stream for live UI hot-updates.
"""
import json
import os
import asyncio
from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from app.api.auth import get_current_user
from app.lib.events import event_bus
from app.db.session import is_postgres, one
from app.lib.dates import now_iso


def get_supabase_status():
    pg_configured = bool(
        os.getenv("DATABASE_URL")
        or os.getenv("SUPABASE_DB_URL")
        or os.getenv("SUPABASE_POSTGRES_URL")
        or os.getenv("SUPABASE_URL")
    )
    connected = False
    pending = 0
    try:
        one("SELECT 1 AS ok")
        connected = True
        row = one("SELECT COUNT(*) AS c FROM dead_letter_jobs WHERE status IN ('pending', 'retrying')")
        pending = int(row["c"]) if row else 0
    except Exception:
        connected = False
    return {
        "configured": pg_configured,
        "connected": connected,
        "engine": "postgres" if is_postgres() else "sqlite",
        "pending_sync_count": pending,
    }

router = APIRouter(prefix="/api", tags=["Realtime"])

@router.get("/events")
async def events_stream(request: Request, current: dict = Depends(get_current_user)):
    merchant_id = current["merchantId"]
    q = event_bus.subscribe()

    async def event_generator():
        # 1. Initial handshake
        yield ":connected\n\n"
        init_data = json.dumps({
            "type": "connected",
            "merchantId": merchant_id,
            "supabase": get_supabase_status(),
            "timestamp": now_iso()
        })
        yield f"data: {init_data}\n\n"

        # 2. Stream events with keepalive
        try:
            while True:
                if await request.is_disconnected():
                    break
                try:
                    event = await asyncio.wait_for(q.get(), timeout=20.0)
                    if not event.get('merchantId') or event['merchantId'] == merchant_id:
                        yield f"data: {json.dumps(event)}\n\n"
                except asyncio.TimeoutError:
                    yield ":keepalive\n\n"
        finally:
            event_bus.unsubscribe(q)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        }
    )

@router.get("/system/status")
def system_status(current: dict = Depends(get_current_user)):
    sup = get_supabase_status()
    count = event_bus.listener_count()
    return {
        "status": "ok",
        "db": "connected" if sup["connected"] else "degraded",
        "active_listeners": count,
        "supabase": sup,
        "realtime": {
            "active": True,
            "transport": "sse",
            "connected_clients": count,
        },
        "integrations": {
            "courier_configured": bool(os.getenv("STEADFAST_API_KEY")),
            "meta_configured": bool(os.getenv("META_ACCESS_TOKEN") and os.getenv("META_AD_ACCOUNT_ID")),
            "whatsapp_configured": bool(os.getenv("WHATSAPP_TOKEN") and os.getenv("WHATSAPP_PHONE_NUMBER_ID")),
            "supabase_configured": sup["configured"],
        }
    }
