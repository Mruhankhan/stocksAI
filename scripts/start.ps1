<#
.SYNOPSIS
  Starts StocksAI on Windows.

.DESCRIPTION
  Default: builds the frontend and runs the FastAPI backend, which serves the
  built pages and the API on one port (http://127.0.0.1:4185/).
  -Dev: runs the backend in a second window and the Vite dev server
  (http://127.0.0.1:4173/, hot reload, proxies /api and /ws to the backend).

  Keys are read by the backend from .env (see .env.example). -FinImpulseToken
  overrides FINIMPULSE_TOKEN for this run only.

.EXAMPLE
  npm run stocksAI
  powershell -ExecutionPolicy Bypass -File scripts\start.ps1 -Dev
#>
param(
  [int]$Port = 4185,
  [string]$FinImpulseToken = "",
  [switch]$Dev,
  [switch]$NoBrowser
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if ($FinImpulseToken) { $env:FINIMPULSE_TOKEN = $FinImpulseToken }
$env:PORT = "$Port"

$python = if (Get-Command python -ErrorAction SilentlyContinue) { "python" } else { "py" }
if (-not (Test-Path (Join-Path $root "node_modules"))) { npm install }

if ($Dev) {
  Write-Host "Backend: http://127.0.0.1:$Port/api (separate window)"
  Start-Process -FilePath $python -ArgumentList "-m", "uvicorn", "backend.server:app", "--host", "127.0.0.1", "--port", "$Port" -WorkingDirectory $root
  $env:STOCKSAI_API_URL = "http://127.0.0.1:$Port"
  if (-not $NoBrowser) { Start-Process "http://127.0.0.1:4173/" }
  npm run dev
} else {
  npm run build
  if ($LASTEXITCODE -ne 0) { throw "Frontend build failed." }
  Write-Host "StocksAI running at http://127.0.0.1:$Port/  (Ctrl+C to stop)"
  if (-not $NoBrowser) { Start-Process "http://127.0.0.1:$Port/" }
  & $python -m uvicorn backend.server:app --host 127.0.0.1 --port $Port
}
