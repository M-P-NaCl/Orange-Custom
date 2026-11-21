@echo off
setlocal
title Orange Custom - SFX Picker
"%SystemRoot%\System32\where.exe" node.exe >nul 2>nul
if errorlevel 1 goto missing_node
node.exe "%~dp0server.mjs" --open-browser
if errorlevel 1 goto failed
exit /b 0

:missing_node
echo Node.js was not found. Install Node.js 24 or add it to PATH.
echo.
:failed
echo The SFX picker could not start. See the error above.
echo Keep this window open to read or copy the error.
pause
exit /b 1
