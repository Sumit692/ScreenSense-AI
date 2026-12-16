"""Configuration and persistent non-secret settings management for ScreenSense AI."""

from __future__ import annotations

import json
import os
import re
import threading
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BASE_DIR.parent
DATA_DIR = BASE_DIR / "data"
FRONTEND_DIST_DIR = PROJECT_ROOT / "frontend" / "dist"
ENV_FILE = BASE_DIR / ".env"
SETTINGS_FILE = DATA_DIR / "settings.json"

ALLOWED_CAPTURE_INTERVALS = (1, 2, 3, 5, 10)
ALLOWED_AI_MODES = ("gemini", "ollama", "mock")
AVAILABLE_GEMINI_MODELS = (
    "gemini-3.5-flash-lite",
    "gemini-3.8-flash",
    "gemini-4-hydrogen",
    "gemini-4-neon",
    "gemini-4-carbon",
)
DEFAULT_BACKUP_GEMINI_MODELS = [
    "gemini-3.5-flash-lite",
    "gemini-3.8-flash",
    "gemini-4-hydrogen",
]
_MODEL_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{1,79}$")


def load_environment() -> None:
    """Load backend/.env without overriding already exported environment variables."""
    if ENV_FILE.exists():
        load_dotenv(dotenv_path=ENV_FILE, override=False)


load_environment()


def _parse_int(value: str | int | None, default: int, minimum: int, maximum: int) -> int:
    try:
        parsed = int(value) if value is not None else default
    except (TypeError, ValueError):
        return default
    return max(minimum, min(maximum, parsed))


def _parse_float(value: str | float | None, default: float, minimum: float, maximum: float) -> float:
    try:
        parsed = float(value) if value is not None else default
    except (TypeError, ValueError):
        return default
    return max(minimum, min(maximum, parsed))


def _parse_interval(value: Any, default: int = 2) -> int:
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return default
    if parsed in ALLOWED_CAPTURE_INTERVALS:
        return parsed
    return min(ALLOWED_CAPTURE_INTERVALS, key=lambda x: abs(x - parsed))


def _sanitize_model_name(value: Any, default: str) -> str:
    candidate = str(value or "").strip()
    if candidate and _MODEL_NAME_RE.match(candidate):
        return candidate
    return default


def _sanitize_ollama_url(value: Any, default: str = "http://127.0.0.1:11434") -> str:
    raw = str(value or "").strip().rstrip("/")
    if raw.startswith("http://") or raw.startswith("https://"):
        return raw[:200]
    return default


