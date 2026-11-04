@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-game.ps1" -Stop
set "forgeExit=%errorlevel%"
if not "%forgeExit%"=="0" pause
exit /b %forgeExit%
