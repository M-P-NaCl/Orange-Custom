param([switch] $NoBrowser, [switch] $Stop)

$projectPath = Split-Path -Parent $PSScriptRoot
$buildFile = Join-Path $projectPath 'dist\build-id.txt'
$port = if ($env:FORGE_PORT) { $env:FORGE_PORT } else { '24566' }
$address = "http://127.0.0.1:$port"

function Read-GameConfig {
    try { Invoke-RestMethod -Uri "$address/api/config" -TimeoutSec 1 }
    catch { $null }
}

function Test-GamePort {
    $client = New-Object System.Net.Sockets.TcpClient
    try { $client.Connect('127.0.0.1', [int]$port); $true }
    catch { $false }
    finally { $client.Dispose() }
}

function Stop-LocalGame {
    $config = Read-GameConfig
    if (-not $config.hostKey -or $config.localPort -ne [int]$port -or -not $config.rules) {
        if (Test-GamePort) {
            Write-Host "端口 $port 正被占用，但无法读取 Orange Custom 的服务信息。"
            exit 1
        }
        Write-Host "端口 $port 上没有运行中的本机游戏服务。"
        exit 0
    }
    try {
        $result = Invoke-RestMethod -Method Post -Uri "$address/api/quit" -Headers @{'X-Forge-Key'=$config.hostKey} -TimeoutSec 5 -ErrorAction Stop
        if ($result.ok -ne $true) { throw '本机服务没有确认停止请求。' }
    } catch {
        Write-Host "停止游戏失败（端口 $port）：$($_.Exception.Message)"
        exit 1
    }
    for ($attempt = 0; $attempt -lt 40; $attempt++) {
        if (-not (Test-GamePort)) {
            Write-Host "本机游戏服务已关闭（端口 $port）。"
            exit 0
        }
        Start-Sleep -Milliseconds 250
    }
    Write-Host "本机服务已收到停止请求，但端口 $port 仍被占用。"
    exit 1
}

if ($Stop) { Stop-LocalGame }

if (-not (Test-Path -LiteralPath $buildFile)) {
    Write-Host '缺少构建版本文件。请重新解压游戏包，或在源码目录运行 npm run build。'
    exit 1
}
$expected = (Get-Content -LiteralPath $buildFile -Raw).Trim()
$config = Read-GameConfig
if (-not $config.hostKey) {
    if (Test-GamePort) {
        Write-Host "端口 $port 正被占用，但无法读取 Orange Custom 的服务信息。"
        exit 1
    }
    $node = Join-Path $projectPath 'runtime\node.exe'
    if (-not (Test-Path -LiteralPath $node)) { $node = (Get-Command node.exe -ErrorAction Stop).Source }
    Start-Process -FilePath $node -ArgumentList @('dist/server.mjs') -WorkingDirectory $projectPath -WindowStyle Hidden
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        Start-Sleep -Milliseconds 250
        $config = Read-GameConfig
        if ($config.hostKey) { break }
    }
}
if (-not $config.hostKey) {
    Write-Host "启动失败，请检查本机端口 $port 是否被占用。"
    exit 1
}
if ($config.build -ne $expected) {
    Write-Host "本机已运行另一版本的 Orange Custom（$($config.build)）。请先双击「停止游戏.cmd」，再从当前游戏包启动。"
    exit 2
}
if (-not $NoBrowser) { Start-Process "$address/?build=$expected" }
