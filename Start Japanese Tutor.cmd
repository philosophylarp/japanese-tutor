@echo off
setlocal
cd /d "%~dp0"
title Japanese Tutor server - close this window to stop

where python >nul 2>nul
if errorlevel 1 (
  echo Python not found - opening index.html directly. The microphone may be blocked on file://.
  start "" "index.html"
  exit /b
)

python serve.py %*
if errorlevel 1 pause
exit /b
