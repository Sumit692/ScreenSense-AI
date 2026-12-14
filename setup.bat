@echo off
setlocal enabledelayedexpansion

title ScreenSense AI - Setup
cd /d "%~dp0"

echo ================================================================
echo   ScreenSense AI - Automated Windows Setup
echo ================================================================
echo.

:: 1. Check Python installation
where python >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Python is not installed or not in PATH.
    echo Please install Python 3.11 or 3.12 from https://www.python.org/downloads/
    echo Make sure to check "Add Python to PATH" during installation.
    pause
    exit /b 1
)
for /f "tokens=*" %%v in ('python --version 2^>^&1') do set PY_VER=%%v
echo [OK] Found %PY_VER%

:: 2. Check Node.js installation
where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js is not installed or not in PATH.
    echo Please install Node.js LTS from https://nodejs.org/
    pause
    exit /b 1
)
for /f "tokens=*" %%v in ('node --version 2^>^&1') do set NODE_VER=%%v
echo [OK] Found Node.js %NODE_VER%

where npm >nul 2>nul
if errorlevel 1 (
    echo [ERROR] npm is not available in PATH.
    pause
    exit /b 1
)

:: 3. Create Python virtual environment if missing
if not exist ".venv\Scripts\python.exe" (
    echo.
    echo [1/6] Creating Python virtual environment...
    python -m venv .venv
    if errorlevel 1 (
        echo [ERROR] Failed to create Python virtual environment.
        pause
        exit /b 1
    )
) else (
    echo.
    echo [1/6] Using existing Python virtual environment (.venv).
)

:: 4. Install backend dependencies
echo.
echo [2/6] Installing backend Python dependencies...
".venv\Scripts\python.exe" -m pip install --upgrade pip
".venv\Scripts\python.exe" -m pip install -r backend\requirements.txt
if errorlevel 1 (
    echo [ERROR] Failed to install backend dependencies.
    pause
    exit /b 1
)

:: 5. Install frontend dependencies and build
echo.
echo [3/6] Installing frontend npm dependencies...
pushd frontend
call npm install
if errorlevel 1 (
    popd
    echo [ERROR] Failed to install frontend dependencies.
    pause
    exit /b 1
)

echo.
echo [4/6] Building production React frontend...
call npm run build
if errorlevel 1 (
    popd
    echo [ERROR] Frontend production build failed.
    pause
    exit /b 1
)
popd

:: 6. Create backend\.env from .env.example ONLY if it does not exist
echo.
echo [5/6] Checking environment configuration...
if not exist "backend\.env" (
    copy "backend\.env.example" "backend\.env" >nul
    echo [CREATED] backend\.env from backend\.env.example
    echo [ACTION REQUIRED] Open backend\.env and replace "your_api_key_here" with your real Gemini API key.
) else (
    echo [OK] Existing backend\.env preserved (not overwritten).
)

:: 7. Initialize SQLite database & check Gemini API configuration without exposing the key
echo.
echo [6/6] Initializing SQLite database and verifying configuration...
".venv\Scripts\python.exe" -c "import sys; sys.path.insert(0, 'backend'); from config import ConfigManager; from database import Database; c = ConfigManager(); Database(c.db_path); print('[OK] SQLite database initialized at', c.db_path); print('[OK] AI_MODE =', c.get_settings().ai_mode); print('[OK] GEMINI_MODEL =', c.gemini_model); print('[OK] GEMINI_API_KEY configured:' , 'YES' if c.has_gemini_api_key else 'NO (set GEMINI_API_KEY in backend\\.env or use Mock AI Mode for testing)')"
if errorlevel 1 (
    echo [ERROR] Database initialization failed.
    pause
    exit /b 1
)

echo.
echo ================================================================
echo   Setup Complete!
echo ================================================================
echo   1. Configure GEMINI_API_KEY in backend\.env (never commit it).
echo   2. Double-click start.bat to launch ScreenSense AI.
echo   3. Connect your phone to the same Wi-Fi and scan the QR code.
echo ================================================================
echo.
pause
endlocal
