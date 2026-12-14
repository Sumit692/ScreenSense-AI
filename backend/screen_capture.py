"""Windows-aware in-memory screen capture engine built on MSS and Pillow."""

from __future__ import annotations

import ctypes
import io
import sys
import threading
import time
from dataclasses import dataclass
from typing import Any

import mss
import numpy as np
from PIL import Image

from config import CaptureRegion

_dpi_initialized = False
_dpi_lock = threading.Lock()


def ensure_dpi_awareness() -> None:
    """Enable per-monitor DPI awareness on Windows so coordinates match physical pixels."""
    global _dpi_initialized
    if _dpi_initialized:
        return
    with _dpi_lock:
        if _dpi_initialized:
            return
        if sys.platform == "win32":
            try:
                # DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4
                ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
            except Exception:
                try:
                    ctypes.windll.shcore.SetProcessDpiAwareness(2)
                except Exception:
                    try:
                        ctypes.windll.user32.SetProcessDPIAware()
                    except Exception:
                        pass
        _dpi_initialized = True


class ScreenCaptureError(RuntimeError):
    """Raised when screen capture fails due to OS restrictions, invalid monitor, or MSS error."""


@dataclass
class CapturedFrame:
    image: Image.Image
    jpeg_bytes: bytes
    preview_jpeg_bytes: bytes
    width: int
    height: int
    original_width: int
    original_height: int
    monitor_index: int
    region: dict[str, int] | None
    captured_at: float
    capture_ms: int


def _open_mss():
    factory = getattr(mss, "MSS", mss.mss)
    return factory()


