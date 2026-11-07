@echo off
chcp 65001 >nul
title Orange Custom - feedback sheet
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 24+ is required. Or use the runtime bundled in the game package:
  echo   runtime\node.exe serve.mjs --open
  pause
  exit /b 1
)
echo Opening http://127.0.0.1:24570/  (close this window, or press Ctrl+C, to stop)
echo Data: data\feedback.json   Docs: README.md
node serve.mjs --open
pause
