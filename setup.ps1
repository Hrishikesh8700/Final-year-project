$ErrorActionPreference = 'Stop'

if (-not (Get-Command py -ErrorAction SilentlyContinue)) {
    Write-Error 'Python 3.10+ is required. Install Python and enable the Python Launcher, then rerun .\setup.ps1.'
    exit 1
}

& py -3 --version
if ($LASTEXITCODE -ne 0) {
    Write-Error 'Python 3.10+ is required. Install Python and enable the Python Launcher, then rerun .\setup.ps1.'
    exit 1
}

if (-not (Test-Path -LiteralPath '.venv\Scripts\python.exe')) {
    & py -3 -m venv .venv
    if ($LASTEXITCODE -ne 0) { throw 'Failed to create .venv.' }
}

$venvPython = Join-Path (Get-Location) '.venv\Scripts\python.exe'
& $venvPython -m pip install --upgrade pip
if ($LASTEXITCODE -ne 0) { throw 'Failed to upgrade pip in .venv.' }
& $venvPython -m pip install -r requirements.txt
if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
Write-Host 'Environment ready. Activate it with: .\.venv\Scripts\Activate.ps1'
