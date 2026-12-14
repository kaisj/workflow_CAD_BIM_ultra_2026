# Build KJLBridge for all AutoCAD targets and stage binaries into release/.
# Usage: powershell -File plugins\autocad\build.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$proj = Join-Path $root "KJLBridge\KJLBridge.csproj"
$bin = Join-Path $root "KJLBridge\bin\Release"
$rel = Join-Path $root "release"

Push-Location (Split-Path $proj)
dotnet build -c Release
if ($LASTEXITCODE -ne 0) { Pop-Location; exit $LASTEXITCODE }
Pop-Location

$map = @{
    "net45"          = "acad2015"
    "net48"          = "acad2023"
    "net8.0-windows" = "acad2025"
    "net10.0-windows"= "acad2027"
}

foreach ($tfm in $map.Keys) {
    $src = Join-Path $bin $tfm
    $dst = Join-Path $rel $map[$tfm]
    New-Item -ItemType Directory -Force -Path $dst | Out-Null
    Get-ChildItem $src -Include KJLBridge.dll,KJLBridge.pdb,KJLBridge.deps.json,Newtonsoft.Json.dll -File |
        Copy-Item -Destination $dst -Force
    Write-Host "staged -> release\$($map[$tfm])"
}
Write-Host "OK"