class ScreenCaptureEngine:
    """Captures selected monitors or regions purely in memory using thread-local MSS handles."""

    def __init__(self) -> None:
        ensure_dpi_awareness()
        self._lock = threading.RLock()

    def list_monitors(self) -> list[dict[str, Any]]:
        """Enumerate physical monitors (1-indexed to match MSS conventions)."""
        try:
            with _open_mss() as sct:
                raw_monitors = sct.monitors
                results: list[dict[str, Any]] = []
                # raw_monitors[0] is the combined virtual desktop; 1..N are physical displays.
                for idx in range(1, len(raw_monitors)):
                    mon = raw_monitors[idx]
                    is_primary = mon.get("left", 0) == 0 and mon.get("top", 0) == 0
                    results.append(
                        {
                            "index": idx,
                            "name": f"Display {idx}" + (" (Primary)" if is_primary else ""),
                            "left": int(mon.get("left", 0)),
                            "top": int(mon.get("top", 0)),
                            "width": int(mon.get("width", 0)),
                            "height": int(mon.get("height", 0)),
                            "is_primary": is_primary,
                        }
                    )
                if not results and raw_monitors:
                    mon = raw_monitors[0]
                    results.append(
                        {
                            "index": 1,
                            "name": "Display 1 (Primary)",
                            "left": int(mon.get("left", 0)),
                            "top": int(mon.get("top", 0)),
                            "width": int(mon.get("width", 0)),
                            "height": int(mon.get("height", 0)),
                            "is_primary": True,
                        }
                    )
                return results
        except Exception as exc:
            raise ScreenCaptureError(f"Failed to detect monitors: {exc}") from exc

    @staticmethod
    def _resolve_target_box(
        sct_monitors: list[dict[str, int]],
        monitor_index: int,
        region: dict[str, int] | None,
    ) -> tuple[dict[str, int], int, dict[str, int] | None]:
        if len(sct_monitors) <= 1:
            base = sct_monitors[0]
            resolved_index = 1
        else:
            resolved_index = max(1, min(int(monitor_index), len(sct_monitors) - 1))
            base = sct_monitors[resolved_index]

        mon_left = int(base["left"])
        mon_top = int(base["top"])
        mon_width = int(base["width"])
        mon_height = int(base["height"])

        parsed = CaptureRegion.from_dict(region)
        if not parsed:
            return (
                {"left": mon_left, "top": mon_top, "width": mon_width, "height": mon_height},
                resolved_index,
                None,
            )

        # Clamp region strictly inside selected monitor bounds.
        x = max(0, min(parsed.x, max(0, mon_width - 20)))
        y = max(0, min(parsed.y, max(0, mon_height - 20)))
        width = max(20, min(parsed.width, mon_width - x))
        height = max(20, min(parsed.height, mon_height - y))
        clamped = {"x": x, "y": y, "width": width, "height": height}
        return (
            {
                "left": mon_left + x,
                "top": mon_top + y,
                "width": width,
                "height": height,
            },
            resolved_index,
            clamped,
        )

    @staticmethod
    def _compress_image(
        image: Image.Image, *, max_width: int, quality: int
    ) -> tuple[Image.Image, bytes]:
        if image.width > max_width:
            ratio = max_width / float(image.width)
            target_h = max(1, int(round(image.height * ratio)))
            resized = image.resize((max_width, target_h), Image.Resampling.LANCZOS)
        else:
            resized = image

        buf = io.BytesIO()
        resized.save(buf, format="JPEG", quality=int(quality), optimize=True)
        return resized, buf.getvalue()

    @staticmethod
    def _make_preview_jpeg(image: Image.Image, max_width: int = 960, quality: int = 72) -> bytes:
        if image.width > max_width:
            ratio = max_width / float(image.width)
            target_h = max(1, int(round(image.height * ratio)))
            preview = image.resize((max_width, target_h), Image.Resampling.BILINEAR)
        else:
            preview = image
        buf = io.BytesIO()
        preview.save(buf, format="JPEG", quality=quality, optimize=False)
        return buf.getvalue()

    def capture_frame(
        self,
        *,
        monitor_index: int = 1,
        region: dict[str, int] | None = None,
        max_image_width: int = 1600,
        jpeg_quality: int = 82,
        include_preview: bool = False,
    ) -> CapturedFrame:
        """Capture monitor or region in memory and compress for Gemini analysis."""
        started = time.perf_counter()
        try:
            with _open_mss() as sct:
                target_box, resolved_index, clamped_region = self._resolve_target_box(
                    sct.monitors, monitor_index, region
                )
                sct_img = sct.grab(target_box)
                image = Image.frombytes("RGB", sct_img.size, sct_img.bgra, "raw", "BGRX")
        except Exception as exc:
            raise ScreenCaptureError(
                "Screen capture failed. Ensure the desktop is unlocked and display permissions are available. "
                f"Details: {exc}"
            ) from exc

        orig_w, orig_h = image.size
        # Reject completely empty/black protected captures with a helpful error if every pixel is identical zero.
        arr_sample = np.asarray(image.resize((64, 36), Image.Resampling.NEAREST))
        if arr_sample.size > 0 and float(arr_sample.max()) == 0.0:
            raise ScreenCaptureError(
                "Captured frame is completely black (screen may be locked, minimized, or OS-protected)."
            )

        resized, jpeg_bytes = self._compress_image(
            image, max_width=max_image_width, quality=jpeg_quality
        )
        preview_bytes = self._make_preview_jpeg(resized) if include_preview else b""
        elapsed_ms = int(round((time.perf_counter() - started) * 1000))

        return CapturedFrame(
            image=resized,
            jpeg_bytes=jpeg_bytes,
            preview_jpeg_bytes=preview_bytes,
            width=resized.width,
            height=resized.height,
            original_width=orig_w,
            original_height=orig_h,
            monitor_index=resolved_index,
            region=clamped_region,
            captured_at=time.time(),
            capture_ms=elapsed_ms,
        )

    def capture_monitor_snapshot(self, monitor_index: int = 1, max_width: int = 1280) -> dict[str, Any]:
        """Capture a full-monitor snapshot strictly for the laptop-side interactive region selector."""
        frame = self.capture_frame(
            monitor_index=monitor_index,
            region=None,
            max_image_width=max_width,
            jpeg_quality=78,
            include_preview=False,
        )
        return {
            "jpeg_bytes": frame.jpeg_bytes,
            "monitor_index": frame.monitor_index,
            "original_width": frame.original_width,
            "original_height": frame.original_height,
            "snapshot_width": frame.width,
            "snapshot_height": frame.height,
        }
