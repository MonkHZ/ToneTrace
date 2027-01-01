# One-time setup for AI stem separation (Demucs, CPU). Creates a Python venv
# outside OneDrive so the ~1 GB of packages is not synced.
$venv = Join-Path $HOME ".venvs\tonetrace"
if (-not (Test-Path $venv)) { python -m venv $venv }
$py = Join-Path $venv "Scripts\python.exe"
& $py -m pip install --upgrade pip
& $py -m pip install torch==2.5.1 torchaudio==2.5.1 --index-url https://download.pytorch.org/whl/cpu
& $py -m pip install demucs==4.0.1 soundfile
Write-Host "Done. Start the app with .\start.ps1"
