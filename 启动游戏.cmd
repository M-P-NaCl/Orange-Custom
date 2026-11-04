@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Orange Custom
set "forgeNode=runtime\node.exe"
if not exist "%forgeNode%" (
  set "forgeNode=node.exe"
  where node >nul 2>nul
  if errorlevel 1 (
    echo 当前为源代码目录。请使用附带 runtime 的 Windows 发布包，或先安装 Node.js 24。
    pause
    exit /b 1
  )
  if not exist "dist\build-id.txt" (
    call npm.cmd install
    if errorlevel 1 exit /b 1
    call npm.cmd run build
    if errorlevel 1 exit /b 1
  )
)
"%forgeNode%" dist\server.mjs --open-browser
set "forgeExit=%errorlevel%"
if not "%forgeExit%"=="0" pause
exit /b %forgeExit%
