[CmdletBinding()]
param(
    [ValidateSet('start', 'stop', 'status', 'logs', 'model')]
    [string]$Action = 'start',
    [switch]$WithImageModel,
    [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot

function Invoke-Docker {
    param([string[]]$DockerArguments)
    & docker @DockerArguments
    if ($LASTEXITCODE -ne 0) {
        throw "Docker failed. Check Docker Desktop and run '.\medusa.cmd logs' for service errors."
    }
}

function New-LocalSecret {
    $bytes = New-Object byte[] 32
    $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $generator.GetBytes($bytes) } finally { $generator.Dispose() }
    return ([BitConverter]::ToString($bytes)).Replace('-', '').ToLowerInvariant()
}

function Initialize-LocalEnvironment {
    $envPath = Join-Path $projectRoot '.env'
    if (Test-Path -LiteralPath $envPath) {
        Write-Host 'Using existing .env (credentials preserved).'
        return
    }
    # Never generate new credentials for a database that may already be initialized.
    $volumes = @(& docker volume ls --filter 'label=com.docker.compose.volume=medusa_pg_data' --quiet)
    if ($LASTEXITCODE -ne 0) { throw 'Could not check existing database volumes.' }
    if ($volumes.Count -gt 0) {
        throw 'An existing MEDUSA database volume was found but .env is missing. Restore its original .env credentials before starting. No data was changed.'
    }
    $content = [IO.File]::ReadAllText((Join-Path $projectRoot '.env.example'))
    $content = $content.Replace('replace-with-migrator-password', (New-LocalSecret))
    $content = $content.Replace('replace-with-restricted-app-password', (New-LocalSecret))
    $content = $content.Replace('replace-with-secure-dev-only-jwt-secret', (New-LocalSecret))
    # CreateNew prevents overwriting a configuration created by another launcher.
    $stream = [IO.File]::Open($envPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write)
    try {
        $bytes = [Text.Encoding]::UTF8.GetBytes($content)
        $stream.Write($bytes, 0, $bytes.Length)
    } finally { $stream.Dispose() }
    Write-Host 'Created .env with separate random local credentials.'
}

function Install-ImageModel {
    $directory = Join-Path $projectRoot '.model-cache'
    [void][IO.Directory]::CreateDirectory($directory)
    $revision = '2a766f25def3f394fc6c7a4ebe638ee99b7472ff'
    $artifacts = [ordered]@{
        'deepfake_hybrid_final.onnx' = '1c0fb3da21885911398ec6c7b6f9d3053a90ce25a2bcd1a8602fa9ed94076693'
        'deepfake_hybrid_final.onnx.data' = 'a5a9916ef2bc4c49c927592f7add4d328f5a85ce55fc8408f393e25e7f164267'
    }
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    foreach ($name in $artifacts.Keys) {
        $target = Join-Path $directory $name
        if ((Test-Path -LiteralPath $target) -and
            (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLowerInvariant() -eq $artifacts[$name]) {
            Write-Host "Verified $name"
            continue
        }
        $partial = Join-Path $directory ('.download-' + [guid]::NewGuid().ToString('N'))
        try {
            Write-Host "Downloading $name (image model, approximately 51 MB total)..."
            Invoke-WebRequest -UseBasicParsing -Uri "https://huggingface.co/nihal4/Deep_Fake_Hybrid_Model/resolve/$revision/$name" -OutFile $partial -TimeoutSec 300
            if ((Get-FileHash -LiteralPath $partial -Algorithm SHA256).Hash.ToLowerInvariant() -ne $artifacts[$name]) {
                throw "Checksum verification failed for $name. The downloaded file was rejected."
            }
            Move-Item -LiteralPath $partial -Destination $target -Force
        } finally {
            if (Test-Path -LiteralPath $partial) { Remove-Item -LiteralPath $partial }
        }
    }
    Write-Host 'Image model installed and checksum-verified.'
}

Push-Location $projectRoot
try {
    if ($Action -eq 'model') {
        Install-ImageModel
        Write-Host 'Run .\medusa.cmd to start MEDUSA, or restart the backend if it is already running.'
        return
    }
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        throw 'Install Docker Desktop, enable Linux containers, then run .\medusa.cmd again.'
    }
    $engineType = & docker info --format '{{.OSType}}' 2>$null
    if ($LASTEXITCODE -ne 0) { throw 'Start Docker Desktop and wait until its engine is running, then retry .\medusa.cmd.' }
    if ($engineType -ne 'linux') { throw 'Switch Docker Desktop to Linux containers, then retry .\medusa.cmd.' }
    Invoke-Docker -DockerArguments @('compose', 'version')
    if ($Action -eq 'start') {
        Initialize-LocalEnvironment
        [void][IO.Directory]::CreateDirectory((Join-Path $projectRoot '.model-cache'))
        if ($WithImageModel) { Install-ImageModel }
        Write-Host 'Starting MEDUSA. The first run downloads and builds dependencies; this may take several minutes.'
        Invoke-Docker -DockerArguments @('compose', 'up', '-d', '--build', '--wait', '--wait-timeout', '600')
        Write-Host 'MEDUSA is ready: http://localhost:5173'
        if (-not $WithImageModel) { Write-Host 'To enable Deepfake Scan: .\medusa.cmd start -WithImageModel' }
        if (-not $NoBrowser) { Start-Process 'http://localhost:5173' -WindowStyle Hidden }
    } elseif ($Action -eq 'stop') {
        Invoke-Docker -DockerArguments @('compose', 'down')
        Write-Host 'Stopped MEDUSA. Database and local evidence were retained.'
    } elseif ($Action -eq 'status') {
        Invoke-Docker -DockerArguments @('compose', 'ps', '-a')
    } elseif ($Action -eq 'logs') {
        Invoke-Docker -DockerArguments @('compose', 'logs', '--tail=100', 'backend', 'frontend', 'migrate', 'postgres')
    }
} catch {
    Write-Host "MEDUSA: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
} finally { Pop-Location }
