"""Perceptual screen change detection, stability gating, optional local OCR, and question fingerprinting."""

from __future__ import annotations

import hashlib
import re
import shutil
import threading
from dataclasses import dataclass
from difflib import SequenceMatcher
from typing import Any

import cv2
import imagehash
import numpy as np
from PIL import Image

try:
    import pytesseract  # type: ignore

    _HAS_PYTESSERACT = True
except ImportError:
    pytesseract = None
    _HAS_PYTESSERACT = False


_QUESTION_KEYWORDS = (
    "which of the following",
    "what is",
    "what are",
    "calculate",
    "compute",
    "solve",
    "find the",
    "determine",
    "evaluate",
    "prove",
    "write a ",
    "implement",
    "true or false",
    "fill in the blank",
    "select all",
    "choose the correct",
    "output of",
    "time complexity",
    "space complexity",
)


def is_local_ocr_available() -> bool:
    """True only when both pytesseract Python package and Tesseract binary are installed."""
    return bool(_HAS_PYTESSERACT and shutil.which("tesseract"))


def normalize_text(text: str) -> str:
    lowered = text.lower().strip()
    lowered = re.sub(r"\s+", " ", lowered)
    lowered = re.sub(r"[^a-z0-9\s\+\-\*\/\=\^\%\.\,\(\)]", "", lowered)
    return lowered.strip()


def compute_question_fingerprint(question: str, options: list[str] | None = None) -> str:
    """Compute a stable SHA-256 fingerprint for question text plus optional choices."""
    norm_q = normalize_text(question)
    norm_opts = "|".join(sorted(normalize_text(o) for o in (options or []) if normalize_text(o)))
    payload = f"{norm_q}||{norm_opts}".encode("utf-8")
    return hashlib.sha256(payload).hexdigest()[:24]


def text_similarity(a: str, b: str) -> float:
    na, nb = normalize_text(a), normalize_text(b)
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    return SequenceMatcher(None, na, nb).ratio()


def looks_like_question_text(text: str) -> bool:
    """Lightweight heuristic used only when optional local OCR succeeds."""
    cleaned = text.strip()
    if len(cleaned) < 12:
        return False
    if "?" in cleaned:
        return True
    low = cleaned.lower()
    if any(kw in low for kw in _QUESTION_KEYWORDS):
        return True
    # Detect MCQ choice markers (A. / B. / C. / D. or (a) / (b))
    mcq_hits = len(re.findall(r"(?:^|\n|\s)[\(\[]?[A-Da-d][\)\]\.]\s+\S", cleaned))
    if mcq_hits >= 2:
        return True
    # Detect math equation/blank prompts
    if "___" in cleaned or re.search(r"\b\d+\s*[\+\-\*/\^=]\s*\d+", cleaned):
        return True
    return False


def compute_frame_hashes(image: Image.Image) -> tuple[str, str]:
    """Compute high-resolution dhash (256-bit) and phash (64-bit) strings for visual frame caching."""
    d16 = imagehash.dhash(image, hash_size=16)
    p8 = imagehash.phash(image, hash_size=8)
    return str(d16), str(p8)


def match_frame_cache(
    dhash16_hex: str,
    phash8_hex: str,
    candidates: list[dict[str, Any]],
    *,
    max_dhash_dist: int = 6,
    max_phash_dist: int = 2,
) -> dict[str, Any] | None:
    """Find the closest previously answered frame whose layout and text hash match within tight bounds."""
    if not dhash16_hex or not phash8_hex or not candidates:
        return None
    try:
        curr_d = imagehash.hex_to_hash(dhash16_hex)
        curr_p = imagehash.hex_to_hash(phash8_hex)
    except Exception:
        return None

    best_entry: dict[str, Any] | None = None
    best_score: int = 10**9
    for entry in candidates:
        try:
            cand_d = imagehash.hex_to_hash(entry["dhash16"])
            cand_p = imagehash.hex_to_hash(entry["phash8"])
            d_dist = int(curr_d - cand_d)
            p_dist = int(curr_p - cand_p)
        except Exception:
            continue
        if d_dist <= max_dhash_dist and p_dist <= max_phash_dist:
            score = d_dist * 4 + p_dist
            if score < best_score:
                best_score = score
                best_entry = entry
    return best_entry


