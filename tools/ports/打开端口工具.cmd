@echo off
chcp 65001 >nul
title Orange Custom - port tool
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 24+ is required.
  pause
  exit /b 1
)
setlocal
rem Double-click closes every in-use project port (game, feedback, texts, UI tool, sfx, test ports).
rem Extra arguments pass through to filter, e.g.  port-tool.cmd 鐣岄潰宸ュ叿  or  port-tool.cmd --dry
echo Detecting and closing this project's ports...
node cli.mjs close %*
pause
