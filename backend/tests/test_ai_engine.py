"""Unit tests for Gemini AI engine validation, retries, rate limits, and explicit mock mode."""

from __future__ import annotations

import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from ai_engine import AIEngine, AIEngineError, _sanitize_error_message
from config import ConfigManager


def _make_config(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, *, key: str = "", mode: str = "gemini") -> ConfigManager:
    monkeypatch.setenv("GEMINI_API_KEY", key)
    monkeypatch.setenv("GEMINI_MODEL", "gemini-4-hydrogen")
    monkeypatch.setenv("AI_MODE", mode)
    return ConfigManager(settings_path=tmp_path / "settings.json")


def test_missing_api_key_never_falls_back_to_mock(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    cfg = _make_config(tmp_path, monkeypatch, key="", mode="gemini")
    engine = AIEngine(cfg)
    assert engine.get_status()["status"] == "unconfigured"
    with pytest.raises(AIEngineError) as exc_info:
        engine.analyze_image(b"\xff\xd8\xff\xe0fakejpeg")
    assert exc_info.value.code == "API_KEY_MISSING"


def test_explicit_mock_mode_labeled_clearly(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    cfg = _make_config(tmp_path, monkeypatch, key="", mode="mock")
    engine = AIEngine(cfg)
    assert engine.get_status()["status"] == "mock_ready"
    out = engine.analyze_image(b"\xff\xd8\xff\xe0fakejpeg")
    assert out.source_mode == "mock"
    assert out.result.has_question is True
    assert len(out.result.questions) >= 1
    assert "Mock" in out.result.questions[0].uncertainty_note


def test_validate_response_text_cases() -> None:
    # Valid fenced JSON with multiple questions
    raw = """```json
    {
      "has_question": true,
      "questions": [
        {
          "question": "Q1: 5 + 7 = ?",
          "question_type": "Mathematical",
          "options": [],
          "answer": "12",
          "explanation": "Add 5 and 7.",
          "confidence": "high"
        },
        {
          "question": "Q2: HTTP GET is idempotent?",
          "question_type": "True/False",
          "options": ["True", "False"],
          "answer": "True",
          "explanation": "GET should not modify server state.",
          "confidence": "high"
        }
      ]
    }
    ```"""
    parsed = AIEngine.validate_response_text(raw)
    assert parsed.has_question is True
    assert len(parsed.questions) == 2

    # Empty / invalid JSON / schema mismatch
    with pytest.raises(AIEngineError):
        AIEngine.validate_response_text("")
    with pytest.raises(AIEngineError):
        AIEngine.validate_response_text("not json at all")
    with pytest.raises(AIEngineError):
        AIEngine.validate_response_text('{"wrong_field": 123}')


def test_transient_retry_and_rate_limit(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    cfg = _make_config(tmp_path, monkeypatch, key="test-secret-key-123456", mode="gemini")
    cfg.update_settings({"cooldown_seconds": 0.0, "max_requests_per_minute": 2})
    engine = AIEngine(cfg)

    fake_client = MagicMock()
    good_resp = SimpleNamespace(
        text='{"has_question": false, "questions": []}'
    )
    fake_client.models.generate_content.side_effect = [
        RuntimeError("503 Service Unavailable"),
        good_resp,
        good_resp,
    ]
    engine._get_client = lambda: fake_client  # type: ignore[method-assign]
    monkeypatch.setattr("ai_engine.time.sleep", lambda _s: None)

    out1 = engine.analyze_image(b"img1", max_retries=2)
    assert out1.result.has_question is False
    assert fake_client.models.generate_content.call_count == 2

    out2 = engine.analyze_image(b"img2", max_retries=1)
    assert out2.source_mode == "gemini"

    # Third request inside 60s hits local rate limiter (limit=2)
    with pytest.raises(AIEngineError) as exc_info:
        engine.analyze_image(b"img3", max_retries=0)
    assert exc_info.value.code == "LOCAL_RATE_LIMIT"


def test_error_message_redacts_api_key() -> None:
    leaked = "Failed calling https://api.example.com?key=AIzaSySecret1234567890abcdefghij with mysecretkey"
    cleaned = _sanitize_error_message(leaked, "mysecretkey")
    assert "mysecretkey" not in cleaned
    assert "AIzaSySecret1234567890abcdefghij" not in cleaned
    assert "[REDACTED]" in cleaned
