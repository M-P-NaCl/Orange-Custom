param([switch] $NoBrowser)

$projectPath = Split-Path -Parent $PSScriptRoot
$buildFile = Join-Path $projectPath 'dist\build-id.txt'
$port = if ($env:FORGE_PORT) { $env:FORGE_PORT } else { '24566' }
$address = "http://127.0.0.1:$port"

function Read-GameConfig {
    try { Invoke-RestMethod -Uri "$address/api/config" -TimeoutSec 1 }
    catch { $null }
}

if (-not (Test-Path -LiteralPath $buildFile)) {
    Write-Host '缺少构建版本文件。请重新解压游戏包，或在源码目录运行 npm run build。'
    exit 1
}
$expected = (Get-Content -LiteralPath $buildFile -Raw).Trim()
$config = Read-GameConfig
if (-not $config.hostKey) {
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
