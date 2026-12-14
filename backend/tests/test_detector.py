"""Unit tests for perceptual change detection, stability gating, and question fingerprinting."""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from question_detector import (
    QuestionDetector,
    compute_question_fingerprint,
    looks_like_question_text,
    text_similarity,
)


def _make_card_image(bg: tuple[int, int, int], stripes: list[tuple[int, int, int, int]], dot: tuple[int, int] | None = None) -> Image.Image:
    img = Image.new("RGB", (640, 360), bg)
    draw = ImageDraw.Draw(img)
    for box in stripes:
        draw.rectangle(box, fill=(25, 45, 95))
    if dot:
        x, y = dot
        draw.ellipse((x, y, x + 6, y + 6), fill=(255, 0, 0))
    return img


def test_unchanged_and_minor_change_skipped() -> None:
    detector = QuestionDetector()
    img1 = _make_card_image((240, 245, 255), [(40, 40, 560, 100), (40, 130, 400, 170)])
    eval1 = detector.evaluate_frame(img1, similarity_threshold=8, min_change_percent=1.5, stability_frames=1)
    assert eval1.should_analyze is True
    detector.mark_analyzed(img1)

    # Identical frame should be skipped
    eval_same = detector.evaluate_frame(img1.copy(), similarity_threshold=8, min_change_percent=1.5, stability_frames=1)
    assert eval_same.should_analyze is False
    assert eval_same.reason == "unchanged_screen"

    # Tiny cursor-like dot should be ignored
    img_cursor = _make_card_image((240, 245, 255), [(40, 40, 560, 100), (40, 130, 400, 170)], dot=(300, 260))
    eval_cursor = detector.evaluate_frame(img_cursor, similarity_threshold=8, min_change_percent=1.5, stability_frames=1)
    assert eval_cursor.should_analyze is False

    # Substantially different slide should trigger analysis
    img2 = _make_card_image((20, 24, 38), [(80, 180, 580, 320), (40, 20, 240, 100)])
    eval2 = detector.evaluate_frame(img2, similarity_threshold=8, min_change_percent=1.5, stability_frames=1)
    assert eval2.should_analyze is True
    assert eval2.reason == "screen_changed"


def test_stability_frames_gating() -> None:
    detector = QuestionDetector()
    img_a = _make_card_image((245, 245, 245), [(20, 20, 600, 180)])
    eval1 = detector.evaluate_frame(img_a, stability_frames=2)
    assert eval1.should_analyze is False
    assert eval1.reason == "awaiting_stability"

    eval2 = detector.evaluate_frame(img_a.copy(), stability_frames=2)
    assert eval2.should_analyze is True


def test_fingerprinting_and_ocr_heuristic() -> None:
    fp1 = compute_question_fingerprint("What is   2 + 2?", ["A. 3", "B. 4"])
    fp2 = compute_question_fingerprint("what is 2 + 2", ["B. 4", "A. 3"])
    fp3 = compute_question_fingerprint("What is 2 + 3?", ["A. 5", "B. 6"])
    assert fp1 == fp2
    assert fp1 != fp3

    assert text_similarity("Which data structure is FIFO?", "which data structure is fifo") == 1.0
    assert looks_like_question_text("Which of the following algorithms runs in O(log n) time?") is True
    assert looks_like_question_text("Hello world dashboard notes") is False
