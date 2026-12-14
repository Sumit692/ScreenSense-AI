"""Unit tests for SQLite database persistence and statistics."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from database import Database


def test_database_crud_and_stats(tmp_path: Path) -> None:
    db = Database(tmp_path / "test.db")

    q1 = db.save_question(
        batch_id="batch_1",
        question="What is 2 + 2?",
        fingerprint="fp_math_1",
        question_type="Mathematical",
        options=[],
        answer="4",
        explanation="Adding 2 and 2 equals 4.",
        detailed_explanation="$2 + 2 = 4$",
        confidence="high",
        source_mode="gemini",
        response_time_ms=1200,
    )
    assert q1["id"] > 0
    assert q1["answer"] == "4"
    assert q1["detailed_explanation"] == "$2 + 2 = 4$"

    q2 = db.save_question(
        batch_id="batch_1",
        question="Which structure is FIFO?",
        fingerprint="fp_mcq_1",
        question_type="MCQ",
        options=["A. Stack", "B. Queue"],
        answer="B. Queue",
        explanation="Queue removes the oldest element first.",
        confidence="high",
        source_mode="gemini",
        response_time_ms=1800,
    )

    found = db.find_by_fingerprint("fp_mcq_1", source_mode="gemini")
    assert found is not None
    assert found["question_id"] == q2["question_id"]
    assert db.find_by_fingerprint("fp_mcq_1", source_mode="mock") is None

    batch = db.get_latest_batch()
    assert len(batch) == 2

    search_res = db.list_history(search="FIFO")
    assert search_res["total"] == 1
    assert search_res["items"][0]["question_type"] == "MCQ"

    type_res = db.list_history(question_type="Mathematical")
    assert type_res["total"] == 1

    db.increment_stat("total_questions_detected", 2)
    db.increment_stat("total_questions_answered", 2)
    db.increment_stat("duplicate_questions_skipped", 1)
    db.increment_stat("ai_api_requests", 1)
    db.record_latency(1200)
    db.record_latency(1800)

    stats = db.get_stats()
    assert stats["total_questions_detected"] == 2
    assert stats["avg_response_time_ms"] == 1500
    assert stats["history_count"] == 2

    assert db.delete_entry(q1["id"]) is True
    assert db.delete_entry(999999) is False
    assert db.list_history()["total"] == 1

    deleted = db.clear_history()
    assert deleted == 1
    assert db.list_history()["total"] == 0
