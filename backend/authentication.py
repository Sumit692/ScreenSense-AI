"""Device pairing, session token authentication, rate limiting, and host access control."""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import secrets
import threading
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any

from flask import Request

LAPTOP_COOKIE_NAME = "ss_laptop_token"
DEVICE_COOKIE_NAME = "ss_device_token"
LOCAL_HOSTNAMES = {"localhost", "127.0.0.1", "::1"}


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def is_loopback_ip(ip_str: str | None) -> bool:
    if not ip_str:
        return False
    try:
        addr = ipaddress.ip_address(ip_str)
        if addr.is_loopback:
            return True
        if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped is not None:
            return addr.ipv4_mapped.is_loopback
        return False
    except ValueError:
        return ip_str in ("127.0.0.1", "::1", "localhost")


def _extract_hostname(host_header: str | None) -> str:
    if not host_header:
        return ""
    host = host_header.strip()
    if host.startswith("["):
        end = host.find("]")
        return host[1:end].lower() if end > 0 else host.lower()
    return host.split(":", 1)[0].lower()


def is_trusted_laptop_origin(remote_addr: str | None, host_header: str | None) -> bool:
    """True only for direct loopback connections with a loopback Host header (prevents DNS rebinding)."""
    return is_loopback_ip(remote_addr) and _extract_hostname(host_header) in LOCAL_HOSTNAMES


@dataclass
class DeviceSession:
    device_id: str
    device_name: str
    user_agent: str
    ip_address: str
    token_hash: str
    status: str = "approved"  # "approved" | "pending"
    paired_at: str = field(default_factory=lambda: _utc_now().isoformat())
    last_seen: str = field(default_factory=lambda: _utc_now().isoformat())
    active_sockets: set[str] = field(default_factory=set)

    def to_public_dict(self) -> dict[str, Any]:
        return {
            "device_id": self.device_id,
            "device_name": self.device_name,
            "ip_address": self.ip_address,
            "user_agent": self.user_agent[:120],
            "status": self.status,
            "connected": len(self.active_sockets) > 0,
            "socket_count": len(self.active_sockets),
            "paired_at": self.paired_at,
            "last_seen": self.last_seen,
        }


@dataclass
class AuthPrincipal:
    role: str  # "laptop" | "mobile"
    device_id: str | None = None
    device_name: str = "Laptop Dashboard"
    status: str = "approved"


class PairingRateLimiter:
    """Sliding-window failed-attempt limiter per client IP."""

    def __init__(self, max_attempts: int = 5, window_seconds: int = 60, lockout_seconds: int = 60) -> None:
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self.lockout_seconds = lockout_seconds
        self._failures: dict[str, list[float]] = {}
        self._lockouts: dict[str, float] = {}

    def check(self, ip: str) -> tuple[bool, int]:
        now = time.monotonic()
        until = self._lockouts.get(ip, 0.0)
        if until > now:
            return False, int(round(until - now)) + 1
        return True, 0

    def record_failure(self, ip: str) -> int:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        attempts = [t for t in self._failures.get(ip, []) if t >= cutoff]
        attempts.append(now)
        self._failures[ip] = attempts
        if len(attempts) >= self.max_attempts:
            self._lockouts[ip] = now + self.lockout_seconds
            self._failures.pop(ip, None)
            return self.lockout_seconds
        return 0

    def clear(self, ip: str) -> None:
        self._failures.pop(ip, None)
        self._lockouts.pop(ip, None)


