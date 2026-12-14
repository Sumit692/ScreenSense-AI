@echo off
setlocal enabledelayedexpansion

title ScreenSense AI - Local Server
cd /d "%~dp0"

echo ================================================================
echo   Starting ScreenSense AI
echo ================================================================

:: 1. Ensure setup has been run
if not exist ".venv\Scripts\python.exe" (
    echo [ERROR] Virtual environment not found.
    echo Please run setup.bat first to install dependencies and build the frontend.
    pause
    exit /b 1
)

if not exist "frontend\dist\index.html" (
    echo [ERROR] Production frontend build not found in frontend\dist.
    echo Please run setup.bat first.
    pause
    exit /b 1
)

if not exist "backend\.env" (
    echo [WARN] backend\.env not found. Copying from backend\.env.example...
    copy "backend\.env.example" "backend\.env" >nul
)

:: 2. Validate config and detect URLs without exposing API keys
set "CFG_TMP=%TEMP%\screensense_cfg_%RANDOM%.tmp"
".venv\Scripts\python.exe" scripts\print_config.py > "%CFG_TMP%"
if errorlevel 1 (
    del "%CFG_TMP%" >nul 2>nul
    echo [ERROR] Failed to read configuration. Verify Python dependencies with setup.bat.
    pause
    exit /b 1
)
for /f "usebackq tokens=1,* delims==" %%a in ("%CFG_TMP%") do set "%%a=%%b"
del "%CFG_TMP%" >nul 2>nul

if not defined LAPTOP_URL (
    echo [ERROR] Failed to read configuration. Verify Python dependencies with setup.bat.
    pause
    exit /b 1
)

echo.
echo   Laptop Dashboard : %LAPTOP_URL%
echo   Mobile Access URL: %MOBILE_URL%
echo   AI Mode          : %AI_MODE%
if /I "%AI_MODE%"=="gemini" (
    if /I "%KEY_OK%"=="NO" (
        echo   [NOTE] GEMINI_API_KEY is not set in backend\.env.
        echo          Set it for live Gemini answers, or enable Mock AI Mode in Settings.
    ) else (
        echo   Gemini API Key   : Configured
    )
)
echo.
echo   Opening laptop dashboard in your default browser...
echo   Keep this window open while using ScreenSense AI. Press Ctrl+C to stop.
echo ================================================================
echo.

:: Open browser shortly after server starts
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process '%LAPTOP_URL%'"

:: Launch server
".venv\Scripts\python.exe" backend\app.py
if errorlevel 1 (
    echo.
    echo [ERROR] ScreenSense AI server exited with an error.
    echo If port 5000 is already in use, change PORT in backend\.env and restart.
    pause
    exit /b 1
)

endlocal
