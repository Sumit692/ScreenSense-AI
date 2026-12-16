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


def test_gemini_auto_fallback_on_quota(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    cfg = _make_config(tmp_path, monkeypatch, key="test-secret-key-123456", mode="gemini")
    cfg.update_settings(
        {
            "gemini_model": "gemini-4-hydrogen",
            "auto_fallback_on_quota": True,
            "backup_gemini_models": ["gemini-3.5-flash-lite", "gemini-3.8-flash"],
            "cooldown_seconds": 0.0,
            "max_requests_per_minute": 10,
        }
    )
    engine = AIEngine(cfg)

    called_models: list[str] = []

    class FakeModels:
        def generate_content(self, *, model, contents, config):
            called_models.append(model)
            if model == "gemini-4-hydrogen":
                raise RuntimeError("429 RESOURCE_EXHAUSTED: GenerateRequestsPerDayPerProjectPerModel-FreeTier")
            return SimpleNamespace(text='{"has_question": false, "questions": []}')

    engine._get_client = lambda: SimpleNamespace(models=FakeModels())  # type: ignore[method-assign]

    out1 = engine.analyze_image(b"img1", max_retries=0)
    assert out1.model == "gemini-3.5-flash-lite"
    assert out1.used_backup is True
    assert called_models == ["gemini-4-hydrogen", "gemini-3.5-flash-lite"]

    # Second call skips already-exhausted gemini-4-hydrogen directly!
    called_models.clear()
    out2 = engine.analyze_image(b"img2", max_retries=0)
    assert out2.model == "gemini-3.5-flash-lite"
    assert out2.used_backup is True
    assert called_models == ["gemini-3.5-flash-lite"]

    # When auto_fallback_on_quota is False, primary exhaustion raises immediately without fallback
    cfg.update_settings({"auto_fallback_on_quota": False})
    engine._exhausted_models_until.clear()
    with pytest.raises(AIEngineError) as exc_info:
        engine.analyze_image(b"img3", max_retries=0)
    assert exc_info.value.code == "QUOTA_EXHAUSTED"


def test_ollama_local_mode_and_connection_test(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    cfg = _make_config(tmp_path, monkeypatch, key="", mode="ollama")
    cfg.update_settings({"ollama_url": "http://127.0.0.1:11434", "ollama_model": "qwen2.5vl"})
    engine = AIEngine(cfg)
    assert engine.get_status()["status"] == "ollama_ready"

    class FakeHttpResponse:
        def __init__(self, status_code: int, payload: dict):
            self.status_code = status_code
            self._payload = payload
            self.text = str(payload)

        def json(self):
            return self._payload

        def raise_for_status(self):
            if self.status_code >= 400:
                raise RuntimeError(f"HTTP {self.status_code}")

    class FakeHttpxClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def get(self, url):
            assert url.endswith("/api/tags")
            return FakeHttpResponse(200, {"models": [{"name": "qwen2.5vl:latest"}]})

        def post(self, url, json):
            assert url.endswith("/api/chat")
            assert json["model"] == "qwen2.5vl"
            assert len(json["messages"][1]["images"]) == 1
            return FakeHttpResponse(
                200,
                {
                    "message": {
                        "content": '{"has_question": true, "questions": [{"question": "2+2?", "question_type": "Mathematical", "options": [], "answer": "4", "explanation": "2+2=4", "confidence": "high"}]}'
                    }
                },
            )

    monkeypatch.setattr("ai_engine.httpx.Client", FakeHttpxClient)
    test_res = engine.test_connection()
    assert test_res["ok"] is True
    assert test_res["ai_mode"] == "ollama"

    out = engine.analyze_image(b"fakejpeg")
    assert out.source_mode == "ollama"
    assert out.model == "qwen2.5vl"
    assert out.result.questions[0].answer == "4"
