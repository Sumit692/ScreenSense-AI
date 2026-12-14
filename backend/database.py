"""SQLite persistence layer for ScreenSense AI answer history and statistics."""

from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class Database:
    """Thread-safe SQLite database storing answer history without raw screenshots."""

    def __init__(self, db_path: Path | str) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self.init_db()

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(str(self.db_path), timeout=15.0, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA journal_mode=WAL;")
            conn.execute("PRAGMA foreign_keys=ON;")
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def init_db(self) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS answer_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    question_id TEXT NOT NULL UNIQUE,
                    batch_id TEXT NOT NULL,
                    question_text TEXT NOT NULL,
                    fingerprint TEXT NOT NULL,
                    question_type TEXT NOT NULL,
                    options_json TEXT NOT NULL DEFAULT '[]',
                    answer TEXT NOT NULL,
                    explanation TEXT NOT NULL,
                    detailed_explanation TEXT NOT NULL DEFAULT '',
                    confidence TEXT NOT NULL DEFAULT 'medium',
                    uncertainty_note TEXT NOT NULL DEFAULT '',
                    source_mode TEXT NOT NULL DEFAULT 'gemini',
                    response_time_ms INTEGER NOT NULL DEFAULT 0,
                    cached_hit INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );
                """
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_history_fingerprint ON answer_history (fingerprint);"
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_history_batch_id ON answer_history (batch_id);"
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_history_created_at ON answer_history (created_at DESC);"
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS statistics (
                    key TEXT PRIMARY KEY,
                    value REAL NOT NULL DEFAULT 0
                );
                """
            )
            for key in (
                "total_questions_detected",
                "total_questions_answered",
                "duplicate_questions_skipped",
                "ai_api_requests",
                "total_response_time_ms",
                "latency_sample_count",
            ):
                conn.execute(
                    "INSERT OR IGNORE INTO statistics (key, value) VALUES (?, 0);",
                    (key,),
                )

    @staticmethod
    def _row_to_dict(row: sqlite3.Row) -> dict[str, Any]:
        try:
            options = json.loads(row["options_json"] or "[]")
            if not isinstance(options, list):
                options = []
        except json.JSONDecodeError:
            options = []
        return {
            "id": row["id"],
            "question_id": row["question_id"],
            "batch_id": row["batch_id"],
            "question": row["question_text"],
            "fingerprint": row["fingerprint"],
            "question_type": row["question_type"],
            "options": [str(opt) for opt in options],
            "answer": row["answer"],
            "explanation": row["explanation"],
            "detailed_explanation": row["detailed_explanation"] or row["explanation"],
            "confidence": row["confidence"],
            "uncertainty_note": row["uncertainty_note"] or "",
            "source_mode": row["source_mode"],
            "response_time_ms": int(row["response_time_ms"]),
            "cached": bool(row["cached_hit"]),
            "created_at": row["created_at"],
        }

    def save_question(
        self,
        *,
        batch_id: str,
        question: str,
        fingerprint: str,
        question_type: str,
        options: list[str],
        answer: str,
        explanation: str,
        detailed_explanation: str = "",
        confidence: str = "medium",
        uncertainty_note: str = "",
        source_mode: str = "gemini",
        response_time_ms: int = 0,
        cached_hit: bool = False,
        question_id: str | None = None,
        created_at: str | None = None,
    ) -> dict[str, Any]:
        qid = question_id or f"q_{uuid.uuid4().hex[:12]}"
        ts = created_at or utc_now_iso()
        opts_json = json.dumps(options, ensure_ascii=False)
        detailed = detailed_explanation or explanation
        with self._lock, self._connect() as conn:
            cursor = conn.execute(
                """
                INSERT INTO answer_history (
                    question_id, batch_id, question_text, fingerprint, question_type,
                    options_json, answer, explanation, detailed_explanation, confidence,
                    uncertainty_note, source_mode, response_time_ms, cached_hit, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                """,
                (
                    qid,
                    batch_id,
                    question,
                    fingerprint,
                    question_type,
                    opts_json,
                    answer,
                    explanation,
                    detailed,
                    confidence,
                    uncertainty_note,
                    source_mode,
                    int(max(0, response_time_ms)),
                    1 if cached_hit else 0,
                    ts,
                ),
            )
            row = conn.execute(
                "SELECT * FROM answer_history WHERE id = ?;", (cursor.lastrowid,)
            ).fetchone()
            return self._row_to_dict(row)

    def find_by_fingerprint(
        self, fingerprint: str, *, source_mode: str | None = None
    ) -> dict[str, Any] | None:
        if not fingerprint:
            return None
        with self._lock, self._connect() as conn:
            if source_mode:
                row = conn.execute(
                    """
                    SELECT * FROM answer_history
                    WHERE fingerprint = ? AND source_mode = ?
                    ORDER BY id DESC LIMIT 1;
                    """,
                    (fingerprint, source_mode),
                ).fetchone()
            else:
                row = conn.execute(
                    """
                    SELECT * FROM answer_history
                    WHERE fingerprint = ?
                    ORDER BY id DESC LIMIT 1;
                    """,
                    (fingerprint,),
                ).fetchone()
            return self._row_to_dict(row) if row else None

    def list_history(
        self,
        *,
        search: str = "",
        question_type: str = "",
        limit: int = 50,
        offset: int = 0,
    ) -> dict[str, Any]:
        safe_limit = max(1, min(200, int(limit)))
        safe_offset = max(0, int(offset))
        clauses: list[str] = []
        params: list[Any] = []

        if search.strip():
            like = f"%{search.strip()}%"
            clauses.append("(question_text LIKE ? OR answer LIKE ? OR explanation LIKE ?)")
            params.extend([like, like, like])
        if question_type.strip() and question_type.strip().lower() != "all":
            clauses.append("LOWER(question_type) = LOWER(?)")
            params.append(question_type.strip())

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        with self._lock, self._connect() as conn:
            total_row = conn.execute(
                f"SELECT COUNT(*) AS cnt FROM answer_history {where_sql};",
                params,
            ).fetchone()
            rows = conn.execute(
                f"""
                SELECT * FROM answer_history
                {where_sql}
                ORDER BY id DESC
                LIMIT ? OFFSET ?;
                """,
                [*params, safe_limit, safe_offset],
            ).fetchall()
        return {
            "items": [self._row_to_dict(r) for r in rows],
            "total": int(total_row["cnt"]) if total_row else 0,
            "limit": safe_limit,
            "offset": safe_offset,
        }

    def get_latest_batch(self) -> list[dict[str, Any]]:
        with self._lock, self._connect() as conn:
            latest = conn.execute(
                "SELECT batch_id FROM answer_history ORDER BY id DESC LIMIT 1;"
            ).fetchone()
            if not latest:
                return []
            rows = conn.execute(
                "SELECT * FROM answer_history WHERE batch_id = ? ORDER BY id ASC;",
                (latest["batch_id"],),
            ).fetchall()
            return [self._row_to_dict(r) for r in rows]

    def delete_entry(self, entry_id: str | int) -> bool:
        with self._lock, self._connect() as conn:
            if isinstance(entry_id, int) or str(entry_id).isdigit():
                cursor = conn.execute(
                    "DELETE FROM answer_history WHERE id = ?;", (int(entry_id),)
                )
            else:
                cursor = conn.execute(
                    "DELETE FROM answer_history WHERE question_id = ?;", (str(entry_id),)
                )
            return cursor.rowcount > 0

    def clear_history(self) -> int:
        with self._lock, self._connect() as conn:
            cursor = conn.execute("DELETE FROM answer_history;")
            return int(cursor.rowcount)

    def increment_stat(self, key: str, delta: float = 1.0) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO statistics (key, value) VALUES (?, ?)
                ON CONFLICT(key) DO UPDATE SET value = value + excluded.value;
                """,
                (key, float(delta)),
            )

    def record_latency(self, response_time_ms: int) -> None:
        ms = float(max(0, response_time_ms))
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO statistics (key, value) VALUES ('total_response_time_ms', ?)
                ON CONFLICT(key) DO UPDATE SET value = value + excluded.value;
                """,
                (ms,),
            )
            conn.execute(
                """
                INSERT INTO statistics (key, value) VALUES ('latency_sample_count', 1)
                ON CONFLICT(key) DO UPDATE SET value = value + 1;
                """
            )

    def get_stats(self) -> dict[str, Any]:
        with self._lock, self._connect() as conn:
            rows = conn.execute("SELECT key, value FROM statistics;").fetchall()
            history_count_row = conn.execute("SELECT COUNT(*) AS cnt FROM answer_history;").fetchone()
        raw = {row["key"]: float(row["value"]) for row in rows}
        samples = int(raw.get("latency_sample_count", 0))
        total_ms = float(raw.get("total_response_time_ms", 0.0))
        avg_ms = int(round(total_ms / samples)) if samples > 0 else 0
        return {
            "total_questions_detected": int(raw.get("total_questions_detected", 0)),
            "total_questions_answered": int(raw.get("total_questions_answered", 0)),
            "duplicate_questions_skipped": int(raw.get("duplicate_questions_skipped", 0)),
            "ai_api_requests": int(raw.get("ai_api_requests", 0)),
            "avg_response_time_ms": avg_ms,
            "history_count": int(history_count_row["cnt"]) if history_count_row else 0,
        }
