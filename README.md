# ScreenSense AI

**ScreenSense AI** is a real-time screen reading and answering assistant for Windows laptops that detects visible questions on your laptop screen, analyzes them using Google Gemini AI (multimodal vision + structured JSON), and streams the answers live to your mobile phone browser over your local Wi-Fi network — with **no phone camera, no USB cable, no manual screenshots, and no native mobile app required**.

> Intended strictly for self-study, practice questions, accessibility, technical assistance, and environments where AI assistance is permitted.

---

## Key Features

- **In-Memory Screen Capture (MSS)**: Captures full monitors or custom dragged regions on Windows 10/11 with multi-monitor support, per-monitor DPI awareness, JPEG compression, and configurable intervals (`1`, `2`, `3`, `5`, `10` seconds). Screenshots are processed in memory and not stored on disk by default.
- **Intelligent Change & Question Detection**: Uses perceptual hashing (`dhash` + `phash`), grayscale pixel-diff filtering, configurable stability frames, visual frame-hash caching (256-bit `dhash16` + `phash8` — returns 0-token cached answers when returning to a previously seen screen), question fingerprinting (SHA-256), duplicate skipping, SQLite caching, and optional local Tesseract OCR pre-filtering with automatic Vision fallback.
- **Official Google Gen AI SDK (`google-genai`) + Quota Saving**: Strictly validated Pydantic structured JSON responses supporting MCQs, Multi-Select, True/False, Fill-in-the-Blank, Programming (with fenced syntax-highlighted code + copy button), Mathematical (with KaTeX LaTeX rendering & step-by-step derivations), Logical Reasoning, Quantitative Aptitude, Technical, Descriptive, Diagram-Based, and multi-question screens. Includes in-UI Gemini model switcher, automatic backup model fallback on `429` quota exhaustion (`gemini-3.5-flash-lite` → `gemini-3.8-flash` → `gemini-4-hydrogen`), a one-click **Quota-Saver Preset**, prompt-injection defense, exponential backoff retries, rate limiting, and cooldown control.
- **Unlimited Local AI (Ollama) & Explicit Mock Mode**: Connect to a local [Ollama](https://ollama.com) vision model (`qwen2.5vl`, `gemma3:4b`, `llama3.2-vision`) for **$0 unlimited offline answers**, or switch to clearly labeled **Mock AI Mode** for testing without API credits. Never silently substitutes mock responses when real Gemini or Ollama mode is enabled.
- **Single-Server Local Wi-Fi Architecture**: One Flask + Flask-SocketIO (`threading` + `simple-websocket`) server serves both the production React build and REST/WebSocket APIs, detects the active LAN IPv4 address automatically, and renders a QR code for instant phone access.
- **Secure Local Device Pairing**: Random 6-digit expiring pairing code, constant-time comparison, per-IP brute-force rate limiting, hashed session tokens (`HttpOnly` cookie + Bearer token), laptop vs. mobile RBAC, optional manual approval queue, per-device disconnect, and one-click revoke-all.
- **Laptop Desktop Dashboard**: Start/Pause/Resume/Stop controls, Scan Screen Once, monitor & interactive region picker, optional laptop-only preview, live feed, QR & pairing panel, statistics grid, and searchable/deletable SQLite history.
- **Mobile-First Dashboard**: Dark & light themes, adjustable font sizes (`A-` to `A++`), **Quick / Standard / Detailed** display modes (zero extra AI requests when switching), MCQ option highlight, KaTeX math, syntax-highlighted code + Copy Code, auto-scroll, auto-reconnect with latest-answer restoration, and read-only history.

---

## System Architecture

```text
┌─────────────────────────── Windows Laptop ────────────────────────────┐
│                                                                       │
│  [MSS Screen Capture] ──▶ [Latest-Frame Slot] ──▶ [QuestionDetector]  │
│    (multi-monitor,         (no unbounded           (dhash/phash,      │
│     region, DPI-aware,      backlog)                stability,        │
│     in-memory JPEG)                                 optional OCR)     │
│                                                          │            │
│                                                 changed & stable      │
│                                                          ▼            │
│                                              [AIEngine (google-genai)]│
│                                               structured JSON schema  │
│                                               rate limit & backoff    │
│                                                          │            │
│                                                          ▼            │
│  [SQLite History & Cache] ◀──────────────────── [MonitorWorker]       │
│  [AuthManager / Pairing]  ◀──▶ [Flask + Flask-SocketIO Server :5000]  │
│                                    │                       │          │
└────────────────────────────────────┼───────────────────────┼──────────┘
                                     │ Loopback HTTP/WS      │ Local Wi-Fi HTTP/WS (paired token)
                                     ▼                       ▼
                            [Laptop Dashboard]      [Mobile Browser UI]
                             (Admin Controls)       (Android / iPhone)
```

---

## Technology Stack

- **Frontend**: React 19, TypeScript, Vite 6, Tailwind CSS v4, Lucide React, Socket.IO Client, `react-markdown`, `remark-gfm`, `remark-math`, `rehype-katex`, `rehype-highlight`, `katex`, `highlight.js`.
- **Backend**: Python 3.11 / 3.12, Flask, Flask-SocketIO (`threading`), `simple-websocket`, MSS, Pillow, OpenCV (`opencv-python-headless`), ImageHash, NumPy, SQLite, `python-dotenv`, `qrcode`, `pydantic`, `cryptography`.
- **AI**: Google Gemini API via the official `google-genai` Python SDK (`gemini-3.5-flash-lite` default; configurable in Settings or `GEMINI_MODEL`), plus optional local [Ollama](https://ollama.com) vision integration via `httpx`.

---

## Prerequisites

- Windows 10 or Windows 11
- **Python 3.11+** (with *Add Python to PATH* enabled)
- **Node.js 18+ LTS** (includes `npm`)
- A **Google Gemini API key** from Google AI Studio (for live Gemini mode)
- Optional: **Tesseract OCR** installed on Windows + `pytesseract` if you want local OCR pre-filtering

---

## Quick Start (One-Click Windows Setup)

1. Double-click **`setup.bat`**. It automatically:
   - Checks Python and Node.js
   - Creates `.venv`
   - Installs backend Python dependencies
   - Installs frontend npm dependencies and builds `frontend/dist`
   - Copies `backend/.env.example` → `backend/.env` *(never overwrites an existing `.env`)*
   - Initializes the SQLite database and reports whether `GEMINI_API_KEY` is configured

2. Open `backend\.env` in a text editor and configure your Gemini API key:

```env
GEMINI_API_KEY=your_actual_gemini_api_key_here
GEMINI_MODEL=gemini-3.5-flash-lite
AI_MODE=gemini
HOST=0.0.0.0
PORT=5000
CAPTURE_INTERVAL=2
```

   - **Never commit `backend/.env`** (it is already in `.gitignore`).
   - Do not expose your API key in frontend code.
   - Supported models include `gemini-3.5-flash-lite` (recommended high-quota free tier), `gemini-3.8-flash`, `gemini-4-hydrogen`, `gemini-4-neon`, and `gemini-4-carbon`. You can switch models or enable automatic `429` backup fallback directly inside the dashboard **Settings** modal.
   - For **unlimited $0 local AI**, install [Ollama](https://ollama.com), pull a vision model (e.g. `ollama pull qwen2.5vl`), and select **Local Ollama** in **Settings**.
   - To test offline without API credits, switch **AI Engine Mode** to **Mock Mode** in **Settings** (or set `AI_MODE=mock`).

3. Double-click **`start.bat`**. It:
   - Activates `.venv`
   - Validates configuration and detects your local IPv4 address
   - Starts the unified local server on `0.0.0.0:5000`
   - Opens the Laptop Dashboard automatically at `http://127.0.0.1:5000`
   - Prints the Mobile Access URL in the console

---

## Connecting Your Mobile Phone via Wi-Fi

1. Connect your **Windows laptop** and **phone** to the **same private Wi-Fi network** or **mobile hotspot**.
2. On the laptop dashboard, look at the **Mobile Connection** panel for:
   - Local IPv4 URL (e.g., `http://192.168.1.105:5000/mobile`)
   - QR code
   - 6-digit temporary **Pairing Code**
3. Scan the QR code with your phone's normal camera app (or type the URL into Chrome/Safari). *(No camera permission is used by ScreenSense AI itself.)*
4. On the phone pairing page, enter the **6-digit pairing code** shown on your laptop and tap **Connect Device**.
5. On your laptop dashboard, click **Start Monitoring** (monitoring stays disabled until explicitly started).
6. Detected questions and answers appear automatically on your phone in real time.

> Note: The QR code intentionally contains only the mobile URL and NOT the pairing code, so scanning the URL alone cannot bypass pairing.

---

## Wi-Fi & Windows Firewall Troubleshooting

### Phone Cannot Reach `http://<laptop-ip>:5000/mobile`
- **Windows Defender Firewall**: When Python launches for the first time, allow access on **Private networks**. If you skipped the prompt, add an inbound rule allowing TCP port `5000` (or your custom `PORT`) for the **Private** profile only. **Do not disable Windows Defender Firewall completely.**
  - Quick check via **Administrator PowerShell** (optional):
    ```powershell
    New-NetFirewallRule -DisplayName "ScreenSense AI (LAN Port 5000)" -Direction Inbound -Protocol TCP -LocalPort 5000 -Profile Private -Action Allow
    ```
- **Wrong network profile**: Ensure your Wi-Fi connection in Windows Settings is marked **Private** (on trusted home/hotspot networks).
- **Wi-Fi Client / AP Isolation**: Campus, office, hotel, and Guest Wi-Fi networks often block device-to-device connections. Use a trusted home Wi-Fi network or turn on **Windows Mobile Hotspot** / your phone's personal hotspot.
- **Multiple network adapters**: Check the "Other interfaces" line beneath the Mobile Access URL on the laptop dashboard (e.g., virtual adapters vs. Wi-Fi vs. hotspot).
- **Only `127.0.0.1` shown**: Connect the laptop to Wi-Fi or a hotspot, then click the Refresh icon in the Mobile Connection panel.

---

## Privacy & Security Considerations

- **Screen Monitoring is Opt-In**: Capture never begins until you explicitly click **Start Monitoring** or **Scan Screen Once**.
- **Third-Party Data Disclosure**: When `AI_MODE=gemini` and monitoring is running, compressed JPEG captures of changed screen regions are sent to **Google's Gemini API** for analysis. No other third party receives screen content.
- **No Raw Screenshots Broadcast or Stored**: Screenshots are processed in memory, never saved to disk by default, never written to SQLite, and never broadcast to mobile browsers (optional preview is laptop-only).
- **Access Control**:
  - Unauthenticated Wi-Fi devices receive `401 Unauthorized` on protected REST endpoints and are rejected on Socket.IO handshake.
  - Only direct loopback connections with a loopback `Host` header (`localhost`, `127.0.0.1`, `::1`) receive the laptop admin cookie (preventing DNS rebinding attacks).
  - Paired mobile devices only get read access to live answers, status, and history — admin controls (`/api/monitor/*`, `/api/settings`, `/api/devices/*`, `/api/preview`, delete history) require the laptop session.
  - Pairing attempts are rate-limited (`5` failed attempts per minute → `60s` lockout), codes expire automatically, and session tokens are stored hashed (SHA-256).
- **Local HTTP Limitations**: By default, LAN traffic uses plain `http://`. Use ScreenSense AI only on **trusted private networks**.
- **Optional Local HTTPS**: Run `.\.venv\Scripts\python.exe scripts\generate_cert.py` to generate a self-signed certificate with your local IPv4 SANs, then set `SSL_CERT_FILE` and `SSL_KEY_FILE` in `backend\.env`. Mobile browsers will display a self-signed certificate prompt on first visit.

---

## Known Limitations

- Cannot (and will not attempt to) capture OS-protected windows, UAC prompts, lock screens, or DRM-protected video surfaces.
- Physical phone Wi-Fi pairing, Android/iPhone browser rendering, and real-world live Gemini API latency must be verified on your own devices and network with a real `GEMINI_API_KEY`.
- Local OCR (`pytesseract`) is optional; when Tesseract is not installed, ScreenSense AI uses perceptual hashing + pixel diff gating and sends changed frames directly to Gemini Vision.
- AI confidence estimates are heuristic model estimates, not guarantees of accuracy. Always verify important answers.

---

## REST API & Socket.IO Reference

| Method | Endpoint | Auth Scope | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Server & AI health check |
| `GET` | `/api/auth/me` | Public / Auto-laptop | Session status (issues laptop cookie on loopback) |
| `POST` | `/api/pair` | Public (rate-limited) | Pair mobile device with 6-digit code |
| `POST` | `/api/auth/logout` | Mobile | Disconnect current mobile session |
| `POST` | `/api/pair/regenerate` | Laptop | Rotate temporary pairing code |
| `GET` | `/api/status` | Laptop / Mobile | Monitoring status, stats, AI status (laptop adds pairing/devices/settings) |
| `GET` | `/api/network` | Laptop | Local IPv4, mobile URL, QR data URI, troubleshooting |
| `GET` | `/api/monitors` | Laptop | Detect connected displays |
| `GET` | `/api/monitors/snapshot` | Laptop | Single JPEG snapshot for region selector |
| `GET` | `/api/preview` | Laptop | In-memory preview JPEG when enabled |
| `POST` | `/api/monitor/start` | Laptop | Start background monitoring |
| `POST` | `/api/monitor/pause` | Laptop | Pause monitoring |
| `POST` | `/api/monitor/resume` | Laptop | Resume monitoring |
| `POST` | `/api/monitor/stop` | Laptop | Stop monitoring |
| `POST` | `/api/monitor/capture-once` | Laptop | Immediate one-shot capture & analysis |
| `GET` | `/api/settings` | Laptop | Read non-secret settings & capabilities |
| `POST` | `/api/settings` | Laptop | Validate & persist runtime settings |
| `POST` | `/api/ai/test` | Laptop | Test active AI provider connectivity |
| `GET` | `/api/stats` | Laptop / Mobile | Cumulative counters & average latency |
| `GET` | `/api/answers/latest` | Laptop / Mobile | Latest detected question/answer batch |
| `GET` | `/api/history` | Laptop / Mobile | Searchable & filterable SQLite answer history |
| `DELETE` | `/api/history` | Laptop | Clear all history |
| `DELETE` | `/api/history/:id` | Laptop | Delete a single history entry |
| `GET` | `/api/devices` | Laptop | List paired/pending devices |
| `POST` | `/api/devices/:id/approve` | Laptop | Approve pending device |
| `DELETE` | `/api/devices/:id` | Laptop | Disconnect and revoke one device |
| `POST` | `/api/devices/revoke-all` | Laptop | Revoke all device sessions & rotate pairing code |

**Socket.IO Events**: `connection_status`, `monitoring_status`, `processing_status`, `question_detected`, `answer_generated`, `statistics_updated`, `devices_updated`, `history_updated`, `error`, `session_revoked`.

---

## Testing

### Local Sample Question Page
Once the server is running, open **`http://127.0.0.1:5000/sample-questions.html`** to switch between sample MCQ, Math, Programming, Multi-Question, and blank screens while monitoring.

### Automated Tests & Typecheck
```powershell
# Backend unit & integration tests
.\.venv\Scripts\python.exe -m pytest backend\tests -v

# Frontend TypeScript check & production build
cd frontend
npm run typecheck
npm run build
```
