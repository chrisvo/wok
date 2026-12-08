param([Parameter(Mandatory)] [string] $Installer)

$ErrorActionPreference = 'Stop'
$classes = 'Registry::HKEY_CURRENT_USER\Software\Classes'
$fileVerb = "$classes\*\shell\Wok.CreateZip"
$directoryVerb = "$classes\Directory\shell\Wok.CreateZip"
$zipVerb = "$classes\SystemFileAssociations\.zip\shell\Wok.ExtractHere"
$fixture = Join-Path $env:RUNNER_TEMP "Wok Explorer $([Guid]::NewGuid())"

function Invoke-WokProcess([string] $Executable, [string[]] $Arguments) {
    $start = [System.Diagnostics.ProcessStartInfo]::new($Executable)
    $start.UseShellExecute = $false
    foreach ($arg in $Arguments) {
        $start.ArgumentList.Add($arg)
    }
    $process = [System.Diagnostics.Process]::Start($start)
    try {
        if (-not $process.WaitForExit(60000)) {
            $process.Kill($true)
            throw "$Executable timed out"
        }
        if ($process.ExitCode -ne 0) {
            throw "$Executable exited with code $($process.ExitCode)"
        }
    } finally {
        $process.Dispose()
    }
}

function Get-WokCommand([string] $Key, [string] $Action) {
    $command = (Get-Item -LiteralPath "$Key\command").GetValue('')
    $pattern = '^"([^"]+)" ' + [regex]::Escape($Action) + ' "%1"$'
    if ($command -notmatch $pattern) {
        throw "Unexpected Explorer command $command"
    }
    if ((Get-Item -LiteralPath $Key).GetValue('MultiSelectModel') -ne 'Single') {
        throw "Missing single-selection setting for $Key"
    }
    return $Matches[1]
}

Invoke-WokProcess (Resolve-Path -LiteralPath $Installer).Path @('/S')
$executable = Get-WokCommand $fileVerb '--wok-create-zip'
$uninstaller = Join-Path (Split-Path -Parent $executable) 'Uninstall Wok.exe'
try {
    if ((Get-WokCommand $directoryVerb '--wok-create-zip') -ne $executable -or
        (Get-WokCommand $zipVerb '--wok-extract-here') -ne $executable) {
        throw 'Explorer commands point to different executables'
    }

    New-Item -ItemType Directory -Path $fixture | Out-Null
    $folder = Join-Path $fixture 'Field & notes'
    New-Item -ItemType Directory -Path $folder | Out-Null
    $source = Join-Path $folder 'notes.txt'
    Set-Content -LiteralPath $source -NoNewline -Value 'Original'
    Invoke-WokProcess $executable @('--wok-create-zip', $source)
    if (-not (Test-Path -LiteralPath "$source.zip")) {
        throw 'Create ZIP failed for a single file'
    }
    Invoke-WokProcess $executable @('--wok-create-zip', $folder)
    Set-Content -LiteralPath $source -NoNewline -Value 'Keep this'
    Invoke-WokProcess $executable @('--wok-extract-here', "$folder.zip")
    $extracted = Join-Path $fixture 'Field & notes (2)\Field & notes\notes.txt'
    if ((Get-Content -LiteralPath $extracted -Raw) -ne 'Original' -or
        (Get-Content -LiteralPath $source -Raw) -ne 'Keep this') {
        throw 'Extract Here did not preserve both copies'
    }
} finally {
    Invoke-WokProcess $uninstaller @('/S')
    if (Test-Path -LiteralPath $fixture) {
        Remove-Item -LiteralPath $fixture -Recurse -Force
    }
}

$verbs = @($fileVerb, $directoryVerb, $zipVerb)
$deadline = [DateTime]::UtcNow.AddSeconds(20)
while (($verbs | Where-Object { Test-Path -LiteralPath $_ }) -and [DateTime]::UtcNow -lt $deadline) {
    Start-Sleep -Milliseconds 200
}
foreach ($verb in $verbs) {
    if (Test-Path -LiteralPath $verb) {
        throw "Uninstall left an Explorer command at $verb"
    }
}
Write-Host 'Explorer registration, both ZIP actions, conflict handling, and uninstall passed.'
