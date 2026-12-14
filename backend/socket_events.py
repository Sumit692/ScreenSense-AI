"""Socket.IO authentication, room management, and real-time broadcasting."""

from __future__ import annotations

from typing import Any

from flask import request
from flask_socketio import SocketIO, disconnect, join_room

from ai_engine import AIEngine
from authentication import AuthManager, DEVICE_COOKIE_NAME, LAPTOP_COOKIE_NAME
from database import Database, utc_now_iso
from monitor_worker import MonitorWorker


class SocketHub:
    """Centralized authenticated Socket.IO event hub."""

    def __init__(
        self,
        *,
        socketio: SocketIO,
        auth: AuthManager,
        database: Database,
        ai_engine: AIEngine,
    ) -> None:
        self.socketio = socketio
        self.auth = auth
        self.database = database
        self.ai_engine = ai_engine
        self.worker: MonitorWorker | None = None
        self._sid_meta: dict[str, dict[str, Any]] = {}
        self._register_handlers()

    def attach_worker(self, worker: MonitorWorker) -> None:
        self.worker = worker

    def _authenticate_socket(self, auth_data: Any) -> Any:
        token: str | None = None
        if isinstance(auth_data, dict):
            raw = auth_data.get("token")
            if isinstance(raw, str) and raw.strip():
                token = raw.strip()

        if not token:
            auth_header = request.headers.get("Authorization", "")
            if auth_header.lower().startswith("bearer "):
                token = auth_header[7:].strip()

        if not token:
            token = request.cookies.get(DEVICE_COOKIE_NAME) or request.cookies.get(LAPTOP_COOKIE_NAME)

        return self.auth.authenticate_token(
            token,
            remote_addr=request.remote_addr,
            host_header=request.host,
            allow_laptop=True,
            require_approved=True,
        )

    def _register_handlers(self) -> None:
        @self.socketio.on("connect")
        def handle_connect(auth_data: Any = None):
            principal = self._authenticate_socket(auth_data)
            if principal is None:
                return False  # Reject unauthenticated or unapproved Socket.IO clients

            sid = request.sid
            self._sid_meta[sid] = {
                "role": principal.role,
                "device_id": principal.device_id,
                "device_name": principal.device_name,
            }

            if principal.role == "laptop":
                join_room("laptops")
            else:
                join_room("mobiles")
                if principal.device_id:
                    join_room(f"device:{principal.device_id}")
                    self.auth.register_socket(principal.device_id, sid)

            self._emit_sync_snapshot(sid, principal.role)
            self.broadcast_connection_status()
            self.broadcast_devices_to_laptops()
            return True

        @self.socketio.on("disconnect")
        def handle_disconnect():
            sid = request.sid
            meta = self._sid_meta.pop(sid, None)
            if meta and meta.get("device_id"):
                self.auth.unregister_socket(meta["device_id"], sid)
                self.broadcast_connection_status()
                self.broadcast_devices_to_laptops()

        @self.socketio.on("request_sync")
        def handle_request_sync():
            sid = request.sid
            meta = self._sid_meta.get(sid)
            if not meta:
                disconnect()
                return
            self._emit_sync_snapshot(sid, meta["role"])

    def _emit_sync_snapshot(self, sid: str, role: str) -> None:
        connected_count = self.auth.connected_device_count()
        self.socketio.emit(
            "connection_status",
            {
                "connected": True,
                "role": role,
                "connected_devices": connected_count,
                "ai": self.ai_engine.get_status(),
                "timestamp": utc_now_iso(),
            },
            to=sid,
        )
        if self.worker:
            status = self.worker.get_status()
            self.socketio.emit("monitoring_status", status, to=sid)
            latest_batch = status.get("latest_batch") or []
            if latest_batch:
                self.socketio.emit(
                    "answer_generated",
                    {
                        "batch_id": latest_batch[0].get("batch_id", ""),
                        "questions": latest_batch,
                        "source_mode": latest_batch[0].get("source_mode", "gemini"),
                        "model": self.ai_engine.get_status().get("model", ""),
                        "response_time_ms": latest_batch[0].get("response_time_ms", 0),
                        "timestamp": latest_batch[0].get("created_at", utc_now_iso()),
                        "restored": True,
                    },
                    to=sid,
                )
        stats = self.database.get_stats()
        stats["connected_devices"] = connected_count
        self.socketio.emit("statistics_updated", stats, to=sid)

    def handle_worker_event(self, event: str, payload: dict[str, Any]) -> None:
        if event == "statistics_updated":
            enriched = dict(payload)
            enriched["connected_devices"] = self.auth.connected_device_count()
            self.socketio.emit(event, enriched, to="laptops")
            self.socketio.emit(event, enriched, to="mobiles")
            return
        # Never broadcast raw screenshot frames over Socket.IO; all worker payloads are metadata/text only.
        self.socketio.emit(event, payload, to="laptops")
        self.socketio.emit(event, payload, to="mobiles")

    def broadcast_connection_status(self) -> None:
        connected_count = self.auth.connected_device_count()
        base = {
            "connected_devices": connected_count,
            "ai": self.ai_engine.get_status(),
            "timestamp": utc_now_iso(),
        }
        self.socketio.emit("connection_status", {**base, "connected": True}, to="laptops")
        self.socketio.emit("connection_status", {**base, "connected": True}, to="mobiles")
        stats = self.database.get_stats()
        stats["connected_devices"] = connected_count
        self.socketio.emit("statistics_updated", stats, to="laptops")
        self.socketio.emit("statistics_updated", stats, to="mobiles")

    def broadcast_devices_to_laptops(self) -> None:
        self.socketio.emit(
            "devices_updated",
            {
                "devices": self.auth.list_devices(),
                "connected_devices": self.auth.connected_device_count(),
                "timestamp": utc_now_iso(),
            },
            to="laptops",
        )

    def broadcast_history_updated(self) -> None:
        payload = {"timestamp": utc_now_iso()}
        self.socketio.emit("history_updated", payload, to="laptops")
        self.socketio.emit("history_updated", payload, to="mobiles")

    def revoke_sockets(self, sids: list[str], reason: str = "Session revoked by laptop.") -> None:
        for sid in sids:
            try:
                self.socketio.emit("session_revoked", {"reason": reason}, to=sid)
                self.socketio.server.disconnect(sid)
            except Exception:
                pass
            self._sid_meta.pop(sid, None)
        self.broadcast_connection_status()
        self.broadcast_devices_to_laptops()
