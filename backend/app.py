"""ScreenSense AI Flask + Socket.IO local server."""

from __future__ import annotations

import atexit
import logging
import os
import signal
import sys
from pathlib import Path
from typing import Any, Callable

from flask import Flask, Response, jsonify, make_response, request, send_from_directory
from flask_socketio import SocketIO

from ai_engine import AIEngine, AIEngineError
from authentication import (
    AuthManager,
    AuthPrincipal,
    DEVICE_COOKIE_NAME,
    LAPTOP_COOKIE_NAME,
    is_trusted_laptop_origin,
)
from config import ConfigManager, FRONTEND_DIST_DIR
from database import Database, utc_now_iso
from monitor_worker import MonitorWorker
from network_utils import get_network_info
from question_detector import QuestionDetector
from screen_capture import ScreenCaptureEngine, ScreenCaptureError
from socket_events import SocketHub

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("screensense")


def create_app(
    *,
    config: ConfigManager | None = None,
    database: Database | None = None,
    capture_engine: ScreenCaptureEngine | None = None,
    ai_engine: AIEngine | None = None,
    auth_manager: AuthManager | None = None,
    start_signal_handlers: bool = False,
) -> tuple[Flask, SocketIO, dict[str, Any]]:
    cfg = config or ConfigManager()
    db = database or Database(cfg.db_path)
    capture = capture_engine or ScreenCaptureEngine()
    detector = QuestionDetector()
    ai = ai_engine or AIEngine(cfg)
    auth = auth_manager or AuthManager(pairing_ttl_seconds=cfg.pairing_code_ttl_seconds)

    app = Flask(__name__, static_folder=None)
    app.config["SECRET_KEY"] = os.urandom(32).hex()
    app.config["JSON_SORT_KEYS"] = False

    cors_origins: str | list[str] = cfg.allow_origins if cfg.allow_origins else []
    socketio = SocketIO(
        app,
        async_mode="threading",
        cors_allowed_origins=cors_origins if cors_origins else None,
        ping_interval=20,
        ping_timeout=45,
        logger=False,
        engineio_logger=False,
    )

    hub = SocketHub(socketio=socketio, auth=auth, database=db, ai_engine=ai)
    worker = MonitorWorker(
        config=cfg,
        capture=capture,
        detector=detector,
        ai_engine=ai,
        database=db,
        on_event=hub.handle_worker_event,
    )
    hub.attach_worker(worker)

    def _error(message: str, status_code: int = 400, code: str = "BAD_REQUEST", extra: dict[str, Any] | None = None):
        payload: dict[str, Any] = {"error": message, "code": code}
        if extra:
            payload.update(extra)
        return jsonify(payload), status_code

    def _set_laptop_cookie_if_trusted(resp: Response) -> Response:
        if is_trusted_laptop_origin(request.remote_addr, request.host):
            resp.set_cookie(
                LAPTOP_COOKIE_NAME,
                auth.laptop_token,
                httponly=True,
                samesite="Strict",
                secure=cfg.tls_enabled,
                path="/",
            )
        return resp

    def _require_auth(*, laptop_only: bool = False) -> tuple[AuthPrincipal | None, tuple[Response, int] | None]:
        principal = auth.authenticate_request(request, require_approved=True)
        if principal is None:
            # Differentiate pending approval from completely unauthenticated device.
            pending = auth.authenticate_request(request, require_approved=False)
            if pending is not None and pending.status == "pending":
                return None, _error(
                    "Device is paired and waiting for approval on your laptop dashboard.",
                    403,
                    code="DEVICE_PENDING_APPROVAL",
                )
            return None, _error("Authentication required. Please pair your device first.", 401, code="UNAUTHORIZED")
        if laptop_only and principal.role != "laptop":
            return None, _error("This action is restricted to the laptop dashboard.", 403, code="FORBIDDEN")
        return principal, None

    @app.after_request
    def _security_headers(resp: Response) -> Response:
        resp.headers.setdefault("X-Content-Type-Options", "nosniff")
        resp.headers.setdefault("X-Frame-Options", "DENY")
        resp.headers.setdefault("Referrer-Policy", "same-origin")
        if request.path.startswith("/api/"):
            resp.headers["Cache-Control"] = "no-store"
        return resp

    # ------------------------------------------------------------------
    # Public / Auth / Pairing endpoints
    # ------------------------------------------------------------------

    @app.get("/api/health")
    def api_health():
        return jsonify(
            {
                "status": "ok",
                "app": "ScreenSense AI",
                "timestamp": utc_now_iso(),
                "ai_status": ai.get_status()["status"],
                "ai_mode": cfg.get_settings().ai_mode,
            }
        )

    @app.get("/api/auth/me")
    def api_auth_me():
        # Auto-issue HttpOnly laptop cookie strictly for direct loopback browser requests.
        trusted_laptop = is_trusted_laptop_origin(request.remote_addr, request.host)
        principal = auth.authenticate_request(request, require_approved=False)

        if principal is None and trusted_laptop:
            resp = make_response(
                jsonify(
                    {
                        "authenticated": True,
                        "role": "laptop",
                        "device": None,
                        "is_laptop_origin": True,
                    }
                )
            )
            return _set_laptop_cookie_if_trusted(resp)

        if principal is None:
            return jsonify(
                {
                    "authenticated": False,
                    "role": None,
                    "device": None,
                    "is_laptop_origin": trusted_laptop,
                }
            )

        device_info = auth.get_device(principal.device_id) if principal.device_id else None
        return jsonify(
            {
                "authenticated": principal.status == "approved",
                "role": principal.role,
                "status": principal.status,
                "device": device_info,
                "is_laptop_origin": trusted_laptop,
            }
        )

    @app.post("/api/pair")
    def api_pair():
        body = request.get_json(silent=True) or {}
        code = str(body.get("code", ""))
        device_name = str(body.get("device_name", "")).strip() or "Mobile Browser"
        settings = cfg.get_settings()

        ok, payload, status_code = auth.pair_device(
            code=code,
            device_name=device_name,
            ip_address=request.remote_addr or "unknown",
            user_agent=request.headers.get("User-Agent", ""),
            require_approval=settings.require_device_approval,
        )
        if not ok:
            return jsonify(payload), status_code

        hub.broadcast_devices_to_laptops()
        hub.broadcast_connection_status()

        resp = make_response(jsonify(payload), 200)
        resp.set_cookie(
            DEVICE_COOKIE_NAME,
            payload["token"],
            httponly=True,
            samesite="Lax",
            secure=cfg.tls_enabled,
            path="/",
            max_age=60 * 60 * 12,
        )
        return resp

    @app.post("/api/auth/logout")
    def api_logout():
        principal = auth.authenticate_request(request, require_approved=False)
        if principal and principal.role == "mobile" and principal.device_id:
            _, sids = auth.disconnect_device(principal.device_id)
            hub.revoke_sockets(sids, reason="Disconnected from mobile device.")
        resp = make_response(jsonify({"ok": True}))
        resp.delete_cookie(DEVICE_COOKIE_NAME, path="/")
        return resp

    @app.post("/api/pair/regenerate")
    def api_pair_regenerate():
        _, err = _require_auth(laptop_only=True)
        if err:
            return err
        pairing = auth.regenerate_pairing_code()
        return jsonify(pairing)

    # ------------------------------------------------------------------
    # Status, Network & Monitors
    # ------------------------------------------------------------------

    @app.get("/api/status")
    def api_status():
        principal, err = _require_auth(laptop_only=False)
        if err:
            return err
        assert principal is not None
        worker_status = worker.get_status()
        stats = db.get_stats()
        stats["connected_devices"] = auth.connected_device_count()
        ai_status = ai.get_status()

        payload: dict[str, Any] = {
            **worker_status,
            "ai": ai_status,
            "statistics": stats,
            "connected_devices": stats["connected_devices"],
            "role": principal.role,
        }
        if principal.role == "laptop":
            payload["pairing"] = auth.get_pairing_info()
            payload["devices"] = auth.list_devices()
            payload["capabilities"] = detector.get_capabilities()
            payload["settings"] = cfg.get_public_settings()
        return jsonify(payload)

    @app.get("/api/network")
    def api_network():
        _, err = _require_auth(laptop_only=True)
        if err:
            return err
        info = get_network_info(cfg.port, tls_enabled=cfg.tls_enabled)
        info["pairing"] = auth.get_pairing_info()
        info["connected_devices"] = auth.connected_device_count()
        return jsonify(info)

    @app.get("/api/monitors")
    def api_monitors():
        _, err = _require_auth(laptop_only=True)
        if err:
            return err
        try:
            monitors = capture.list_monitors()
        except ScreenCaptureError as exc:
            return _error(str(exc), 500, code="MONITOR_ERROR")
        return jsonify(
            {
                "monitors": monitors,
                "selected_monitor": cfg.get_settings().monitor_index,
                "region": cfg.get_settings().region,
            }
        )

    @app.get("/api/monitors/snapshot")
    def api_monitor_snapshot():
        _, err = _require_auth(laptop_only=True)
        if err:
            return err
        monitor_index = request.args.get("monitor_index", type=int) or cfg.get_settings().monitor_index
        try:
            snap = capture.capture_monitor_snapshot(monitor_index=monitor_index)
        except ScreenCaptureError as exc:
            return _error(str(exc), 500, code="CAPTURE_ERROR")
        resp = Response(snap["jpeg_bytes"], mimetype="image/jpeg")
        resp.headers["X-Monitor-Index"] = str(snap["monitor_index"])
        resp.headers["X-Original-Width"] = str(snap["original_width"])
        resp.headers["X-Original-Height"] = str(snap["original_height"])
        resp.headers["X-Snapshot-Width"] = str(snap["snapshot_width"])
        resp.headers["X-Snapshot-Height"] = str(snap["snapshot_height"])
        return resp

    @app.get("/api/preview")
    def api_preview():
        _, err = _require_auth(laptop_only=True)
        if err:
            return err
        if not cfg.get_settings().allow_preview:
            return _error("Local screen preview is disabled in settings.", 403, code="PREVIEW_DISABLED")
        jpeg_bytes, ts = worker.get_preview_jpeg()
        if not jpeg_bytes:
            return _error("No preview frame captured yet.", 404, code="NO_PREVIEW")
        resp = Response(jpeg_bytes, mimetype="image/jpeg")
        resp.headers["X-Preview-Timestamp"] = str(ts)
        return resp

    # ------------------------------------------------------------------
    # Monitoring Controls
    # ------------------------------------------------------------------

    @app.post("/api/monitor/start")
    def api_monitor_start():
        _, err = _require_auth(laptop_only=True)
        if err:
            return err
        return jsonify(worker.start())

    @app.post("/api/monitor/pause")
    def api_monitor_pause():
        _, err = _require_auth(laptop_only=True)
        if err:
            return err
        return jsonify(worker.pause())

    @app.post("/api/monitor/resume")
    def api_monitor_resume():
        _, err = _require_auth(laptop_only=True)
        if err:
            return err
        return jsonify(worker.resume())

    @app.post("/api/monitor/stop")
    def api_monitor_stop():
        _, err = _require_auth(laptop_only=True)
        if err:
            return err
        return jsonify(worker.stop())

    @app.post("/api/monitor/capture-once")
    def api_monitor_capture_once():
        _, err = _require_auth(laptop_only=True)
        if err:
            return err
        try:
            result = worker.trigger_capture_once()
        except ScreenCaptureError as exc:
            return _error(str(exc), 500, code="CAPTURE_ERROR")
        return jsonify(result)

    # ------------------------------------------------------------------
    # Settings & AI Test
    # ------------------------------------------------------------------

    @app.get("/api/settings")
    def api_get_settings():
        _, err = _require_auth(laptop_only=True)
        if err:
            return err
        data = cfg.get_public_settings()
        data["capabilities"] = detector.get_capabilities()
        data["ai"] = ai.get_status()
        return jsonify(data)

    @app.post("/api/settings")
    def api_update_settings():
        _, err = _require_auth(laptop_only=True)
        if err:
            return err
        body = request.get_json(silent=True)
        if not isinstance(body, dict):
            return _error("Request body must be a JSON object.", 400, code="INVALID_PAYLOAD")
        try:
            updated = cfg.update_settings(body)
        except (ValueError, TypeError) as exc:
            return _error(str(exc), 400, code="INVALID_SETTINGS")
        worker.on_settings_changed(set(body.keys()))
        hub.broadcast_connection_status()
        updated["capabilities"] = detector.get_capabilities()
        updated["ai"] = ai.get_status()
        return jsonify(updated)

    @app.post("/api/ai/test")
    def api_ai_test():
        _, err = _require_auth(laptop_only=True)
        if err:
            return err
        overrides = request.get_json(silent=True)
        if overrides is not None and not isinstance(overrides, dict):
            overrides = None
        try:
            result = ai.test_connection(overrides=overrides)
            return jsonify(result)
        except AIEngineError as exc:
            return _error(str(exc), 502 if exc.code != "API_KEY_MISSING" else 400, code=exc.code)

    # ------------------------------------------------------------------
    # Statistics, History & Latest Answers
    # ------------------------------------------------------------------

    @app.get("/api/stats")
    def api_stats():
        _, err = _require_auth(laptop_only=False)
        if err:
            return err
        stats = db.get_stats()
        stats["connected_devices"] = auth.connected_device_count()
        return jsonify(stats)

    @app.get("/api/answers/latest")
    def api_answers_latest():
        _, err = _require_auth(laptop_only=False)
        if err:
            return err
        batch = worker.get_latest_batch()
        return jsonify({"questions": batch, "count": len(batch)})

    @app.get("/api/history")
    def api_history():
        _, err = _require_auth(laptop_only=False)
        if err:
            return err
        search = request.args.get("search", "")
        qtype = request.args.get("type", "")
        limit = request.args.get("limit", default=50, type=int)
        offset = request.args.get("offset", default=0, type=int)
        return jsonify(db.list_history(search=search, question_type=qtype, limit=limit, offset=offset))

    @app.delete("/api/history")
    def api_clear_history():
        _, err = _require_auth(laptop_only=True)
        if err:
            return err
        deleted = db.clear_history()
        worker.reset_latest_cache()
        hub.broadcast_history_updated()
        stats = db.get_stats()
        stats["connected_devices"] = auth.connected_device_count()
        socketio.emit("statistics_updated", stats, to="laptops")
        socketio.emit("statistics_updated", stats, to="mobiles")
        return jsonify({"ok": True, "deleted": deleted})

    @app.delete("/api/history/<entry_id>")
    def api_delete_history_item(entry_id: str):
        _, err = _require_auth(laptop_only=True)
        if err:
            return err
        deleted = db.delete_entry(entry_id)
        if not deleted:
            return _error("History entry not found.", 404, code="NOT_FOUND")
        hub.broadcast_history_updated()
        return jsonify({"ok": True, "deleted_id": entry_id})

    # ------------------------------------------------------------------
    # Paired Device Management
    # ------------------------------------------------------------------

    @app.get("/api/devices")
    def api_list_devices():
        _, err = _require_auth(laptop_only=True)
        if err:
            return err
        return jsonify(
            {
                "devices": auth.list_devices(),
                "connected_devices": auth.connected_device_count(),
            }
        )

    @app.post("/api/devices/<device_id>/approve")
    def api_approve_device(device_id: str):
        _, err = _require_auth(laptop_only=True)
        if err:
            return err
        device = auth.approve_device(device_id)
        if not device:
            return _error("Device not found.", 404, code="NOT_FOUND")
        hub.broadcast_devices_to_laptops()
        hub.broadcast_connection_status()
        return jsonify({"ok": True, "device": device})

    @app.delete("/api/devices/<device_id>")
    def api_disconnect_device(device_id: str):
        _, err = _require_auth(laptop_only=True)
        if err:
            return err
        removed, sids = auth.disconnect_device(device_id)
        if not removed:
            return _error("Device not found.", 404, code="NOT_FOUND")
        hub.revoke_sockets(sids, reason="Disconnected by laptop dashboard.")
        return jsonify({"ok": True, "device_id": device_id})

    @app.post("/api/devices/revoke-all")
    def api_revoke_all_devices():
        _, err = _require_auth(laptop_only=True)
        if err:
            return err
        count, sids = auth.revoke_all_devices()
        auth.regenerate_pairing_code()
        hub.revoke_sockets(sids, reason="All device sessions were revoked by laptop.")
        return jsonify({"ok": True, "revoked_count": count, "pairing": auth.get_pairing_info()})

    # ------------------------------------------------------------------
    # Frontend SPA static serving (single production-style server)
    # ------------------------------------------------------------------

    @app.route("/", defaults={"path": ""})
    @app.route("/<path:path>")
    def serve_spa(path: str):
        if path.startswith("api/"):
            return _error("API endpoint not found.", 404, code="NOT_FOUND")
        if FRONTEND_DIST_DIR.exists():
            candidate = (FRONTEND_DIST_DIR / path).resolve()
            try:
                candidate.relative_to(FRONTEND_DIST_DIR.resolve())
                if path and candidate.is_file():
                    resp = make_response(send_from_directory(str(FRONTEND_DIST_DIR), path))
                    return _set_laptop_cookie_if_trusted(resp) if path.endswith(".html") else resp
            except ValueError:
                pass
            index_file = FRONTEND_DIST_DIR / "index.html"
            if index_file.exists():
                resp = make_response(send_from_directory(str(FRONTEND_DIST_DIR), "index.html"))
                return _set_laptop_cookie_if_trusted(resp)
        return (
            "<h1>ScreenSense AI Backend Running</h1>"
            "<p>Frontend build not found in <code>frontend/dist</code>. Run <code>setup.bat</code> or <code>npm run build</code> inside <code>frontend/</code>.</p>",
            200,
        )

    def shutdown() -> None:
        worker.shutdown()

    atexit.register(shutdown)

    if start_signal_handlers:
        def _handle_sig(signum: int, _frame: Any) -> None:
            logger.info("Received signal %s — shutting down ScreenSense AI gracefully...", signum)
            shutdown()
            sys.exit(0)

        for sig_name in ("SIGINT", "SIGTERM"):
            sig = getattr(signal, sig_name, None)
            if sig is not None:
                try:
                    signal.signal(sig, _handle_sig)
                except ValueError:
                    pass

    services = {
        "config": cfg,
        "database": db,
        "capture": capture,
        "detector": detector,
        "ai_engine": ai,
        "auth": auth,
        "hub": hub,
        "worker": worker,
        "shutdown": shutdown,
    }
    return app, socketio, services


