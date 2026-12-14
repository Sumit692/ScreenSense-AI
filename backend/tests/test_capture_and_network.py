"""Tests for network discovery, QR generation, and screen capture utilities."""

from __future__ import annotations

import io
import sys
from pathlib import Path

import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from network_utils import detect_local_ipv4, generate_qr_data_uri, get_network_info
from screen_capture import ScreenCaptureEngine, ScreenCaptureError


def test_network_info_and_qr() -> None:
    ip = detect_local_ipv4()
    assert isinstance(ip, str) and len(ip) >= 7
    qr_uri = generate_qr_data_uri(f"http://{ip}:5000/mobile")
    assert qr_uri.startswith("data:image/png;base64,")

    info = get_network_info(5000, tls_enabled=False)
    assert info["mobile_url"] == f"http://{info['local_ip']}:5000/mobile"
    assert len(info["troubleshooting"]) >= 3


def test_region_clamping_and_compression() -> None:
    monitors = [
        {"left": 0, "top": 0, "width": 3840, "height": 1080},
        {"left": 0, "top": 0, "width": 1920, "height": 1080},
        {"left": 1920, "top": 0, "width": 1920, "height": 1080},
    ]
    box, idx, clamped = ScreenCaptureEngine._resolve_target_box(
        monitors, 2, {"x": 1800, "y": 100, "width": 500, "height": 400}
    )
    assert idx == 2
    assert box["left"] == 1920 + 1800
    assert box["width"] == 120  # Clamped to monitor width
    assert clamped == {"x": 1800, "y": 100, "width": 120, "height": 400}

    large_img = Image.new("RGB", (2400, 1200), (40, 80, 160))
    resized, jpeg_bytes = ScreenCaptureEngine._compress_image(large_img, max_width=1200, quality=80)
    assert resized.width == 1200
    assert resized.height == 600
    decoded = Image.open(io.BytesIO(jpeg_bytes))
    assert decoded.format == "JPEG"


def test_live_monitor_detection_and_capture() -> None:
    engine = ScreenCaptureEngine()
    monitors = engine.list_monitors()
    assert len(monitors) >= 1
    assert monitors[0]["width"] > 0 and monitors[0]["height"] > 0
    try:
        frame = engine.capture_frame(monitor_index=monitors[0]["index"], max_image_width=1024, include_preview=True)
    except ScreenCaptureError as exc:
        pytest.skip(f"Live pixel capture unavailable in this session/desktop: {exc}")
    assert len(frame.jpeg_bytes) > 100
    assert len(frame.preview_jpeg_bytes) > 100
