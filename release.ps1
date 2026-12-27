param([string]$Destination, [switch]$PersonalTiempos)

$ErrorActionPreference = 'Stop'
if (!$Destination) {
    $parent = Split-Path -Parent $PSScriptRoot
    # In the portable layout the checkout lives under the deployment root.
    $Destination = if ((Split-Path -Leaf $PSScriptRoot) -eq 'rust' -and
                       (Split-Path -Leaf $parent) -eq 'Inventory (Rust)') {
        $parent
    } else {
        $PSScriptRoot
    }
}
$root = (Resolve-Path -LiteralPath $Destination).Path
$exe = Join-Path $root 'Inventory.exe'
$stage = Join-Path $root ("Inventory-{0}.tmp" -f [guid]::NewGuid())
Push-Location -LiteralPath $PSScriptRoot
try {
    $buildArgs = @()
    $target = 'target'
    if ($PersonalTiempos) {
        $buildArgs = @('--features', 'personal-tiempos')
        $target = 'target\personal'
    }
    cargo test --locked @buildArgs
    if ($LASTEXITCODE -ne 0) { throw 'Tests failed.' }
    cargo build --release --locked --target-dir $target @buildArgs
    if ($LASTEXITCODE -ne 0) { throw 'Release build failed.' }
    $source = Join-Path $target 'release\Inventory.exe'
    $hash = (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash
    if (!$PersonalTiempos) {
        Set-Content -LiteralPath "$source.sha256" -Encoding Ascii -Value "$($hash.ToLowerInvariant())  Inventory.exe"
    }
    Copy-Item -LiteralPath $source -Destination $stage
    if ((Get-FileHash -LiteralPath $stage).Hash -ne $hash) { throw 'Copy verification failed.' }
    if (Test-Path -LiteralPath $exe) {
        [IO.File]::Replace($stage, $exe, [System.Management.Automation.Language.NullString]::Value)
    } else {
        [IO.File]::Move($stage, $exe)
    }
    Get-FileHash -LiteralPath $exe -Algorithm SHA256
} finally {
    if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage }
    Pop-Location
}