@dataclass
class FrameEvaluation:
    should_analyze: bool
    reason: str
    hash_distance: int
    pixel_diff_percent: float
    ocr_text: str = ""
    ocr_used: bool = False
    ocr_skipped_non_question: bool = False
    frame_hash: str = ""


class QuestionDetector:
    """Filters unchanged, noisy, or unstable screenshots before calling Gemini AI."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._last_analyzed_dhash: imagehash.ImageHash | None = None
        self._last_analyzed_phash: imagehash.ImageHash | None = None
        self._last_analyzed_gray: np.ndarray | None = None
        self._pending_dhash: imagehash.ImageHash | None = None
        self._pending_gray: np.ndarray | None = None
        self._stable_count: int = 0
        self._recent_ocr_hash: str = ""

    def reset(self) -> None:
        with self._lock:
            self._last_analyzed_dhash = None
            self._last_analyzed_phash = None
            self._last_analyzed_gray = None
            self._pending_dhash = None
            self._pending_gray = None
            self._stable_count = 0
            self._recent_ocr_hash = ""

    @staticmethod
    def _downscale_gray(image: Image.Image, size: tuple[int, int] = (320, 180)) -> np.ndarray:
        arr = np.asarray(image.convert("RGB"))
        gray = cv2.cvtColor(arr, cv2.COLOR_RGB2GRAY)
        return cv2.resize(gray, size, interpolation=cv2.INTER_AREA)

    @staticmethod
    def _pixel_diff_percent(prev_gray: np.ndarray | None, curr_gray: np.ndarray) -> float:
        if prev_gray is None or prev_gray.shape != curr_gray.shape:
            return 100.0
        diff = cv2.absdiff(prev_gray, curr_gray)
        # Ignore minor compression/sub-pixel jitter (< 18 intensity out of 255).
        changed = np.count_nonzero(diff > 18)
        return float(changed) * 100.0 / float(diff.size)

    @staticmethod
    def _run_optional_ocr(image: Image.Image) -> tuple[bool, str]:
        if not is_local_ocr_available() or pytesseract is None:
            return False, ""
        try:
            # Light grayscale contrast boost improves OCR accuracy on UI text.
            gray = cv2.cvtColor(np.asarray(image.convert("RGB")), cv2.COLOR_RGB2GRAY)
            text = pytesseract.image_to_string(gray, config="--oem 3 --psm 6", timeout=4)
            return True, (text or "").strip()
        except Exception:
            return False, ""

    def evaluate_frame(
        self,
        image: Image.Image,
        *,
        similarity_threshold: int = 8,
        min_change_percent: float = 1.5,
        stability_frames: int = 1,
        use_local_ocr: bool = False,
        force: bool = False,
    ) -> FrameEvaluation:
        """Decide whether a captured frame warrants an AI call."""
        dhash = imagehash.dhash(image, hash_size=8)
        phash = imagehash.phash(image, hash_size=8)
        curr_gray = self._downscale_gray(image)
        frame_hash_str = f"{dhash}:{phash}"

        with self._lock:
            if force:
                return FrameEvaluation(
                    should_analyze=True,
                    reason="manual_trigger",
                    hash_distance=64,
                    pixel_diff_percent=100.0,
                    frame_hash=frame_hash_str,
                )

            if self._last_analyzed_dhash is not None and self._last_analyzed_phash is not None:
                d_dist = int(dhash - self._last_analyzed_dhash)
                p_dist = int(phash - self._last_analyzed_phash)
                hash_dist = max(d_dist, p_dist)
                px_diff = self._pixel_diff_percent(self._last_analyzed_gray, curr_gray)

                # Unchanged if both perceptual hash AND pixel difference are below thresholds.
                if hash_dist <= similarity_threshold and px_diff < min_change_percent:
                    self._stable_count = 0
                    self._pending_dhash = None
                    self._pending_gray = None
                    return FrameEvaluation(
                        should_analyze=False,
                        reason="unchanged_screen",
                        hash_distance=hash_dist,
                        pixel_diff_percent=round(px_diff, 2),
                        frame_hash=frame_hash_str,
                    )

                # Minor visual jitter (cursor blink, notification badge, clock second tick).
                if px_diff < max(0.35, min_change_percent * 0.5) and hash_dist <= max(similarity_threshold + 2, 10):
                    return FrameEvaluation(
                        should_analyze=False,
                        reason="minor_visual_change",
                        hash_distance=hash_dist,
                        pixel_diff_percent=round(px_diff, 2),
                        frame_hash=frame_hash_str,
                    )
            else:
                hash_dist = 64
                px_diff = 100.0

            # Stability gate: require N consecutive visually similar frames before analyzing.
            if stability_frames > 1:
                if self._pending_dhash is None:
                    self._pending_dhash = dhash
                    self._pending_gray = curr_gray
                    self._stable_count = 1
                    return FrameEvaluation(
                        should_analyze=False,
                        reason="awaiting_stability",
                        hash_distance=hash_dist,
                        pixel_diff_percent=round(px_diff, 2),
                        frame_hash=frame_hash_str,
                    )

                pending_dist = int(dhash - self._pending_dhash)
                pending_px = self._pixel_diff_percent(self._pending_gray, curr_gray)
                if pending_dist <= similarity_threshold and pending_px < max(min_change_percent, 2.0):
                    self._stable_count += 1
                else:
                    self._pending_dhash = dhash
                    self._pending_gray = curr_gray
                    self._stable_count = 1

                if self._stable_count < stability_frames:
                    return FrameEvaluation(
                        should_analyze=False,
                        reason="awaiting_stability",
                        hash_distance=hash_dist,
                        pixel_diff_percent=round(px_diff, 2),
                        frame_hash=frame_hash_str,
                    )

            ocr_used = False
            ocr_text = ""
            if use_local_ocr:
                ocr_used, ocr_text = self._run_optional_ocr(image)
                if ocr_used:
                    if not looks_like_question_text(ocr_text):
                        # Mark frame as checked so we do not re-OCR an unchanged non-question screen.
                        self._last_analyzed_dhash = dhash
                        self._last_analyzed_phash = phash
                        self._last_analyzed_gray = curr_gray
                        self._stable_count = 0
                        self._pending_dhash = None
                        self._pending_gray = None
                        return FrameEvaluation(
                            should_analyze=False,
                            reason="ocr_no_question",
                            hash_distance=hash_dist,
                            pixel_diff_percent=round(px_diff, 2),
                            ocr_text=ocr_text,
                            ocr_used=True,
                            ocr_skipped_non_question=True,
                            frame_hash=frame_hash_str,
                        )
                    text_sig = hashlib.sha256(normalize_text(ocr_text).encode("utf-8")).hexdigest()[:16]
                    if text_sig and text_sig == self._recent_ocr_hash:
                        self._last_analyzed_dhash = dhash
                        self._last_analyzed_phash = phash
                        self._last_analyzed_gray = curr_gray
                        return FrameEvaluation(
                            should_analyze=False,
                            reason="duplicate_ocr_text",
                            hash_distance=hash_dist,
                            pixel_diff_percent=round(px_diff, 2),
                            ocr_text=ocr_text,
                            ocr_used=True,
                            frame_hash=frame_hash_str,
                        )
                    self._recent_ocr_hash = text_sig

            return FrameEvaluation(
                should_analyze=True,
                reason="screen_changed",
                hash_distance=hash_dist,
                pixel_diff_percent=round(px_diff, 2),
                ocr_text=ocr_text,
                ocr_used=ocr_used,
                frame_hash=frame_hash_str,
            )

    def mark_analyzed(self, image: Image.Image) -> None:
        """Record a frame as successfully analyzed so identical subsequent frames are skipped."""
        dhash = imagehash.dhash(image, hash_size=8)
        phash = imagehash.phash(image, hash_size=8)
        gray = self._downscale_gray(image)
        with self._lock:
            self._last_analyzed_dhash = dhash
            self._last_analyzed_phash = phash
            self._last_analyzed_gray = gray
            self._pending_dhash = None
            self._pending_gray = None
            self._stable_count = 0

    def get_capabilities(self) -> dict[str, Any]:
        return {
            "local_ocr_available": is_local_ocr_available(),
            "ocr_engine": "tesseract" if is_local_ocr_available() else None,
        }
