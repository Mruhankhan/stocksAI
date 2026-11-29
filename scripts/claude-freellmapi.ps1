[CmdletBinding()]
param(
  [ValidateSet('smart', 'fast', 'balanced')]
  [string]$Mode = 'smart',
  [string]$Model,
  [string]$Resume,
  [switch]$Desktop,
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]]$ClaudeArgs
)

$ErrorActionPreference = 'Stop'
$gatewayRoot = 'C:\Users\mruha\Documents\GitHub\freellmapi'
$gateway = 'http://localhost:3001'
$route = if ($Model) { $Model } else { "auto:$Mode" }
$credential = $env:FREELLMAPI_API_KEY

try {
  if (-not $credential) {
    $driver = Join-Path $gatewayRoot 'node_modules\better-sqlite3'
    $databasePath = Join-Path $gatewayRoot 'server\data\freeapi.db'
    if (-not (Test-Path $driver) -or -not (Test-Path $databasePath)) {
      throw 'Set FREELLMAPI_API_KEY for this PowerShell process, or install FreeLLMAPI at the documented local path.'
    }
    $credential = & node.exe (Join-Path $PSScriptRoot 'read-freellmapi-key.cjs')
  }
  if (-not $credential) { throw 'No unified FreeLLMAPI key was found.' }

  $env:ANTHROPIC_BASE_URL = $gateway
  $env:ANTHROPIC_AUTH_TOKEN = $credential
  Remove-Item Env:ANTHROPIC_API_KEY -ErrorAction SilentlyContinue
  $env:CLAUDE_CODE_AUTO_MODE_SERVER = '0'
  $env:CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY = '1'
  $env:ANTHROPIC_MODEL = $route
  $env:ANTHROPIC_DEFAULT_OPUS_MODEL = $route
  $env:ANTHROPIC_DEFAULT_SONNET_MODEL = $route
  $env:ANTHROPIC_DEFAULT_HAIKU_MODEL = 'auto:fast'

  if (-not (Get-Command claude -ErrorAction SilentlyContinue)) {
    throw 'Claude Code is not on PATH. Install or launch it from your normal Claude installation.'
  }

  $arguments = @('--model', $route)
  if ($Resume) {
    $arguments += @('--resume', $Resume, '--fork-session')
  }
  if ($Desktop) { $arguments += '--desktop' }
  if ($Verify) {
    $arguments += @('--print', '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence', '--output-format', 'json', 'Reply with exactly: Launcher verified.')
  }

  Write-Host "Launching a separate Claude process with FreeLLMAPI ($route)."
  Write-Host 'Fallback is enabled. Existing sessions and global Claude settings are unchanged.'
  & claude @arguments
  exit $LASTEXITCODE
}
finally {
  Remove-Item Env:ANTHROPIC_BASE_URL,Env:ANTHROPIC_AUTH_TOKEN,Env:ANTHROPIC_MODEL,Env:ANTHROPIC_DEFAULT_OPUS_MODEL,Env:ANTHROPIC_DEFAULT_SONNET_MODEL,Env:ANTHROPIC_DEFAULT_HAIKU_MODEL -ErrorAction SilentlyContinue
  $credential = $null
}
