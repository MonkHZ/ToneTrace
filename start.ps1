# Start ToneTrace with stem separation. Falls back to a plain static server if
# the Demucs environment has not been set up yet (see setup-stems.ps1).
$py = Join-Path $HOME ".venvs\tonetrace\Scripts\python.exe"
Set-Location $PSScriptRoot
if (Test-Path $py) { & $py server.py --preload }
else {
  Write-Host "Demucs not installed: stem separation disabled. Run .\setup-stems.ps1 to enable it."
  python server.py
}
