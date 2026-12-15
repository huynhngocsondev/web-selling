param(
  [string]$ArchivePath = (Join-Path $HOME 'Downloads\furniture_dev-setup-20261215-151320.archive.gz'),
  [string]$ProjectName = 'webselling-transfer',
  [string]$ExpectedSha256 = '47B1243E65FDD5171D181F0818C017656CE4C79A048BB689261FC4612F5E0556'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$statePath = Join-Path $root 'server/.docker-transfer-state.json'
$secretsPath = Join-Path $root 'server/.env.docker'

function Invoke-CheckedDocker {
  param([string[]]$Arguments)
  & docker @Arguments
  if ($LASTEXITCODE -ne 0) {
    throw "Docker failed (exit $LASTEXITCODE): docker $($Arguments -join ' ')"
  }
}

function Read-DockerValue {
  param([string[]]$Arguments)
  $value = & docker @Arguments
  if ($LASTEXITCODE -ne 0) { throw "Docker command failed (exit $LASTEXITCODE)." }
  return ($value | Select-Object -Last 1).Trim()
}

try {
  if ($ProjectName -notmatch '^[a-z][a-z0-9-]*$') {
    throw 'ProjectName must start with a lowercase letter and contain only a-z, 0-9 and hyphens.'
  }
  if ($ExpectedSha256 -notmatch '^[a-fA-F0-9]{64}$') { throw 'ExpectedSha256 must be a SHA-256 hash.' }
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw 'Install and start Docker Desktop in Linux containers mode first.'
  }
  if ((Read-DockerValue -Arguments @('info', '--format', '{{.OSType}}')) -ne 'linux') {
    throw 'Docker Desktop must be running in Linux containers mode.'
  }
  Set-Location $root

  if (-not (Test-Path $secretsPath)) {
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
      function New-DockerSecret {
        $bytes = New-Object byte[] 48
        $rng.GetBytes($bytes)
        return [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
      }
      "SESSION_SECRET=$(New-DockerSecret)`nSESSION_STORE_ENCRYPTION_KEY=$(New-DockerSecret)" |
        Set-Content -Path $secretsPath -Encoding ascii
    } finally {
      $rng.Dispose()
    }
    Write-Host 'Created local Docker session secrets (not printed; Git-ignored).'
  }
  Invoke-CheckedDocker -Arguments @('compose', '-p', $ProjectName, 'config', '--quiet')
  Invoke-CheckedDocker -Arguments @('compose', '-p', $ProjectName, 'up', '-d', 'mongo', 'mongo-init')
  Invoke-CheckedDocker -Arguments @('compose', '-p', $ProjectName, 'wait', 'mongo-init')
  $primary = Read-DockerValue -Arguments @(
    'compose', '-p', $ProjectName, 'exec', '-T', 'mongo',
    'mongosh', '--quiet', '--eval', 'db.hello().isWritablePrimary'
  )
  if ($primary -ne 'true') { throw 'MongoDB rs0 is not a writable primary.' }
  $volumeCreatedAt = Read-DockerValue -Arguments @(
    'volume', 'inspect', "${ProjectName}_mongo-data", '--format', '{{.CreatedAt}}'
  )
  $collections = Read-DockerValue -Arguments @(
    'compose', '-p', $ProjectName, 'exec', '-T', 'mongo',
    'mongosh', '--quiet', '--eval', "db.getSiblingDB('furniture_dev').getCollectionNames().length"
  )

  if ($collections -eq '0') {
    if (-not (Test-Path -LiteralPath $ArchivePath -PathType Leaf)) {
      throw "Put the MongoDB archive in Downloads, or run docker/start-local.ps1 -ArchivePath <path>. Expected: $ArchivePath"
    }
    $actualSha256 = (Get-FileHash -LiteralPath $ArchivePath -Algorithm SHA256).Hash
    if ($actualSha256 -ne $ExpectedSha256.ToUpperInvariant()) {
      throw 'Archive checksum does not match the approved backup. No restore was attempted.'
    }
    Write-Host 'Archive checksum matches; target database is empty. Restoring once.'
    Invoke-CheckedDocker -Arguments @(
      'compose', '-p', $ProjectName, 'cp', $ArchivePath, 'mongo:/tmp/furniture_dev.archive.gz'
    )
    $restoreArgs = @(
      '--gzip', '--archive=/tmp/furniture_dev.archive.gz',
      '--nsInclude=furniture_dev.*', '--nsExclude=furniture_dev.sessions'
    )
    Invoke-CheckedDocker -Arguments (@('compose', '-p', $ProjectName, 'exec', '-T', 'mongo', 'mongorestore', '--dryRun') + $restoreArgs)
    Invoke-CheckedDocker -Arguments (@('compose', '-p', $ProjectName, 'exec', '-T', 'mongo', 'mongorestore') + $restoreArgs)
    $readback = Read-DockerValue -Arguments @(
      'compose', '-p', $ProjectName, 'exec', '-T', 'mongo', 'mongosh', '--quiet', '--eval',
      "const d=db.getSiblingDB('furniture_dev'); print([d.users.countDocuments({}),d.products.countDocuments({}),d.orders.countDocuments({}),d.sessions.countDocuments({})].join(','))"
    )
    $counts = $readback.Split(',')
    if ($counts.Length -ne 4 -or [int]$counts[0] -lt 1 -or [int]$counts[1] -lt 1 -or
        [int]$counts[2] -lt 1 -or [int]$counts[3] -ne 0) {
      throw "Restore readback is incomplete ($readback). Stop and inspect before starting the API."
    }
    @{ project = $ProjectName; volumeCreatedAt = $volumeCreatedAt; archiveSha256 = $actualSha256 } |
      ConvertTo-Json | Set-Content -Path $statePath -Encoding ascii
    Invoke-CheckedDocker -Arguments @('compose', '-p', $ProjectName, 'exec', '-T', 'mongo', 'rm', '/tmp/furniture_dev.archive.gz')
    Write-Host "Restore readback: users=$($counts[0]), products=$($counts[1]), orders=$($counts[2]), sessions=0."
  } else {
    if (-not (Test-Path $statePath)) {
      throw 'Target database is not empty and has no verified local restore marker. Nothing was overwritten.'
    }
    $state = Get-Content $statePath -Raw | ConvertFrom-Json
    if ($state.project -ne $ProjectName -or $state.volumeCreatedAt -ne $volumeCreatedAt) {
      throw 'Existing database does not match the recorded Docker volume. Nothing was overwritten.'
    }
    Write-Host 'Existing restored database found; skipping restore and keeping current data.'
  }

  Invoke-CheckedDocker -Arguments @('compose', '-p', $ProjectName, 'up', '-d', '--build', '--wait')
  Write-Host 'Ready: http://localhost:8080'
  Write-Host "Stop without deleting data: docker compose -p $ProjectName down"
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
