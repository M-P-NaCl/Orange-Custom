@echo off
chcp 65001 >nul
powershell -NoProfile -Command "try { $forgeConfig = Invoke-RestMethod -Uri 'http://127.0.0.1:24566/api/config' -TimeoutSec 3; Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:24566/api/quit' -Headers @{'X-Forge-Key'=$forgeConfig.hostKey} | Out-Null; Write-Host '本局已保存，本机游戏服务已关闭。' } catch { Write-Host '没有找到运行中的本机游戏服务。' }"
