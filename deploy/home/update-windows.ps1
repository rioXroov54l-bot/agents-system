# Sakrtir home updater for Windows (ASCII only on purpose: Windows PowerShell 5.1 reads
# .ps1 files without a BOM as ANSI, so non-ASCII text here could break parsing).
# Installed by install-windows.ps1 as %USERPROFILE%\sakrtir\update.ps1 and run every minute
# by the "Sakrtir Update" scheduled task. Same behaviour as deploy/update.sh on the server:
# - full check against GitHub every 10 minutes, or right away when the owner asked
#   for "update now" (file /data/update-now in the agents container)
# - writes /data/update-status.json so the dashboard and the secretary can show it
# - starts any service that is not running
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Repo = 'rioXroov54l-bot/agents-system'
$Dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$App = Join-Path $Dir 'app'
$Deploy = Join-Path $App 'deploy'
$Log = Join-Path $Dir 'update.log'
$VerFile = Join-Path $Dir 'version.txt'
$Files = @('-f', 'docker-compose.yml', '-f', 'docker-compose.home.yml')

function Log([string]$m) { Add-Content -LiteralPath $Log -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' ' + $m) -Encoding ASCII }
function Short([string]$s) { if ($s.Length -ge 7) { return $s.Substring(0, 7) } return $s }
# stop and remove services that are still running but were switched off in the compose files
function StopExtras {
  $want = @(docker compose @Files config --services 2>$null)
  foreach ($svc in @(docker compose @Files ps --services --status running 2>$null)) {
    if ($svc -and ($want -notcontains $svc)) {
      Log "stopping switched-off service: $svc"
      docker compose @Files rm -s -f $svc 2>&1 | ForEach-Object { [string]$_ } | Add-Content -LiteralPath $Log -Encoding ASCII
    }
  }
}

docker info *> $null
if ($LASTEXITCODE -ne 0) {
  if ((Get-Date).Minute -eq 0) { Log 'docker is not running' }
  exit 0
}
Set-Location -LiteralPath $Deploy

$force = $false
docker compose @Files exec -T agents sh -c 'test -f /data/update-now && rm -f /data/update-now' *> $null
if ($LASTEXITCODE -eq 0) { $force = $true }
if (-not $force -and ((Get-Date).Minute % 10) -ne 0) { exit 0 }

function Status([string]$state, [string]$sha) {
  $f = 'false'; if ($force) { $f = 'true' }
  $at = (Get-Date).ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss'Z'")
  $j = '{"state":"' + $state + '","at":"' + $at + '","sha":"' + $sha + '","forced":' + $f + '}'
  $j | docker compose @Files exec -T agents sh -c 'cat > /data/update-status.json.tmp && mv /data/update-status.json.tmp /data/update-status.json' *> $null
}

$cur = ''
if (Test-Path -LiteralPath $VerFile) { $cur = ([string](Get-Content -LiteralPath $VerFile -Raw)).Trim() }
Status 'checking' (Short $cur)
try {
  $new = ([string](Invoke-RestMethod -UseBasicParsing -Uri "https://api.github.com/repos/$Repo/commits/main" -Headers @{ Accept = 'application/vnd.github.sha'; 'User-Agent' = 'sakrtir-updater' } -ErrorAction Stop)).Trim()
} catch {
  Log ('check failed: ' + $_.Exception.Message); Status 'failed' (Short $cur); exit 0
}

if ($new -eq $cur) {
  Status 'uptodate' (Short $cur)
  StopExtras
  $want = @(docker compose @Files config --services 2>$null).Count
  $have = @(docker compose @Files ps --services --status running 2>$null).Count
  if ($have -lt $want) {
    Log "starting missing services ($have/$want)"
    docker compose @Files up -d 2>&1 | ForEach-Object { [string]$_ } | Add-Content -LiteralPath $Log -Encoding ASCII
  }
  exit 0
}

Status 'updating' (Short $new)
Log ('updating ' + (Short $cur) + ' -> ' + (Short $new))
try {
  $zip = Join-Path $env:TEMP 'sakrtir-update.zip'
  $tmp = Join-Path $env:TEMP 'sakrtir-update'
  Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/$Repo/archive/$new.zip" -OutFile $zip -ErrorAction Stop
  if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force }
  Expand-Archive -LiteralPath $zip -DestinationPath $tmp -Force -ErrorAction Stop
  $src = (Get-ChildItem -LiteralPath $tmp -Directory | Select-Object -First 1).FullName
  robocopy $src $App /E /NFL /NDL /NJH /NJS /NP /R:2 /W:2 | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "robocopy $LASTEXITCODE" }
} catch {
  Log ('download failed: ' + $_.Exception.Message); Status 'failed' (Short $cur); exit 0
}

docker compose @Files up -d --build --remove-orphans 2>&1 | ForEach-Object { [string]$_ } | Add-Content -LiteralPath $Log -Encoding ASCII
if ($LASTEXITCODE -eq 0) {
  Set-Content -LiteralPath $VerFile -Value $new -Encoding ASCII
  Copy-Item -LiteralPath (Join-Path $Deploy 'home\update-windows.ps1') -Destination (Join-Path $Dir 'update.ps1') -Force
  StopExtras
  Status 'done' (Short $new)
  Log 'done'
} else {
  Status 'failed' (Short $cur)
  Log 'build failed'
}
