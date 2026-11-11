@echo off
chcp 65001 >nul
title Orange Custom - text entry sheet
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 24+ is required. Or use the runtime bundled in the game package:
  echo   ..\..\release\OrangeCustom-*-win-x64\runtime\node.exe serve.mjs --open
  pause
  exit /b 1
)
setlocal
rem Double-click opens the browser. Agents and headless runs can set FORGE_TEXTS_NO_OPEN=1
rem to start the service only; extra arguments pass through (e.g. --port 24581 --data D:\tmp\texts).
set "OPENARG=--open"
if /i "%FORGE_TEXTS_NO_OPEN%"=="1" set "OPENARG="
echo Opening http://127.0.0.1:24571/   ^(close this window, or press Ctrl+C, to stop^)
echo The table is scanned live from ..\..\src\shared\text - it writes no source file.
echo Notes go to data\notes.json ^(local only, gitignored^). Commands and flags: README.md
node serve.mjs %OPENARG% %*
pause
