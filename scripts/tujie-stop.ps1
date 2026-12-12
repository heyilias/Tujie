# Stops TuJie: the app and the agent started from this folder (nothing else).
$root = (Split-Path -Parent $PSScriptRoot).ToLower()
$mine = Get-CimInstance Win32_Process | Where-Object {
  $cmd = "$($_.CommandLine)".ToLower()
  ($cmd.Contains($root) -and ($_.Name -in "electron.exe", "node.exe", "python.exe")) -or
  ($_.Name -eq "python.exe" -and $cmd.Contains("-m tujie_agent")) -or
  ($_.Name -eq "cmd.exe" -and ($cmd.Contains("title tujie agent") -or $cmd.Contains("title tujie app")))
}
foreach ($p in $mine) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
Write-Host "TuJie stopped ($(@($mine).Count) processes)." -ForegroundColor Cyan
Start-Sleep -Seconds 2
