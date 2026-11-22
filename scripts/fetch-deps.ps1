<#
.SYNOPSIS
  Downloads pinned third-party C++ dependencies into backend/third_party.
  After this runs once, every CMake configure/build is fully offline and reproducible.
.NOTES
  Pinned versions are recorded in backend/third_party/VERSIONS.txt.
#>
param([switch]$Force)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$root = Split-Path -Parent $PSScriptRoot
$tp   = Join-Path $root 'backend\third_party'
$dl   = Join-Path $tp '_downloads'
New-Item -ItemType Directory -Force -Path $dl | Out-Null

$archives = @(
  @{ Name = 'crow';       Url = 'https://github.com/CrowCpp/Crow/archive/refs/tags/v1.2.1.zip';               Top = 'Crow-1.2.1' },
  @{ Name = 'asio';       Url = 'https://github.com/chriskohlhoff/asio/archive/refs/tags/asio-1-30-2.zip';    Top = 'asio-asio-1-30-2' },
  @{ Name = 'googletest'; Url = 'https://github.com/google/googletest/archive/refs/tags/v1.15.2.zip';         Top = 'googletest-1.15.2' },
  @{ Name = 'sqlite';     Url = 'https://www.sqlite.org/2024/sqlite-amalgamation-3460100.zip';                Top = 'sqlite-amalgamation-3460100' }
)

foreach ($a in $archives) {
  $dest = Join-Path $tp $a.Name
  if ((Test-Path $dest) -and -not $Force) { Write-Host "[skip] $($a.Name) already present"; continue }
  $zip = Join-Path $dl "$($a.Name).zip"
  Write-Host "[get ] $($a.Url)"
  Invoke-WebRequest -Uri $a.Url -OutFile $zip -UseBasicParsing
  $tmp = Join-Path $dl "$($a.Name)_x"
  if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
  Expand-Archive -Path $zip -DestinationPath $tmp
  if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
  Move-Item (Join-Path $tmp $a.Top) $dest
  Remove-Item $tmp -Recurse -Force
}

$jsonDir = Join-Path $tp 'nlohmann\include\nlohmann'
if (-not (Test-Path (Join-Path $jsonDir 'json.hpp')) -or $Force) {
  New-Item -ItemType Directory -Force -Path $jsonDir | Out-Null
  Write-Host '[get ] nlohmann/json v3.11.3'
  Invoke-WebRequest -Uri 'https://github.com/nlohmann/json/releases/download/v3.11.3/json.hpp' -OutFile (Join-Path $jsonDir 'json.hpp') -UseBasicParsing
}

@"
crow        v1.2.1   https://github.com/CrowCpp/Crow
asio        1.30.2   https://github.com/chriskohlhoff/asio (standalone, header-only)
googletest  v1.15.2  https://github.com/google/googletest
sqlite      3.46.1   https://www.sqlite.org (amalgamation)
nlohmann    v3.11.3  https://github.com/nlohmann/json (single header)
"@ | Set-Content (Join-Path $tp 'VERSIONS.txt')

Remove-Item $dl -Recurse -Force
Write-Host 'Dependencies ready.'
