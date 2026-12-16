"""Integration tests for REST API routes, authentication, RBAC, pairing rate limits, and approvals."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import create_app
from authentication import AuthManager
from config import ConfigManager
from database import Database


def _build_test_app(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("AI_MODE", "mock")
    monkeypatch.setenv("GEMINI_API_KEY", "")
    cfg = ConfigManager(settings_path=tmp_path / "settings.json")
    db = Database(tmp_path / "app.db")
    auth = AuthManager(pairing_ttl_seconds=600)
    app, socketio, services = create_app(config=cfg, database=db, auth_manager=auth)
    app.config["TESTING"] = True
    return app, socketio, services


def test_health_and_unauthorized_rejection(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    app, _, _ = _build_test_app(tmp_path, monkeypatch)
    client = app.test_client()

    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.get_json()["status"] == "ok"

    # Remote Wi-Fi client without token must be rejected everywhere protected
    remote = {"REMOTE_ADDR": "192.168.1.50"}
    for method, path in [
        ("GET", "/api/status"),
        ("GET", "/api/history"),
        ("GET", "/api/network"),
        ("GET", "/api/monitors"),
        ("GET", "/api/settings"),
        ("POST", "/api/monitor/start"),
        ("DELETE", "/api/history"),
        ("GET", "/api/devices"),
    ]:
        resp = client.open(path, method=method, environ_base=remote)
        assert resp.status_code == 401, f"Expected 401 for {method} {path}, got {resp.status_code}"

    # DNS rebinding attempt with spoofed Host header must NOT receive laptop cookie
    rebinding = client.get(
        "/api/auth/me",
        environ_base={"REMOTE_ADDR": "127.0.0.1"},
        headers={"Host": "evil.example.com"},
    )
    assert rebinding.status_code == 200
    assert rebinding.get_json()["authenticated"] is False


def test_pairing_rbac_approval_and_revocation(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    app, _, services = _build_test_app(tmp_path, monkeypatch)
    laptop_client = app.test_client()
    mobile_client = app.test_client()
    remote = {"REMOTE_ADDR": "192.168.1.77"}

    # Laptop loopback authenticates automatically and receives HttpOnly cookie
    me = laptop_client.get("/api/auth/me", environ_base={"REMOTE_ADDR": "127.0.0.1"}, headers={"Host": "127.0.0.1:5000"})
    assert me.status_code == 200
    assert me.get_json()["role"] == "laptop"

    # Verify laptop can read pairing code and network info
    net_res = laptop_client.get("/api/network", environ_base={"REMOTE_ADDR": "127.0.0.1"}, headers={"Host": "127.0.0.1:5000"})
    assert net_res.status_code == 200
    code = net_res.get_json()["pairing"]["pairing_code"]

    # Wrong code fails 5 times -> rate limited on 5th failure (429)
    for attempt in range(4):
        bad = mobile_client.post("/api/pair", json={"code": "000000" if code != "000000" else "111111"}, environ_base=remote)
        assert bad.status_code == 401
    locked = mobile_client.post("/api/pair", json={"code": "999999" if code != "999999" else "888888"}, environ_base=remote)
    assert locked.status_code == 429
    assert "retry_after" in locked.get_json()

    # Clear limiter via new remote IP and test manual approval workflow
    remote2 = {"REMOTE_ADDR": "192.168.1.88"}
    settings_upd = laptop_client.post(
        "/api/settings",
        json={"require_device_approval": True, "capture_interval": 3},
        environ_base={"REMOTE_ADDR": "127.0.0.1"},
        headers={"Host": "127.0.0.1:5000"},
    )
    assert settings_upd.status_code == 200
    assert settings_upd.get_json()["capture_interval"] == 3

    paired = mobile_client.post("/api/pair", json={"code": code, "device_name": "Pixel Test"}, environ_base=remote2)
    assert paired.status_code == 200
    mobile_token = paired.get_json()["token"]
    device_id = paired.get_json()["device"]["device_id"]
    assert paired.get_json()["device"]["status"] == "pending"

    headers_m = {"Authorization": f"Bearer {mobile_token}"}
    # Pending device blocked until approved
    pending_status = mobile_client.get("/api/status", headers=headers_m, environ_base=remote2)
    assert pending_status.status_code == 403
    assert pending_status.get_json()["code"] == "DEVICE_PENDING_APPROVAL"

    # Laptop approves device
    approved = laptop_client.post(
        f"/api/devices/{device_id}/approve",
        environ_base={"REMOTE_ADDR": "127.0.0.1"},
        headers={"Host": "127.0.0.1:5000"},
    )
    assert approved.status_code == 200

    # Mobile can now read status (sanitized!) & history, NOT laptop-only controls
    m_status = mobile_client.get("/api/status", headers=headers_m, environ_base=remote2)
    assert m_status.status_code == 200
    body = m_status.get_json()
    assert body["role"] == "mobile"
    assert "pairing" not in body
    assert "devices" not in body
    assert "settings" not in body

    assert mobile_client.post("/api/monitor/start", headers=headers_m, environ_base=remote2).status_code == 403
    assert mobile_client.get("/api/settings", headers=headers_m, environ_base=remote2).status_code == 403
    assert mobile_client.delete("/api/history", headers=headers_m, environ_base=remote2).status_code == 403

    # Revoke all immediately invalidates mobile token and rotates pairing code
    revoked = laptop_client.post(
        "/api/devices/revoke-all",
        environ_base={"REMOTE_ADDR": "127.0.0.1"},
        headers={"Host": "127.0.0.1:5000"},
    )
    assert revoked.status_code == 200
    assert revoked.get_json()["revoked_count"] == 1
    assert revoked.get_json()["pairing"]["pairing_code"] != code
    assert mobile_client.get("/api/status", headers=headers_m, environ_base=remote2).status_code == 401

    # Invalid ai_mode rejected
    bad_settings = laptop_client.post(
        "/api/settings",
        json={"ai_mode": "invalid_provider"},
        environ_base={"REMOTE_ADDR": "127.0.0.1"},
        headers={"Host": "127.0.0.1:5000"},
    )
    assert bad_settings.status_code == 400

    # Valid gemini_model + ollama settings accepted
    good_settings = laptop_client.post(
        "/api/settings",
        json={
            "ai_mode": "ollama",
            "gemini_model": "gemini-3.5-flash-lite",
            "auto_fallback_on_quota": True,
            "ollama_url": "http://127.0.0.1:11434",
            "ollama_model": "qwen2.5vl",
        },
        environ_base={"REMOTE_ADDR": "127.0.0.1"},
        headers={"Host": "127.0.0.1:5000"},
    )
    assert good_settings.status_code == 200
    assert good_settings.get_json()["ai_mode"] == "ollama"
    assert good_settings.get_json()["ollama_model"] == "qwen2.5vl"
    services["shutdown"]()


def test_spa_and_mobile_routes_serve_200(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    app, _, services = _build_test_app(tmp_path, monkeypatch)
    client = app.test_client()
    for path in ("/", "/mobile", "/sample-questions.html", "/favicon.svg"):
        resp = client.get(path, environ_base={"REMOTE_ADDR": "192.168.1.50"})
        assert resp.status_code == 200, f"Expected 200 for {path}, got {resp.status_code}"
    # Unknown API route still returns 404 JSON
    missing_api = client.get("/api/does-not-exist", environ_base={"REMOTE_ADDR": "192.168.1.50"})
    assert missing_api.status_code == 404
    assert missing_api.get_json()["code"] == "NOT_FOUND"
    services["shutdown"]()
