"""Background screen monitoring worker with latest-frame-wins queue and non-blocking AI analysis."""

from __future__ import annotations

import threading
import time
import uuid
from dataclasses import dataclass
from typing import Any, Callable

from ai_engine import AIEngine, AIEngineError
from config import ConfigManager
from database import Database, utc_now_iso
from question_detector import (
    QuestionDetector,
    compute_frame_hashes,
    compute_question_fingerprint,
    match_frame_cache,
    text_similarity,
)
from screen_capture import CapturedFrame, ScreenCaptureEngine, ScreenCaptureError


@dataclass
class PendingJob:
    frame: CapturedFrame
    force: bool = False


class MonitorWorker:
    """Coordinates periodic screen capture and sequential non-overlapping AI analysis."""

    def __init__(
        self,
        *,
        config: ConfigManager,
        capture: ScreenCaptureEngine,
        detector: QuestionDetector,
        ai_engine: AIEngine,
        database: Database,
        on_event: Callable[[str, dict[str, Any]], None] | None = None,
    ) -> None:
        self.config = config
        self.capture = capture
        self.detector = detector
        self.ai_engine = ai_engine
        self.database = database
        self._on_event = on_event or (lambda _event, _payload: None)

        self._state_lock = threading.RLock()
        self._queue_cond = threading.Condition()
        self._stop_event = threading.Event()
        self._wake_capture_event = threading.Event()

        self._state: str = "stopped"  # "stopped" | "running" | "paused"
        self._processing_status: str = "idle"  # "idle" | "capturing" | "analyzing" | "waiting_question" | "error"
        self._processing_detail: str = "Monitoring is stopped."
        self._last_capture_at: str | None = None
        self._last_error: dict[str, Any] | None = None
        self._last_preview_jpeg: bytes = b""
        self._last_preview_at: float = 0.0
        self._pending_job: PendingJob | None = None
        self._recent_fingerprints: dict[str, float] = {}
        self._recent_questions: list[tuple[str, float]] = []
        self._latest_batch: list[dict[str, Any]] = self.database.get_latest_batch()

        self._capture_thread: threading.Thread | None = None
        self._processor_thread: threading.Thread | None = None
        self._started_threads = False

    def _emit(self, event: str, payload: dict[str, Any]) -> None:
        try:
            self._on_event(event, payload)
        except Exception:
            pass

    def _ensure_threads(self) -> None:
        with self._state_lock:
            if self._started_threads:
                return
            self._stop_event.clear()
            self._capture_thread = threading.Thread(
                target=self._capture_loop, name="ScreenSense-Capture", daemon=True
            )
            self._processor_thread = threading.Thread(
                target=self._processor_loop, name="ScreenSense-Processor", daemon=True
            )
            self._capture_thread.start()
            self._processor_thread.start()
            self._started_threads = True

    def start(self) -> dict[str, Any]:
        self._ensure_threads()
        with self._state_lock:
            self._state = "running"
            self._last_error = None
            self._processing_status = "waiting_question"
            self._processing_detail = "Monitoring started. Watching for visible questions..."
            self.detector.reset()
        self._wake_capture_event.set()
        self._broadcast_monitoring_status()
        self._broadcast_processing_status()
        return self.get_status()

    def pause(self) -> dict[str, Any]:
        with self._state_lock:
            if self._state == "stopped":
                return self.get_status()
            self._state = "paused"
            self._processing_status = "idle"
            self._processing_detail = "Monitoring paused."
        with self._queue_cond:
            self._pending_job = None
            self._queue_cond.notify_all()
        self._broadcast_monitoring_status()
        self._broadcast_processing_status()
        return self.get_status()

    def resume(self) -> dict[str, Any]:
        self._ensure_threads()
        with self._state_lock:
            if self._state == "stopped":
                self.detector.reset()
            self._state = "running"
            self._last_error = None
            self._processing_status = "waiting_question"
            self._processing_detail = "Monitoring resumed. Watching for visible questions..."
        self._wake_capture_event.set()
        self._broadcast_monitoring_status()
        self._broadcast_processing_status()
        return self.get_status()

    def stop(self) -> dict[str, Any]:
        with self._state_lock:
            self._state = "stopped"
            self._processing_status = "idle"
            self._processing_detail = "Monitoring is stopped."
            self._last_preview_jpeg = b""
            self.detector.reset()
        with self._queue_cond:
            self._pending_job = None
            self._queue_cond.notify_all()
        self._wake_capture_event.set()
        self._broadcast_monitoring_status()
        self._broadcast_processing_status()
        return self.get_status()

    def trigger_capture_once(self) -> dict[str, Any]:
        """Capture and enqueue one immediate frame (manual scan)."""
        self._ensure_threads()
        settings = self.config.get_settings()
        frame = self.capture.capture_frame(
            monitor_index=settings.monitor_index,
            region=settings.region,
            max_image_width=settings.max_image_width,
            jpeg_quality=settings.jpeg_quality,
            include_preview=settings.allow_preview,
        )
        with self._state_lock:
            self._last_capture_at = utc_now_iso()
            if settings.allow_preview and frame.preview_jpeg_bytes:
                self._last_preview_jpeg = frame.preview_jpeg_bytes
                self._last_preview_at = time.time()
        self._enqueue_latest(PendingJob(frame=frame, force=True))
        return {"queued": True, "captured_at": self._last_capture_at, "capture_ms": frame.capture_ms}

    def on_settings_changed(self, changed_keys: set[str]) -> None:
        if changed_keys & {
            "monitor_index",
            "region",
            "similarity_threshold",
            "stability_frames",
            "use_local_ocr",
            "ai_mode",
            "gemini_model",
            "ollama_model",
        }:
            self.detector.reset()
        if "allow_preview" in changed_keys and not self.config.get_settings().allow_preview:
            with self._state_lock:
                self._last_preview_jpeg = b""
        if "capture_interval" in changed_keys:
            self._wake_capture_event.set()
        self._broadcast_monitoring_status()

    def reset_latest_cache(self) -> None:
        with self._state_lock:
            self._latest_batch = []
            self._recent_fingerprints.clear()
            self._recent_questions.clear()

    def shutdown(self, timeout: float = 3.0) -> None:
        self._stop_event.set()
        self._wake_capture_event.set()
        with self._queue_cond:
            self._pending_job = None
            self._queue_cond.notify_all()
        if self._capture_thread and self._capture_thread.is_alive():
            self._capture_thread.join(timeout=timeout)
        if self._processor_thread and self._processor_thread.is_alive():
            self._processor_thread.join(timeout=timeout)
        with self._state_lock:
            self._state = "stopped"
            self._last_preview_jpeg = b""
            self._started_threads = False

    def _enqueue_latest(self, job: PendingJob) -> None:
        # Bounded single-slot queue: always overwrites stale unstarted frame with newest capture.
        with self._queue_cond:
            self._pending_job = job
            self._queue_cond.notify()

    def _capture_loop(self) -> None:
        while not self._stop_event.is_set():
            with self._state_lock:
                state = self._state

            if state != "running":
                self._wake_capture_event.wait(timeout=0.5)
                self._wake_capture_event.clear()
                continue

            settings = self.config.get_settings()
            loop_started = time.perf_counter()

            try:
                frame = self.capture.capture_frame(
                    monitor_index=settings.monitor_index,
                    region=settings.region,
                    max_image_width=settings.max_image_width,
                    jpeg_quality=settings.jpeg_quality,
                    include_preview=settings.allow_preview,
                )
                with self._state_lock:
                    if self._state != "running":
                        continue
                    self._last_capture_at = utc_now_iso()
                    if settings.allow_preview and frame.preview_jpeg_bytes:
                        self._last_preview_jpeg = frame.preview_jpeg_bytes
                        self._last_preview_at = time.time()
                self._enqueue_latest(PendingJob(frame=frame, force=False))
            except ScreenCaptureError as exc:
                self._record_error(str(exc), code="CAPTURE_ERROR")
            except Exception as exc:
                self._record_error(f"Unexpected screen capture error: {exc}", code="CAPTURE_ERROR")

            elapsed = time.perf_counter() - loop_started
            remaining = max(0.15, float(settings.capture_interval) - elapsed)
            self._wake_capture_event.wait(timeout=remaining)
            self._wake_capture_event.clear()

    def _processor_loop(self) -> None:
        while not self._stop_event.is_set():
            with self._queue_cond:
                while self._pending_job is None and not self._stop_event.is_set():
                    self._queue_cond.wait(timeout=0.5)
                if self._stop_event.is_set():
                    return
                job = self._pending_job
                self._pending_job = None

            if job is None:
                continue

            self._process_job(job)

    def _process_job(self, job: PendingJob) -> None:
        settings = self.config.get_settings()
        with self._state_lock:
            if not job.force and self._state != "running":
                return

        eval_result = self.detector.evaluate_frame(
            job.frame.image,
            similarity_threshold=settings.similarity_threshold,
            min_change_percent=settings.min_change_percent,
            stability_frames=settings.stability_frames,
            use_local_ocr=settings.use_local_ocr,
            force=job.force,
        )

        if not eval_result.should_analyze:
            reason_messages = {
                "unchanged_screen": "Screen unchanged — skipping AI request.",
                "minor_visual_change": "Minor visual change ignored.",
                "awaiting_stability": "Screen changing — waiting for stability...",
                "ocr_no_question": "No question text detected locally — waiting.",
                "duplicate_ocr_text": "Same question already analyzed — skipping.",
            }
            detail = reason_messages.get(eval_result.reason, "Waiting for a new question...")
            if eval_result.reason in ("duplicate_ocr_text",):
                self.database.increment_stat("duplicate_questions_skipped")
                self._emit_stats()
            self._set_processing_status("waiting_question", detail)
            return

        # Abort if monitoring was paused/stopped before checking cache or making a network call.
        with self._state_lock:
            if not job.force and self._state != "running":
                return

        dhash16, phash8 = compute_frame_hashes(job.frame.image)

        # Visual frame-hash cache: reuses answers when returning to a previously seen screen (0 API calls).
        if settings.cache_enabled and not job.force:
            candidates = self.database.list_frame_cache(source_mode=settings.ai_mode)
            matched_entry = match_frame_cache(dhash16, phash8, candidates)
            if matched_entry:
                cached_rows = self.database.get_questions_by_ids(matched_entry["question_ids"])
                if len(cached_rows) == len(matched_entry["question_ids"]) and cached_rows:
                    self.detector.mark_analyzed(job.frame.image)
                    now_iso = utc_now_iso()
                    batch_id = f"batch_{uuid.uuid4().hex[:10]}"
                    reused_entries: list[dict[str, Any]] = []
                    for row in cached_rows:
                        self.database.increment_stat("total_questions_detected")
                        self.database.increment_stat("duplicate_questions_skipped")
                        self._emit(
                            "question_detected",
                            {
                                "batch_id": batch_id,
                                "question": row["question"],
                                "question_type": row["question_type"],
                                "cached": True,
                                "timestamp": now_iso,
                            },
                        )
                        item = dict(row)
                        item["cached"] = True
                        item["reused_at"] = now_iso
                        reused_entries.append(item)

                    with self._state_lock:
                        self._last_error = None
                        self._latest_batch = reused_entries
                    self._emit(
                        "answer_generated",
                        {
                            "batch_id": batch_id,
                            "questions": reused_entries,
                            "source_mode": settings.ai_mode,
                            "model": "frame-cache",
                            "response_time_ms": 0,
                            "timestamp": now_iso,
                        },
                    )
                    self._set_processing_status(
                        "waiting_question",
                        "Reused cached answer for previously seen screen (0 API tokens used).",
                    )
                    self._emit_stats()
                    return
                else:
                    self.database.delete_frame_cache_entry(matched_entry["id"])

        mode_label = (
            "Mock AI"
            if settings.ai_mode == "mock"
            else f"Ollama ({settings.ollama_model})"
            if settings.ai_mode == "ollama"
            else f"Gemini ({settings.gemini_model})"
        )
        self._set_processing_status("analyzing", f"Analyzing screen with {mode_label}...")

        try:
            analysis = self.ai_engine.analyze_image(
                job.frame.jpeg_bytes,
                ocr_hint=eval_result.ocr_text,
            )
        except AIEngineError as exc:
            self._record_error(str(exc), code=exc.code)
            return
        except Exception as exc:
            self._record_error(f"Unexpected analysis error: {exc}", code="AI_ERROR")
            return

        # Record frame as analyzed so identical subsequent captures do not re-trigger API calls.
        self.detector.mark_analyzed(job.frame.image)
        if analysis.source_mode == "gemini":
            self.database.increment_stat("ai_api_requests")
        self.database.record_latency(analysis.response_time_ms)

        with self._state_lock:
            self._last_error = None

        if not analysis.result.has_question or not analysis.result.questions:
            self._set_processing_status(
                "waiting_question",
                "No readable question detected on screen — waiting for the next question.",
            )
            self._emit_stats()
            return

        now_mono = time.monotonic()
        batch_id = f"batch_{uuid.uuid4().hex[:10]}"
        delivered_entries: list[dict[str, Any]] = []
        skipped_count = 0

        for detected in analysis.result.questions:
            fp = compute_question_fingerprint(detected.question, detected.options)
            self.database.increment_stat("total_questions_detected")

            # Check in-memory recent duplicates to avoid repeating identical questions within a brief window.
            recent_ts = self._recent_fingerprints.get(fp)
            if not job.force and recent_ts and (now_mono - recent_ts) < 20.0:
                skipped_count += 1
                self.database.increment_stat("duplicate_questions_skipped")
                continue

            is_near_dup = any(
                (now_mono - ts) < 15.0 and text_similarity(detected.question, prev_q) >= 0.94
                for prev_q, ts in self._recent_questions
            )
            if not job.force and is_near_dup:
                skipped_count += 1
                self.database.increment_stat("duplicate_questions_skipped")
                continue

            # Check SQLite cache for previously answered question in the same mode.
            cached_row = (
                self.database.find_by_fingerprint(fp, source_mode=analysis.source_mode)
                if settings.cache_enabled
                else None
            )

            self._emit(
                "question_detected",
                {
                    "batch_id": batch_id,
                    "question": detected.question,
                    "question_type": detected.question_type,
                    "cached": cached_row is not None,
                    "timestamp": utc_now_iso(),
                },
            )

            if cached_row is not None:
                self.database.increment_stat("duplicate_questions_skipped")
                cached_entry = dict(cached_row)
                cached_entry["cached"] = True
                cached_entry["reused_at"] = utc_now_iso()
                delivered_entries.append(cached_entry)
            else:
                saved = self.database.save_question(
                    batch_id=batch_id,
                    question=detected.question,
                    fingerprint=fp,
                    question_type=detected.question_type,
                    options=detected.options,
                    answer=detected.answer,
                    explanation=detected.explanation,
                    detailed_explanation=detected.detailed_explanation,
                    confidence=detected.confidence,
                    uncertainty_note=detected.uncertainty_note,
                    source_mode=analysis.source_mode,
                    response_time_ms=analysis.response_time_ms,
                    cached_hit=False,
                )
                self.database.increment_stat("total_questions_answered")
                delivered_entries.append(saved)

            self._recent_fingerprints[fp] = now_mono
            self._recent_questions.append((detected.question, now_mono))

        # Prune bounded recent memory lists.
        if len(self._recent_fingerprints) > 200:
            cutoff = now_mono - 300.0
            self._recent_fingerprints = {
                k: v for k, v in self._recent_fingerprints.items() if v >= cutoff
            }
        self._recent_questions = [
            (q, ts) for q, ts in self._recent_questions[-100:] if (now_mono - ts) < 300.0
        ]

        if delivered_entries:
            if settings.cache_enabled:
                self.database.save_frame_cache(
                    dhash16=dhash16,
                    phash8=phash8,
                    source_mode=analysis.source_mode,
                    question_ids=[e["question_id"] for e in delivered_entries],
                )
            with self._state_lock:
                self._latest_batch = delivered_entries
            self._emit(
                "answer_generated",
                {
                    "batch_id": batch_id,
                    "questions": delivered_entries,
                    "source_mode": analysis.source_mode,
                    "model": analysis.model,
                    "response_time_ms": analysis.response_time_ms,
                    "timestamp": utc_now_iso(),
                },
            )
            count = len(delivered_entries)
            label = "question" if count == 1 else "questions"
            backup_note = f" via backup model {analysis.model}" if analysis.used_backup else ""
            self._set_processing_status(
                "waiting_question",
                f"Answered {count} {label}{backup_note} ({analysis.response_time_ms} ms). Watching for next change...",
            )
        elif skipped_count > 0:
            self._set_processing_status(
                "waiting_question",
                f"Skipped {skipped_count} duplicate question(s). Watching for new content...",
            )

        self._emit_stats()

    def _set_processing_status(self, status: str, detail: str) -> None:
        with self._state_lock:
            self._processing_status = status
            self._processing_detail = detail
        self._broadcast_processing_status()

    def _record_error(self, message: str, *, code: str = "ERROR") -> None:
        err_payload = {
            "code": code,
            "message": message,
            "timestamp": utc_now_iso(),
        }
        with self._state_lock:
            self._last_error = err_payload
            self._processing_status = "error"
            self._processing_detail = message
        self._broadcast_processing_status()
        self._emit("error", err_payload)

    def _broadcast_monitoring_status(self) -> None:
        self._emit("monitoring_status", self.get_status())

    def _broadcast_processing_status(self) -> None:
        with self._state_lock:
            payload = {
                "processing_status": self._processing_status,
                "processing_detail": self._processing_detail,
                "last_capture_at": self._last_capture_at,
                "last_error": self._last_error,
                "timestamp": utc_now_iso(),
            }
        self._emit("processing_status", payload)

    def _emit_stats(self) -> None:
        self._emit("statistics_updated", self.database.get_stats())

    def get_preview_jpeg(self) -> tuple[bytes, float]:
        with self._state_lock:
            return self._last_preview_jpeg, self._last_preview_at

    def get_latest_batch(self) -> list[dict[str, Any]]:
        with self._state_lock:
            return list(self._latest_batch)

    def get_status(self) -> dict[str, Any]:
        settings = self.config.get_settings()
        with self._state_lock:
            return {
                "monitoring_state": self._state,
                "processing_status": self._processing_status,
                "processing_detail": self._processing_detail,
                "capture_interval": settings.capture_interval,
                "monitor_index": settings.monitor_index,
                "region": settings.region,
                "ai_mode": settings.ai_mode,
                "last_capture_at": self._last_capture_at,
                "last_error": self._last_error,
                "preview_available": bool(settings.allow_preview and self._last_preview_jpeg),
                "latest_question": self._latest_batch[0] if self._latest_batch else None,
                "latest_batch": list(self._latest_batch),
            }