@dataclass
class CaptureRegion:
    """Normalized or pixel capture region relative to the selected monitor."""

    x: int = 0
    y: int = 0
    width: int = 0
    height: int = 0

    def is_active(self) -> bool:
        return self.width >= 20 and self.height >= 20

    def to_dict(self) -> dict[str, int]:
        return {
            "x": int(self.x),
            "y": int(self.y),
            "width": int(self.width),
            "height": int(self.height),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> "CaptureRegion | None":
        if not data or not isinstance(data, dict):
            return None
        region = cls(
            x=max(0, int(data.get("x", 0))),
            y=max(0, int(data.get("y", 0))),
            width=max(0, int(data.get("width", 0))),
            height=max(0, int(data.get("height", 0))),
        )
        return region if region.is_active() else None


@dataclass
class RuntimeSettings:
    """Mutable non-secret application settings persisted to backend/data/settings.json."""

    capture_interval: int = 2
    monitor_index: int = 1
    region: dict[str, int] | None = None
    similarity_threshold: int = 8  # Hamming distance (0..64): changes <= threshold count as unchanged
    stability_frames: int = 1  # Consecutive stable captures required before sending to AI
    min_change_percent: float = 1.5  # Minimum pixel diff % inside frame to ignore tiny cursor/blink noise
    cooldown_seconds: float = 1.5
    max_requests_per_minute: int = 20
    jpeg_quality: int = 82
    max_image_width: int = 1600
    use_local_ocr: bool = False
    ai_mode: str = "gemini"  # "gemini", "ollama", or "mock"
    gemini_model: str = "gemini-3.5-flash-lite"
    auto_fallback_on_quota: bool = True
    backup_gemini_models: list[str] = field(default_factory=lambda: list(DEFAULT_BACKUP_GEMINI_MODELS))
    ollama_url: str = "http://127.0.0.1:11434"
    ollama_model: str = "qwen2.5vl"
    require_device_approval: bool = False
    allow_preview: bool = False
    cache_enabled: bool = True
    ignored_env_defaults: dict[str, Any] = field(default_factory=dict)

    def public_dict(self) -> dict[str, Any]:
        return {
            "capture_interval": self.capture_interval,
            "monitor_index": self.monitor_index,
            "region": self.region,
            "similarity_threshold": self.similarity_threshold,
            "stability_frames": self.stability_frames,
            "min_change_percent": self.min_change_percent,
            "cooldown_seconds": self.cooldown_seconds,
            "max_requests_per_minute": self.max_requests_per_minute,
            "jpeg_quality": self.jpeg_quality,
            "max_image_width": self.max_image_width,
            "use_local_ocr": self.use_local_ocr,
            "ai_mode": self.ai_mode,
            "gemini_model": self.gemini_model,
            "auto_fallback_on_quota": self.auto_fallback_on_quota,
            "backup_gemini_models": list(self.backup_gemini_models),
            "ollama_url": self.ollama_url,
            "ollama_model": self.ollama_model,
            "require_device_approval": self.require_device_approval,
            "allow_preview": self.allow_preview,
            "cache_enabled": self.cache_enabled,
        }


class ConfigManager:
    """Thread-safe configuration loader combining environment credentials and runtime settings."""

    def __init__(self, settings_path: Path | None = None) -> None:
        self._lock = threading.RLock()
        self.settings_path = settings_path or SETTINGS_FILE
        self.settings_path.parent.mkdir(parents=True, exist_ok=True)
        DATA_DIR.mkdir(parents=True, exist_ok=True)

        self.host: str = os.getenv("HOST", "0.0.0.0").strip() or "0.0.0.0"
        self.port: int = _parse_int(os.getenv("PORT"), 5000, 1, 65535)
        self._env_gemini_model: str = _sanitize_model_name(
            os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite"), "gemini-3.5-flash-lite"
        )
        self.gemini_timeout_seconds: int = _parse_int(os.getenv("GEMINI_TIMEOUT_SECONDS"), 30, 5, 120)
        self.pairing_code_ttl_seconds: int = _parse_int(os.getenv("PAIRING_CODE_TTL_SECONDS"), 600, 60, 86400)
        self.ssl_cert_file: str = os.getenv("SSL_CERT_FILE", "").strip()
        self.ssl_key_file: str = os.getenv("SSL_KEY_FILE", "").strip()
        self.db_path: Path = Path(os.getenv("DATABASE_PATH", str(DATA_DIR / "screensense.db")))

        allow_origins_raw = os.getenv("ALLOW_ORIGINS", "").strip()
        self.allow_origins: list[str] = [o.strip() for o in allow_origins_raw.split(",") if o.strip()]

        default_ai_mode = os.getenv("AI_MODE", "gemini").strip().lower()
        if default_ai_mode not in ALLOWED_AI_MODES:
            default_ai_mode = "gemini"

        default_ollama_url = _sanitize_ollama_url(os.getenv("OLLAMA_URL", "http://127.0.0.1:11434"))
        default_ollama_model = _sanitize_model_name(os.getenv("OLLAMA_MODEL", "qwen2.5vl"), "qwen2.5vl")

        self._settings = RuntimeSettings(
            capture_interval=_parse_interval(os.getenv("CAPTURE_INTERVAL", "2"), 2),
            cooldown_seconds=_parse_float(os.getenv("COOLDOWN_SECONDS"), 1.5, 0.0, 30.0),
            max_requests_per_minute=_parse_int(os.getenv("MAX_REQUESTS_PER_MINUTE"), 20, 1, 120),
            ai_mode=default_ai_mode,
            gemini_model=self._env_gemini_model,
            ollama_url=default_ollama_url,
            ollama_model=default_ollama_model,
        )
        self._load_persisted_settings()

    @property
    def gemini_model(self) -> str:
        with self._lock:
            return self._settings.gemini_model

    @property
    def gemini_api_key(self) -> str:
        """Read Gemini API key dynamically without exposing or caching it in settings JSON."""
        raw = os.getenv("GEMINI_API_KEY", "").strip()
        placeholders = {"", "your_api_key_here", "YOUR_API_KEY", "changeme"}
        return "" if raw in placeholders else raw

    @property
    def has_gemini_api_key(self) -> bool:
        return bool(self.gemini_api_key)

    @property
    def tls_enabled(self) -> bool:
        return bool(
            self.ssl_cert_file
            and self.ssl_key_file
            and Path(self.ssl_cert_file).exists()
            and Path(self.ssl_key_file).exists()
        )

    def _load_persisted_settings(self) -> None:
        if not self.settings_path.exists():
            return
        try:
            data = json.loads(self.settings_path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                self._apply_updates_unlocked(data)
        except (OSError, json.JSONDecodeError, ValueError):
            return

    def _persist_settings_unlocked(self) -> None:
        payload = self._settings.public_dict()
        tmp_path = self.settings_path.with_suffix(".tmp")
        tmp_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        tmp_path.replace(self.settings_path)

    def _apply_updates_unlocked(self, updates: dict[str, Any]) -> None:
        if "capture_interval" in updates:
            self._settings.capture_interval = _parse_interval(
                updates["capture_interval"], self._settings.capture_interval
            )
        if "monitor_index" in updates:
            self._settings.monitor_index = _parse_int(
                updates["monitor_index"], self._settings.monitor_index, 1, 16
            )
        if "region" in updates:
            parsed_region = CaptureRegion.from_dict(updates["region"])
            self._settings.region = parsed_region.to_dict() if parsed_region else None
        if "similarity_threshold" in updates:
            self._settings.similarity_threshold = _parse_int(
                updates["similarity_threshold"], self._settings.similarity_threshold, 0, 32
            )
        if "stability_frames" in updates:
            self._settings.stability_frames = _parse_int(
                updates["stability_frames"], self._settings.stability_frames, 1, 5
            )
        if "min_change_percent" in updates:
            self._settings.min_change_percent = _parse_float(
                updates["min_change_percent"], self._settings.min_change_percent, 0.1, 25.0
            )
        if "cooldown_seconds" in updates:
            self._settings.cooldown_seconds = _parse_float(
                updates["cooldown_seconds"], self._settings.cooldown_seconds, 0.0, 30.0
            )
        if "max_requests_per_minute" in updates:
            self._settings.max_requests_per_minute = _parse_int(
                updates["max_requests_per_minute"], self._settings.max_requests_per_minute, 1, 120
            )
        if "jpeg_quality" in updates:
            self._settings.jpeg_quality = _parse_int(
                updates["jpeg_quality"], self._settings.jpeg_quality, 40, 95
            )
        if "max_image_width" in updates:
            self._settings.max_image_width = _parse_int(
                updates["max_image_width"], self._settings.max_image_width, 640, 2560
            )
        if "use_local_ocr" in updates:
            self._settings.use_local_ocr = bool(updates["use_local_ocr"])
        if "ai_mode" in updates:
            mode = str(updates["ai_mode"]).strip().lower()
            if mode in ALLOWED_AI_MODES:
                self._settings.ai_mode = mode
            else:
                raise ValueError(f"Unsupported ai_mode '{mode}'. Allowed: {', '.join(ALLOWED_AI_MODES)}.")
        if "gemini_model" in updates:
            candidate = str(updates["gemini_model"] or "").strip()
            if not _MODEL_NAME_RE.match(candidate):
                raise ValueError("Invalid Gemini model name.")
            self._settings.gemini_model = candidate
        if "auto_fallback_on_quota" in updates:
            self._settings.auto_fallback_on_quota = bool(updates["auto_fallback_on_quota"])
        if "backup_gemini_models" in updates and isinstance(updates["backup_gemini_models"], list):
            cleaned: list[str] = []
            for item in updates["backup_gemini_models"][:8]:
                m = str(item or "").strip()
                if _MODEL_NAME_RE.match(m) and m not in cleaned:
                    cleaned.append(m)
            if cleaned:
                self._settings.backup_gemini_models = cleaned
        if "ollama_url" in updates:
            url = str(updates["ollama_url"] or "").strip().rstrip("/")
            if not (url.startswith("http://") or url.startswith("https://")):
                raise ValueError("Ollama URL must start with http:// or https://.")
            self._settings.ollama_url = url[:200]
        if "ollama_model" in updates:
            model = str(updates["ollama_model"] or "").strip()
            if not _MODEL_NAME_RE.match(model):
                raise ValueError("Invalid Ollama model name.")
            self._settings.ollama_model = model
        if "require_device_approval" in updates:
            self._settings.require_device_approval = bool(updates["require_device_approval"])
        if "allow_preview" in updates:
            self._settings.allow_preview = bool(updates["allow_preview"])
        if "cache_enabled" in updates:
            self._settings.cache_enabled = bool(updates["cache_enabled"])

    def get_settings(self) -> RuntimeSettings:
        with self._lock:
            return RuntimeSettings(**asdict(self._settings))

    def get_public_settings(self) -> dict[str, Any]:
        with self._lock:
            data = self._settings.public_dict()
            mode = self._settings.ai_mode

        if mode == "ollama":
            privacy_notice = (
                "Local AI (Ollama) mode is active. Screen captures stay completely on your local "
                "network/machine and are sent only to your configured Ollama endpoint — no external cloud API tokens are consumed."
            )
        elif mode == "mock":
            privacy_notice = (
                "Mock AI Mode is active for offline testing. No screen captures are sent to external AI providers."
            )
        else:
            privacy_notice = (
                "When real Gemini AI mode is active and monitoring is running, "
                "compressed screen captures containing changed content are sent to Google's "
                "Gemini API for question detection and answering. Screenshots are processed in "
                "memory, never stored on disk by default, and never broadcast to mobile devices."
            )

        data.update(
            {
                "available_gemini_models": list(AVAILABLE_GEMINI_MODELS),
                "gemini_key_configured": self.has_gemini_api_key,
                "allowed_capture_intervals": list(ALLOWED_CAPTURE_INTERVALS),
                "tls_enabled": self.tls_enabled,
                "privacy_notice": privacy_notice,
            }
        )
        return data

    def update_settings(self, updates: dict[str, Any]) -> dict[str, Any]:
        if not isinstance(updates, dict):
            raise ValueError("Settings payload must be a JSON object.")
        with self._lock:
            self._apply_updates_unlocked(updates)
            self._persist_settings_unlocked()
        return self.get_public_settings()
