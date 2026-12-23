# Launches FastAPI (port 8000) and Next.js PWA (port 3000) locally
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot

$ApiDir = Join-Path $Root "api"
$WebDir = Join-Path $Root "web"
$PythonExe = Join-Path $ApiDir ".venv\Scripts\python.exe"

if (-not (Test-Path $PythonExe)) {
    Write-Error "Python venv not found at $PythonExe. Run 'python -m venv .venv' and install dependencies in api/."
}

Write-Host "Starting Fashion Twin API on http://localhost:8000 ..." -ForegroundColor Cyan
$ApiProc = Start-Process -FilePath $PythonExe -ArgumentList "-m", "uvicorn", "app.main:app", "--reload", "--port", "8000" -WorkingDirectory $ApiDir -PassThru

Write-Host "Starting Fashion Twin Web on http://localhost:3000 ..." -ForegroundColor Cyan
$WebProc = Start-Process -FilePath "npm.cmd" -ArgumentList "run", "dev" -WorkingDirectory $WebDir -PassThru

Write-Host "Both services started. Press Ctrl+C to stop." -ForegroundColor Green
try {
    Wait-Process -Id $ApiProc.Id, $WebProc.Id
} finally {
    if (-not $ApiProc.HasExited) { Stop-Process -Id $ApiProc.Id -Force }
    if (-not $WebProc.HasExited) { Stop-Process -Id $WebProc.Id -Force }
}
