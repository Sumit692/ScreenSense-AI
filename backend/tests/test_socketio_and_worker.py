"""Integration tests for Socket.IO auth, real-time broadcast, reconnect recovery, and worker lifecycle."""

from __future__ import annotations

import io
import sys
import time
from pathlib import Path
from unittest.mock import MagicMock

import pytest
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from ai_engine import AnalysisOutput, DetectedQuestion, ScreenAnalysisResult
from app import create_app
from authentication import AuthManager
from config import ConfigManager
from database import Database
from screen_capture import CapturedFrame


def _make_fake_frame(color: tuple[int, int, int], rect: tuple[int, int, int, int]) -> CapturedFrame:
    img = Image.new("RGB", (640, 360), color)
    ImageDraw.Draw(img).rectangle(rect, fill=(255, 255, 255))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=80)
    data = buf.getvalue()
    return CapturedFrame(
        image=img,
        jpeg_bytes=data,
        preview_jpeg_bytes=data,
        width=640,
        height=360,
        original_width=1920,
        original_height=1080,
        monitor_index=1,
        region=None,
        captured_at=time.time(),
        capture_ms=5,
    )


def test_socketio_auth_and_realtime_answer_delivery(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_MODE", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    cfg = ConfigManager(settings_path=tmp_path / "settings.json")
    cfg.update_settings({"capture_interval": 1, "stability_frames": 1, "allow_preview": False})
    db = Database(tmp_path / "sock.db")
    auth = AuthManager()

    # Fake capture that returns a single changed frame then identical frames
    frame1 = _make_fake_frame((15, 25, 50), (50, 50, 500, 200))
    fake_capture = MagicMock()
    fake_capture.list_monitors.return_value = [
        {"index": 1, "name": "Display 1 (Primary)", "left": 0, "top": 0, "width": 1920, "height": 1080, "is_primary": True}
    ]
    fake_capture.capture_frame.return_value = frame1

    # Fake AI engine returning 2 questions on one screen
    fake_ai = MagicMock()
    fake_ai.get_status.return_value = {
        "ai_mode": "gemini",
        "model": "gemini-4-hydrogen",
        "status": "ready",
        "configured": True,
        "sdk_installed": True,
        "message": "Ready",
    }
    fake_ai.analyze_image.return_value = AnalysisOutput(
        result=ScreenAnalysisResult(
            has_question=True,
            questions=[
                DetectedQuestion(
                    question="What is 3 * 7?",
                    question_type="Mathematical",
                    options=[],
                    answer="21",
                    explanation="3 multiplied by 7 is 21.",
                    detailed_explanation="$3 \\times 7 = 21$",
                    confidence="high",
                ),
                DetectedQuestion(
                    question="Which is a Python immutable type?",
                    question_type="MCQ",
                    options=["A. list", "B. dict", "C. tuple", "D. set"],
                    answer="C. tuple",
                    explanation="Tuples cannot be modified in place.",
                    confidence="high",
                ),
            ],
        ),
        response_time_ms=420,
        source_mode="gemini",
        model="gemini-4-hydrogen",
    )

    app, socketio, services = create_app(
        config=cfg,
        database=db,
        capture_engine=fake_capture,
        ai_engine=fake_ai,
        auth_manager=auth,
    )
    app.config["TESTING"] = True

    # Unauthorized Socket.IO connection must fail
    unauth_sio = socketio.test_client(app, auth={"token": "bogus"})
    assert not unauth_sio.is_connected()

    # Pair a mobile device
    code = auth.get_pairing_info()["pairing_code"]
    ok, pair_data, _ = auth.pair_device(
        code=code, device_name="Phone QA", ip_address="192.168.1.90", user_agent="iOS"
    )
    assert ok
    mobile_token = pair_data["token"]

    mobile_sio = socketio.test_client(app, auth={"token": mobile_token})
    assert mobile_sio.is_connected()
    # Clear initial sync events
    initial_events = [e["name"] for e in mobile_sio.get_received()]
    assert "connection_status" in initial_events
    assert "monitoring_status" in initial_events

    # Start worker, wait briefly for analysis broadcast
    worker = services["worker"]
    assert worker.start()["monitoring_state"] == "running"

    received_answers = []
    deadline = time.time() + 4.0
    while time.time() < deadline:
        events = mobile_sio.get_received()
        for ev in events:
            if ev["name"] == "answer_generated":
                received_answers.extend(ev["args"])
        if received_answers:
            break
        time.sleep(0.1)

    assert len(received_answers) >= 1
    payload = received_answers[0]
    assert len(payload["questions"]) == 2
    assert "jpeg_bytes" not in payload  # Raw screenshots NEVER broadcast!

    # Wait briefly to confirm duplicate/unchanged frames don't re-call AI
    time.sleep(1.3)
    assert fake_ai.analyze_image.call_count == 1

    # Pause -> Resume -> Stop lifecycle
    assert worker.pause()["monitoring_state"] == "paused"
    assert worker.resume()["monitoring_state"] == "running"
    assert worker.stop()["monitoring_state"] == "stopped"

    # Reconnect mobile client and verify latest answer is restored automatically
    mobile_sio.disconnect()
    reconnected_sio = socketio.test_client(app, auth={"token": mobile_token})
    assert reconnected_sio.is_connected()
    restored_events = [e for e in reconnected_sio.get_received() if e["name"] == "answer_generated"]
    assert len(restored_events) == 1
    assert restored_events[0]["args"][0]["restored"] is True
    assert len(restored_events[0]["args"][0]["questions"]) == 2

    reconnected_sio.disconnect()
    services["shutdown"]()


def test_visual_frame_cache_avoids_repeat_ai_calls(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_MODE", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    cfg = ConfigManager(settings_path=tmp_path / "settings.json")
    cfg.update_settings({"capture_interval": 1, "stability_frames": 1, "cache_enabled": True})
    db = Database(tmp_path / "framecache.db")
    auth = AuthManager()

    # Build two distinct high-contrast frames
    frame_a = _make_fake_frame((15, 25, 50), (40, 40, 260, 300))
    frame_b = _make_fake_frame((220, 230, 245), (340, 50, 600, 310))

    fake_capture = MagicMock()
    fake_capture.list_monitors.return_value = [
        {"index": 1, "name": "Display 1 (Primary)", "left": 0, "top": 0, "width": 1920, "height": 1080, "is_primary": True}
    ]

    fake_ai = MagicMock()
    fake_ai.get_status.return_value = {
        "ai_mode": "gemini",
        "model": "gemini-3.5-flash-lite",
        "status": "ready",
        "configured": True,
        "sdk_installed": True,
        "message": "Ready",
    }

    def fake_analyze(_jpeg, ocr_hint=""):
        idx = fake_ai.analyze_image.call_count
        return AnalysisOutput(
            result=ScreenAnalysisResult(
                has_question=True,
                questions=[
                    DetectedQuestion(
                        question=f"Question {idx}?",
                        question_type="Technical",
                        options=[],
                        answer=f"Answer {idx}",
                        explanation=f"Explanation {idx}",
                        confidence="high",
                    )
                ],
            ),
            response_time_ms=100,
            source_mode="gemini",
            model="gemini-3.5-flash-lite",
        )

    fake_ai.analyze_image.side_effect = fake_analyze

    _, _, services = create_app(
        config=cfg,
        database=db,
        capture_engine=fake_capture,
        ai_engine=fake_ai,
        auth_manager=auth,
    )
    worker = services["worker"]
    worker._state = "running"
    from monitor_worker import PendingJob

    # Frame A -> calls AI (call 1)
    worker._process_job(PendingJob(frame=frame_a, force=False))
    assert fake_ai.analyze_image.call_count == 1
    assert worker.get_latest_batch()[0]["question"] == "Question 1?"

    # Frame B -> calls AI (call 2)
    worker._process_job(PendingJob(frame=frame_b, force=False))
    assert fake_ai.analyze_image.call_count == 2
    assert worker.get_latest_batch()[0]["question"] == "Question 2?"

    # Return to Frame A -> MUST hit visual frame cache with 0 extra AI calls!
    worker._process_job(PendingJob(frame=frame_a, force=False))
    assert fake_ai.analyze_image.call_count == 2
    latest = worker.get_latest_batch()
    assert latest[0]["question"] == "Question 1?"
    assert latest[0]["cached"] is True

    # Clear history also clears frame_cache
    assert db.clear_history() == 2
    assert db.list_frame_cache(source_mode="gemini") == []
    services["shutdown"]()
