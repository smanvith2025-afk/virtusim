<#
.SYNOPSIS  Start the VIRTUSIM engine server and the Vite dev server in two windows.
           Open http://localhost:5173 afterwards.
#>
param([ValidateSet('Debug', 'Release')][string]$Config = 'Debug', [int]$Seed = 42)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $root "build/backend/$Config/virtusim_server.exe"
if (-not (Test-Path $exe)) { throw "Server not built. Run scripts/build.ps1 first." }
New-Item -ItemType Directory -Force -Path (Join-Path $root 'out') | Out-Null
Start-Process -FilePath $exe -ArgumentList '--port', '18080', '--seed', $Seed, '--db', (Join-Path $root 'out/virtusim.db') -WorkingDirectory $root
Start-Process -FilePath 'npm.cmd' -ArgumentList 'run', 'dev' -WorkingDirectory (Join-Path $root 'frontend')
Write-Host 'Engine: http://127.0.0.1:18080  |  UI: http://localhost:5173'
