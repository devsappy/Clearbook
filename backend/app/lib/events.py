"""
Real-time Event Broadcaster: Thread-safe pub-sub for Server-Sent Events (SSE).
"""
import asyncio
import threading
from typing import Dict, Any, Optional, Tuple, Set
from datetime import datetime, timezone


class EventBroadcaster:
    def __init__(self):
        self._lock = threading.Lock()
        self._listeners: Set[Tuple[asyncio.AbstractEventLoop, asyncio.Queue]] = set()

    def subscribe(self) -> asyncio.Queue:
        loop = asyncio.get_running_loop()
        q: asyncio.Queue = asyncio.Queue(maxsize=100)
        with self._lock:
            self._listeners.add((loop, q))
        return q

    def unsubscribe(self, q: asyncio.Queue):
        with self._lock:
            self._listeners = {(lp, jq) for lp, jq in self._listeners if jq is not q}

    def listener_count(self) -> int:
        with self._lock:
            return len(self._listeners)

    def broadcast(self, event_type: str, payload: Dict[str, Any] = None, merchant_id: Optional[int] = None):
        event = {
            "type": event_type,
            "payload": payload or {},
            "merchantId": merchant_id,
            "timestamp": datetime.now(timezone.utc).isoformat()
        }
        with self._lock:
            listeners = list(self._listeners)

        dead: Set[Tuple[asyncio.AbstractEventLoop, asyncio.Queue]] = set()
        for loop, q in listeners:
            if loop.is_closed():
                dead.add((loop, q))
                continue
            try:
                cur_loop = asyncio.get_running_loop()
            except RuntimeError:
                cur_loop = None

            def _push(target_q=q, item=event, entry=(loop, q)):
                try:
                    target_q.put_nowait(item)
                except asyncio.QueueFull:
                    with self._lock:
                        self._listeners.discard(entry)

            try:
                if cur_loop is loop:
                    _push()
                else:
                    loop.call_soon_threadsafe(_push)
            except Exception:
                dead.add((loop, q))

        if dead:
            with self._lock:
                self._listeners.difference_update(dead)
        return event

    def emit(self, event_data: Dict[str, Any]):
        if not isinstance(event_data, dict):
            return None
        event_type = event_data.get("type", "update")
        merchant_id = event_data.get("merchantId") or event_data.get("merchant_id")
        return self.broadcast(event_type, payload=event_data, merchant_id=merchant_id)

    def publish(self, event_data: Dict[str, Any]):
        return self.emit(event_data)


event_bus = EventBroadcaster()
