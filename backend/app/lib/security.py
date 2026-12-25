"""
URL validation, SSRF protection, and symmetric secret encryption helpers.
"""
import base64
import hashlib
import hmac
import ipaddress
import os
import re
import secrets
import socket
import threading
import time as _time
from collections import OrderedDict
from typing import Any, Optional
from urllib.parse import urlparse
from app.lib.logger import get_logger

_ENC_PREFIX = "enc:v1:"
_DEV_FALLBACK_KEY = "nirvul360-dev-token-key-change-in-production"
_logger = get_logger("security")
_warned_dev_key = False


def _encryption_master_key() -> bytes:
    global _warned_dev_key
    raw = (
        os.getenv("TOKEN_ENCRYPTION_KEY")
        or os.getenv("APP_SECRET")
        or os.getenv("SHOPIFY_CLIENT_SECRET")
    )
    if not raw:
        env_name = (os.getenv("APP_ENV") or os.getenv("ENV") or os.getenv("NODE_ENV") or "development").strip().lower()
        if env_name == "production":
            raise RuntimeError("CRITICAL: TOKEN_ENCRYPTION_KEY or APP_SECRET must be set in production.")
        if not _warned_dev_key:
            _logger.warning("Using development fallback encryption key; configure TOKEN_ENCRYPTION_KEY before production deployment.")
            _warned_dev_key = True
        raw = _DEV_FALLBACK_KEY
    return hashlib.sha256(raw.encode("utf-8")).digest()


def sanitize_csv_cell(value: Any) -> Any:
    """Neutralize spreadsheet formula injection payloads on exported CSV string cells."""
    if value is None or isinstance(value, (int, float, bool)):
        return value
    s = str(value)
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return f"'{s}"
    return s


MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB


async def read_upload_bytes_limited(upload_file: Any, max_bytes: int = MAX_UPLOAD_BYTES) -> bytes:
    """Read an uploaded FastAPI UploadFile in chunks, enforcing a strict max size cap."""
    from fastapi import HTTPException
    chunks = []
    total = 0
    chunk_size = 1024 * 1024
    while True:
        chunk = await upload_file.read(chunk_size)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=413,
                detail=f"Uploaded file exceeds maximum allowed size of {max_bytes // (1024 * 1024)} MB.",
            )
        chunks.append(chunk)
    return b"".join(chunks)


def _keystream(enc_key: bytes, nonce: bytes, length: int) -> bytes:
    out = bytearray()
    counter = 0
    while len(out) < length:
        block = hashlib.sha256(enc_key + nonce + counter.to_bytes(4, "big")).digest()
        out.extend(block)
        counter += 1
    return bytes(out[:length])


def encrypt_secret(plaintext: Optional[str]) -> str:
    """Encrypt an integration credential at rest using authenticated symmetric encryption."""
    if not plaintext:
        return ""
    if plaintext.startswith(_ENC_PREFIX):
        return plaintext
    master = _encryption_master_key()
    enc_key = hashlib.sha256(master + b"|enc").digest()
    mac_key = hashlib.sha256(master + b"|mac").digest()
    nonce = secrets.token_bytes(16)
    pt_bytes = plaintext.encode("utf-8")
    ks = _keystream(enc_key, nonce, len(pt_bytes))
    ct = bytes(a ^ b for a, b in zip(pt_bytes, ks))
    tag = hmac.new(mac_key, nonce + ct, hashlib.sha256).digest()
    return (
        _ENC_PREFIX
        + base64.urlsafe_b64encode(nonce).decode("ascii")
        + ":"
        + base64.urlsafe_b64encode(ct).decode("ascii")
        + ":"
        + base64.urlsafe_b64encode(tag).decode("ascii")
    )


def decrypt_secret(stored: Optional[str]) -> str:
    """Decrypt a stored credential; returns legacy unencrypted values as-is."""
    if not stored:
        return ""
    if not str(stored).startswith(_ENC_PREFIX):
        return str(stored)
    payload = str(stored)[len(_ENC_PREFIX):]
    parts = payload.split(":")
    if len(parts) != 3:
        raise ValueError("Invalid encrypted secret format")
    nonce = base64.urlsafe_b64decode(parts[0].encode("ascii"))
    ct = base64.urlsafe_b64decode(parts[1].encode("ascii"))
    tag = base64.urlsafe_b64decode(parts[2].encode("ascii"))
    master = _encryption_master_key()
    enc_key = hashlib.sha256(master + b"|enc").digest()
    mac_key = hashlib.sha256(master + b"|mac").digest()
    expected_tag = hmac.new(mac_key, nonce + ct, hashlib.sha256).digest()
    if not hmac.compare_digest(tag, expected_tag):
        raise ValueError("Encrypted secret integrity check failed")
    ks = _keystream(enc_key, nonce, len(ct))
    pt = bytes(a ^ b for a, b in zip(ct, ks))
    return pt.decode("utf-8")


