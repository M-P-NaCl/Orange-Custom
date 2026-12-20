@echo off
chcp 65001 >nul
title Orange Custom - UI tool
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 24+ is required. Or use the runtime bundled in the game package:
  echo   ..\..\release\OrangeCustom-*-win-x64\runtime\node.exe serve.mjs --open
  pause
  exit /b 1
)
setlocal
rem Double-click opens the browser. Agents and headless runs can set FORGE_UI_NO_OPEN=1
rem to start the service only; extra arguments pass through (e.g. --port 24582).
set "OPENARG=--open"
if /i "%FORGE_UI_NO_OPEN%"=="1" set "OPENARG="
echo Opening http://127.0.0.1:24572/   ^(close this window, or press Ctrl+C, to stop^)
echo The tool starts an isolated game instance (.cache\ui-data) and proxies it - player data untouched.
echo Feedback and learned mapping go to data\ ^(local only, gitignored^). Commands and flags: README.md
node serve.mjs %OPENARG% %*
pause