def main() -> None:
    import socket

    app, socketio, services = create_app(start_signal_handlers=True)
    cfg: ConfigManager = services["config"]
    auth: AuthManager = services["auth"]

    if cfg.host in ("0.0.0.0", "127.0.0.1", "localhost"):
        probe = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            probe.settimeout(0.3)
            if probe.connect_ex(("127.0.0.1", cfg.port)) == 0:
                print(
                    f"\n[ERROR] Port {cfg.port} is already in use by another process.\n"
                    f"Close the older ScreenSense AI server window (or change PORT in backend/.env) and try again.\n"
                )
                services["shutdown"]()
                sys.exit(1)
        finally:
            probe.close()
    net = get_network_info(cfg.port, tls_enabled=cfg.tls_enabled)
    pairing = auth.get_pairing_info()

    print("\n" + "=" * 64)
    print("  ScreenSense AI Server")
    print("=" * 64)
    print(f"  Laptop Dashboard : {net['laptop_url']}")
    print(f"  Mobile Access URL: {net['mobile_url']}")
    print(f"  Pairing Code     : {pairing['pairing_code']} (expires in {pairing['ttl_seconds'] // 60} min)")
    print(f"  AI Mode          : {cfg.get_settings().ai_mode.upper()}")
    if cfg.get_settings().ai_mode == "gemini":
        key_state = "CONFIGURED" if cfg.has_gemini_api_key else "MISSING (set GEMINI_API_KEY in backend/.env)"
        print(f"  Gemini Model     : {cfg.gemini_model} [{key_state}]")
    print(f"  Sample Quiz Page : {net['laptop_url']}/sample-questions.html")
    print("=" * 64 + "\n")

    ssl_context = (cfg.ssl_cert_file, cfg.ssl_key_file) if cfg.tls_enabled else None
    try:
        socketio.run(
            app,
            host=cfg.host,
            port=cfg.port,
            debug=False,
            use_reloader=False,
            allow_unsafe_werkzeug=True,
            ssl_context=ssl_context,
        )
    finally:
        services["shutdown"]()


if __name__ == "__main__":
    main()
