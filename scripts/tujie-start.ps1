# Starts TuJie: the agent (its own minimised window, "TuJie agent"), then the app (the T in the
# tray). Run it from Start-TuJie.cmd or the desktop shortcut. Safe to run twice: a running agent
# is reused.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$health = "http://127.0.0.1:8765/health"

function Test-Agent {
  try { Invoke-RestMethod -Uri $health -TimeoutSec 2 | Out-Null; return $true } catch { return $false }
}

Write-Host "TuJie: starting..." -ForegroundColor Cyan
if (Test-Agent) {
  Write-Host "  agent already running"
} else {
  Start-Process -FilePath "cmd.exe" -WindowStyle Minimized -WorkingDirectory (Join-Path $root "agent") `
    -ArgumentList '/k', 'title TuJie agent && uv run python -m tujie_agent'
  Write-Host -NoNewline "  waiting for the agent"
  $deadline = (Get-Date).AddSeconds(90)
  while (-not (Test-Agent)) {
    if ((Get-Date) -gt $deadline) { Write-Host ""; throw "the agent did not start: open the 'TuJie agent' window to see why" }
    Write-Host -NoNewline "."
    Start-Sleep -Seconds 1
  }
  Write-Host " ready"
}

$running = Get-CimInstance Win32_Process -Filter "Name = 'electron.exe'" |
  Where-Object { $_.CommandLine -like "*tujie*app*" }
if ($running) {
  Write-Host "  app already running (the T in the tray)"
} else {
  Start-Process -FilePath "cmd.exe" -WindowStyle Minimized -WorkingDirectory (Join-Path $root "app") `
    -ArgumentList '/k', 'title TuJie app && npm run dev'
  Write-Host "  app starting: the T appears in the tray in a few seconds"
}
Write-Host "Ready: press Ctrl+Shift+E and drag a box around anything." -ForegroundColor Green
Start-Sleep -Seconds 4
