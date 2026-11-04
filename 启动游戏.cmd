@echo off
chcp 65001 >nul
cd /d "%~dp0"
if exist "runtime\node.exe" (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$projectPath = (Get-Location).Path; try { $config = Invoke-RestMethod -Uri 'http://127.0.0.1:24566/api/config' -TimeoutSec 2; if (-not $config.hostKey) { throw 'port in use' } } catch { Start-Process -FilePath (Join-Path $projectPath 'runtime\node.exe') -ArgumentList @('dist/server.mjs') -WorkingDirectory $projectPath -WindowStyle Hidden; for ($attempt = 0; $attempt -lt 30; $attempt++) { Start-Sleep -Milliseconds 250; try { $config = Invoke-RestMethod -Uri 'http://127.0.0.1:24566/api/config' -TimeoutSec 1; if ($config.hostKey) { break } } catch {} } }; if ($config.hostKey) { Start-Process 'http://127.0.0.1:24566' } else { Write-Host '启动失败，请检查端口 24566 或运行 runtime\node.exe dist/server.mjs 查看错误。'; Read-Host '按回车退出' }"
) else (
  where node >nul 2>nul
  if errorlevel 1 (
    echo 当前为源代码目录。请使用附带 runtime 的 Windows 发布包，或先安装 Node.js 24。
    pause
    exit /b 1
  )
  if not exist "dist\server.mjs" (
    call npm.cmd install
    if errorlevel 1 exit /b 1
    call npm.cmd run build
    if errorlevel 1 exit /b 1
  )
  powershell -NoProfile -Command "Start-Process 'http://127.0.0.1:24566'"
  node dist/server.mjs
)