def normalize_myshopify_domain(raw: Optional[str]) -> Optional[str]:
    """Extracts and validates a canonical `store-name.myshopify.com` domain if present."""
    if not raw:
        return None
    s = raw.strip().lower()
    if "://" in s:
        s = urlparse(s).hostname or ""
    else:
        s = s.split("/")[0].split(":")[0]
    s = s.strip(".")
    if re.match(r"^[a-z0-9][a-z0-9-]*\.myshopify\.com$", s):
        return s
    return None


def _is_blocked_ip(ip_str: str) -> bool:
    try:
        ip_obj = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    return bool(
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    )


def validate_store_url(raw_url: str) -> str:
    """
    Normalizes and validates a user-supplied store URL.
    Rejects non-HTTP(S) schemes and explicit localhost / internal / metadata IPs.
    Allows `.local` domains in config for dev/testing fallback.
    """
    url = (raw_url or "").strip().rstrip("/")
    if not url:
        raise ValueError("Store URL is required")
    if "://" not in url:
        url = f"https://{url}"

    parsed = urlparse(url)
    if parsed.scheme.lower() not in ("http", "https"):
        raise ValueError("Only http:// or https:// store URLs are allowed")

    host = (parsed.hostname or "").strip().lower()
    if not host:
        raise ValueError("Store URL must include a valid hostname")

    if host in ("localhost", "ip6-localhost", "metadata.google.internal") or host.endswith(".internal"):
        raise ValueError("Internal or loopback hostnames are not permitted")

    if _is_blocked_ip(host):
        raise ValueError("Private, loopback, or link-local IP addresses are not permitted")

    return url


def is_safe_outbound_url(url: str) -> bool:
    """
    Verifies right before an outbound HTTP call that the URL uses HTTP/HTTPS
    and none of its DNS-resolved IPs belong to private, loopback, or metadata ranges.
    """
    try:
        parsed = urlparse(url)
    except Exception:
        return False

    if parsed.scheme.lower() not in ("http", "https"):
        return False

    host = (parsed.hostname or "").strip().lower()
    if not host or host in ("localhost", "ip6-localhost", "metadata.google.internal"):
        return False
    if host.endswith(".local") or host.endswith(".internal"):
        return False
    if _is_blocked_ip(host):
        return False

    port = parsed.port or (443 if parsed.scheme.lower() == "https" else 80)
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror:
        # Unresolvable hostname: allow caller to gracefully engage simulated fallback without failing open
        return False
    except Exception:
        return False

    if not infos:
        return False

    for info in infos:
        sockaddr = info[4]
        ip_str = sockaddr[0] if sockaddr else ""
        if _is_blocked_ip(ip_str):
            return False

    return True


def get_client_ip(request: Any) -> str:
    """Extracts client IP cleanly, honoring X-Forwarded-For when present."""
    forwarded = (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
    if forwarded:
        return forwarded
    return request.client.host if getattr(request, "client", None) else "unknown"


class SlidingWindowLimiter:
    """Thread-safe bounded in-memory sliding-window rate limiter."""

    def __init__(self, max_requests: int, window_seconds: int, max_keys: int = 5000):
        self.max_requests = max(1, int(max_requests))
        self.window_seconds = max(1, int(window_seconds))
        self.max_keys = max(10, int(max_keys))
        self._lock = threading.Lock()
        self._buckets: "OrderedDict[str, list]" = OrderedDict()

    def _prune(self, key: str, now: float) -> list:
        cutoff = now - self.window_seconds
        hits = [t for t in self._buckets.get(key, []) if t > cutoff]
        self._buckets[key] = hits
        self._buckets.move_to_end(key)
        while len(self._buckets) > self.max_keys:
            self._buckets.popitem(last=False)
        return hits

    def check(self, key: str, detail: str = "rate limit exceeded", increment: bool = True) -> None:
        from fastapi import HTTPException

        now = _time.time()
        with self._lock:
            hits = self._prune(key, now)
            if len(hits) >= self.max_requests:
                raise HTTPException(status_code=429, detail=detail)
            if increment:
                hits.append(now)

    def record(self, key: str) -> None:
        now = _time.time()
        with self._lock:
            hits = self._prune(key, now)
            hits.append(now)

    def clear(self, key: str) -> None:
        with self._lock:
            self._buckets.pop(key, None)
