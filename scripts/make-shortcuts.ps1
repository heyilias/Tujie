# Puts "TuJie" (start) and "Stop TuJie" on the desktop, with TuJie's icon.
$root = Split-Path -Parent $PSScriptRoot
$icon = Join-Path $root "app\resources\icon.ico"
$desktop = [Environment]::GetFolderPath("Desktop")
$shell = New-Object -ComObject WScript.Shell
foreach ($s in @(@{ Name = "TuJie"; Script = "tujie-start.ps1" }, @{ Name = "Stop TuJie"; Script = "tujie-stop.ps1" })) {
  $link = $shell.CreateShortcut((Join-Path $desktop "$($s.Name).lnk"))
  $link.TargetPath = "powershell.exe"
  $link.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $PSScriptRoot $s.Script)`""
  $link.WorkingDirectory = $root
  $link.IconLocation = $icon
  $link.Save()
}
Write-Host "Desktop shortcuts made: TuJie, Stop TuJie"
