"""Print non-secret startup configuration lines for Windows batch scripts."""

from __future__ import annotations

import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT_ROOT / "backend"))

from config import ConfigManager
from network_utils import get_network_info


def main() -> None:
    cfg = ConfigManager()
    net = get_network_info(cfg.port, tls_enabled=cfg.tls_enabled)
    print(f"LAPTOP_URL={net['laptop_url']}")
    print(f"MOBILE_URL={net['mobile_url']}")
    print(f"KEY_OK={'YES' if cfg.has_gemini_api_key else 'NO'}")
    print(f"AI_MODE={cfg.get_settings().ai_mode}")
    print(f"GEMINI_MODEL={cfg.gemini_model}")


if __name__ == "__main__":
    main()
