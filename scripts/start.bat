@echo off
rem Double-click launcher for StocksAI on Windows. Keys come from .env; see .env.example.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
pause
