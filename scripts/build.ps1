<#
.SYNOPSIS  Configure, build and test the VIRTUSIM backend (MSVC / Visual Studio 2026 generator).
.EXAMPLE   powershell -File scripts/build.ps1            # Debug build + CTest
.EXAMPLE   powershell -File scripts/build.ps1 -Config Release -SkipTests
#>
param([ValidateSet('Debug', 'Release')][string]$Config = 'Debug', [switch]$SkipTests, [switch]$E2E)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not (Test-Path 'backend/third_party/crow/include/crow.h')) { & "$PSScriptRoot/fetch-deps.ps1" }
if (-not (Test-Path 'build/CMakeCache.txt')) { cmake -S . -B build -G 'Visual Studio 18 2026' -A x64; if ($LASTEXITCODE) { exit $LASTEXITCODE } }
cmake --build build --config $Config --parallel; if ($LASTEXITCODE) { exit $LASTEXITCODE }
if (-not $SkipTests) { ctest --test-dir build -C $Config --output-on-failure; if ($LASTEXITCODE) { exit $LASTEXITCODE } }
if ($E2E) { node tests/e2e/smoke.mjs "build/backend/$Config/virtusim_server.exe"; if ($LASTEXITCODE) { exit $LASTEXITCODE } }