class AuthManager:
    """Manages local laptop session token, temporary pairing codes, and paired mobile devices."""

    def __init__(self, pairing_ttl_seconds: int = 600) -> None:
        self._lock = threading.RLock()
        self.pairing_ttl_seconds = max(60, int(pairing_ttl_seconds))
        self.laptop_token: str = secrets.token_urlsafe(32)
        self._laptop_token_hash: str = _hash_token(self.laptop_token)
        self._pairing_code: str = ""
        self._pairing_expires_at: datetime = _utc_now()
        self._devices_by_id: dict[str, DeviceSession] = {}
        self._device_id_by_token_hash: dict[str, str] = {}
        self._rate_limiter = PairingRateLimiter(max_attempts=5, window_seconds=60, lockout_seconds=60)
        self.regenerate_pairing_code()

    def _ensure_pairing_code_unlocked(self) -> None:
        if not self._pairing_code or _utc_now() >= self._pairing_expires_at:
            self._pairing_code = f"{secrets.randbelow(900000) + 100000:06d}"
            self._pairing_expires_at = _utc_now() + timedelta(seconds=self.pairing_ttl_seconds)

    def regenerate_pairing_code(self) -> dict[str, Any]:
        with self._lock:
            prev = self._pairing_code
            new_code = f"{secrets.randbelow(900000) + 100000:06d}"
            while new_code == prev:
                new_code = f"{secrets.randbelow(900000) + 100000:06d}"
            self._pairing_code = new_code
            self._pairing_expires_at = _utc_now() + timedelta(seconds=self.pairing_ttl_seconds)
            return self.get_pairing_info()

    def get_pairing_info(self) -> dict[str, Any]:
        with self._lock:
            self._ensure_pairing_code_unlocked()
            remaining = max(0, int((self._pairing_expires_at - _utc_now()).total_seconds()))
            return {
                "pairing_code": self._pairing_code,
                "expires_at": self._pairing_expires_at.isoformat(),
                "expires_in_seconds": remaining,
                "ttl_seconds": self.pairing_ttl_seconds,
            }

    def pair_device(
        self,
        *,
        code: str,
        device_name: str,
        ip_address: str,
        user_agent: str,
        require_approval: bool = False,
    ) -> tuple[bool, dict[str, Any], int]:
        cleaned_code = "".join(ch for ch in str(code or "") if ch.isdigit())
        safe_name = (str(device_name or "").strip() or "Mobile Device")[:60]
        safe_ip = str(ip_address or "unknown")[:64]

        with self._lock:
            allowed, retry_after = self._rate_limiter.check(safe_ip)
            if not allowed:
                return (
                    False,
                    {
                        "error": f"Too many failed pairing attempts. Try again in {retry_after}s.",
                        "code": "RATE_LIMITED",
                        "retry_after": retry_after,
                    },
                    429,
                )

            if _utc_now() >= self._pairing_expires_at or not self._pairing_code:
                self._ensure_pairing_code_unlocked()
                self._rate_limiter.record_failure(safe_ip)
                return (
                    False,
                    {
                        "error": "Pairing code expired. Please enter the new code displayed on your laptop.",
                        "code": "PAIRING_CODE_EXPIRED",
                    },
                    401,
                )

            if len(cleaned_code) != 6 or not hmac.compare_digest(cleaned_code, self._pairing_code):
                lockout = self._rate_limiter.record_failure(safe_ip)
                msg = (
                    f"Too many failed attempts. Locked for {lockout}s."
                    if lockout
                    else "Invalid pairing code. Check the 6-digit code shown on your laptop."
                )
                return (
                    False,
                    {
                        "error": msg,
                        "code": "INVALID_PAIRING_CODE",
                        **({"retry_after": lockout} if lockout else {}),
                    },
                    429 if lockout else 401,
                )

            self._rate_limiter.clear(safe_ip)
            token = secrets.token_urlsafe(32)
            token_hash = _hash_token(token)
            device_id = f"dev_{uuid.uuid4().hex[:10]}"
            status = "pending" if require_approval else "approved"

            session = DeviceSession(
                device_id=device_id,
                device_name=safe_name,
                user_agent=str(user_agent or ""),
                ip_address=safe_ip,
                token_hash=token_hash,
                status=status,
            )
            self._devices_by_id[device_id] = session
            self._device_id_by_token_hash[token_hash] = device_id
            return (
                True,
                {
                    "token": token,
                    "device": session.to_public_dict(),
                },
                200,
            )

    def authenticate_token(
        self,
        token: str | None,
        *,
        remote_addr: str | None = None,
        host_header: str | None = None,
        allow_laptop: bool = True,
        require_approved: bool = True,
    ) -> AuthPrincipal | None:
        if not token:
            return None
        token_hash = _hash_token(token.strip())

        if allow_laptop and hmac.compare_digest(token_hash, self._laptop_token_hash):
            if is_trusted_laptop_origin(remote_addr, host_header):
                return AuthPrincipal(role="laptop", device_id=None, device_name="Laptop Dashboard", status="approved")
            return None

        with self._lock:
            device_id = self._device_id_by_token_hash.get(token_hash)
            if not device_id:
                return None
            session = self._devices_by_id.get(device_id)
            if not session:
                return None
            if require_approved and session.status != "approved":
                return None
            session.last_seen = _utc_now().isoformat()
            return AuthPrincipal(
                role="mobile",
                device_id=session.device_id,
                device_name=session.device_name,
                status=session.status,
            )

    def authenticate_request(
        self, req: Request, *, require_approved: bool = True
    ) -> AuthPrincipal | None:
        # 1. Explicit Authorization: Bearer <token>
        auth_header = req.headers.get("Authorization", "")
        if auth_header.lower().startswith("bearer "):
            bearer_token = auth_header[7:].strip()
            principal = self.authenticate_token(
                bearer_token,
                remote_addr=req.remote_addr,
                host_header=req.host,
                allow_laptop=True,
                require_approved=require_approved,
            )
            if principal:
                return principal

        # 2. Device session cookie
        device_cookie = req.cookies.get(DEVICE_COOKIE_NAME)
        if device_cookie:
            principal = self.authenticate_token(
                device_cookie,
                remote_addr=req.remote_addr,
                host_header=req.host,
                allow_laptop=False,
                require_approved=require_approved,
            )
            if principal:
                return principal

        # 3. Laptop host cookie (strictly loopback + local Host header)
        laptop_cookie = req.cookies.get(LAPTOP_COOKIE_NAME)
        if laptop_cookie:
            principal = self.authenticate_token(
                laptop_cookie,
                remote_addr=req.remote_addr,
                host_header=req.host,
                allow_laptop=True,
                require_approved=require_approved,
            )
            if principal:
                return principal

        return None

    def approve_device(self, device_id: str) -> dict[str, Any] | None:
        with self._lock:
            session = self._devices_by_id.get(device_id)
            if not session:
                return None
            session.status = "approved"
            session.last_seen = _utc_now().isoformat()
            return session.to_public_dict()

    def disconnect_device(self, device_id: str) -> tuple[bool, list[str]]:
        with self._lock:
            session = self._devices_by_id.pop(device_id, None)
            if not session:
                return False, []
            self._device_id_by_token_hash.pop(session.token_hash, None)
            return True, list(session.active_sockets)

    def revoke_all_devices(self) -> tuple[int, list[str]]:
        with self._lock:
            sockets: list[str] = []
            count = len(self._devices_by_id)
            for session in self._devices_by_id.values():
                sockets.extend(session.active_sockets)
            self._devices_by_id.clear()
            self._device_id_by_token_hash.clear()
            return count, sockets

    def register_socket(self, device_id: str, sid: str) -> dict[str, Any] | None:
        with self._lock:
            session = self._devices_by_id.get(device_id)
            if not session:
                return None
            session.active_sockets.add(sid)
            session.last_seen = _utc_now().isoformat()
            return session.to_public_dict()

    def unregister_socket(self, device_id: str, sid: str) -> None:
        with self._lock:
            session = self._devices_by_id.get(device_id)
            if session:
                session.active_sockets.discard(sid)
                session.last_seen = _utc_now().isoformat()

    def list_devices(self) -> list[dict[str, Any]]:
        with self._lock:
            return [
                s.to_public_dict()
                for s in sorted(
                    self._devices_by_id.values(), key=lambda d: d.paired_at, reverse=True
                )
            ]

    def get_device(self, device_id: str) -> dict[str, Any] | None:
        with self._lock:
            session = self._devices_by_id.get(device_id)
            return session.to_public_dict() if session else None

    def connected_device_count(self) -> int:
        with self._lock:
            return sum(1 for s in self._devices_by_id.values() if s.status == "approved" and s.active_sockets)

    def paired_device_count(self) -> int:
        with self._lock:
            return sum(1 for s in self._devices_by_id.values() if s.status == "approved")
