# Sakrtir - install on a Windows 10/11 home PC (via Docker Desktop).
# Usage: open PowerShell (preferably "Run as administrator") and paste:
#   irm https://raw.githubusercontent.com/rioXroov54l-bot/agents-system/main/deploy/home/install-windows.ps1 | iex
# Steps: download -> ask for keys (once) -> start all services -> auto-start with the PC
#        -> auto-update from GitHub every 10 minutes (or right away with "update now").
# NOTE: keep this file ASCII-only. The Windows console shows Arabic reversed, and
#       Windows PowerShell 5.1 may misread non-ASCII bytes.
& {
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Repo = 'rioXroov54l-bot/agents-system'
$Dir = Join-Path $env:USERPROFILE 'sakrtir'
$App = Join-Path $Dir 'app'
$Deploy = Join-Path $App 'deploy'
$Files = @('-f', 'docker-compose.yml', '-f', 'docker-compose.home.yml')
$Me = "$env:USERDOMAIN\$env:USERNAME"

function Say([string]$m) { Write-Host ''; Write-Host ">> $m" -ForegroundColor Cyan }
function Ok([string]$m) { Write-Host "   OK  $m" -ForegroundColor Green }
function Warn([string]$m) { Write-Host "   !!  $m" -ForegroundColor Yellow }
function Bad([string]$m) { Write-Host "   XX  $m" -ForegroundColor Red }
function DockerOut { return (docker info 2>&1 | Out-String) }
function DockerUp { docker info *> $null; return ($LASTEXITCODE -eq 0) }
function LanIp {
  try {
    $c = Get-NetIPConfiguration -ErrorAction Stop | Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1
    $a = @($c.IPv4Address)[0].IPAddress
    if ($a) { return $a }
  } catch {}
  return 'localhost'
}

$DockerExe = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
if (-not (Test-Path -LiteralPath $DockerExe)) {
  # per-user install: find it from the docker CLI location (...\Docker\resources\bin\docker.exe)
  $cli = Get-Command docker -ErrorAction SilentlyContinue
  if ($cli -and $cli.Source) {
    $guess = Join-Path (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $cli.Source))) 'Docker Desktop.exe'
    if (Test-Path -LiteralPath $guess) { $DockerExe = $guess }
  }
}

# ---------- 1) checks ----------
Say 'Step 1/6: checking this PC'
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($admin) { Ok 'running as administrator' } else { Warn 'not running as administrator - continuing (a few optional steps will be skipped)' }
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  Bad 'Docker Desktop is not installed (or close this window and open PowerShell again after installing it).'
  Start-Process 'https://www.docker.com/products/docker-desktop/'
  return
}
if (-not (DockerUp)) {
  $o = DockerOut
  if ($o -match 'denied|permission') {
    Bad 'Windows has not given you access to Docker yet. Restart the PC once, open Docker Desktop, then run this command again.'
    return
  }
  Write-Host '   Starting Docker Desktop and waiting (can take 2 minutes)...'
  if (Test-Path -LiteralPath $DockerExe) { Start-Process -FilePath $DockerExe }
  for ($i = 0; $i -lt 60 -and -not (DockerUp); $i++) { Start-Sleep -Seconds 5 }
  if (-not (DockerUp)) {
    $o = DockerOut
    if ($o -match 'denied|permission') { Bad 'No access to Docker yet. Restart the PC once, then run this command again.' }
    else { Bad 'Docker Desktop did not start. Open it, wait for "Engine running", then run this command again.' }
    return
  }
}
Ok 'Docker is running'

# ---------- 2) download ----------
Say 'Step 2/6: downloading the secretary'
$zip = Join-Path $env:TEMP 'sakrtir-main.zip'
$tmp = Join-Path $env:TEMP 'sakrtir-src'
try {
  Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/$Repo/archive/refs/heads/main.zip" -OutFile $zip -ErrorAction Stop
  if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force }
  Expand-Archive -LiteralPath $zip -DestinationPath $tmp -Force -ErrorAction Stop
  $src = (Get-ChildItem -LiteralPath $tmp -Directory | Select-Object -First 1).FullName
  New-Item -ItemType Directory -Force -Path $App | Out-Null
  robocopy $src $App /E /NFL /NDL /NJH /NJS /NP /R:2 /W:2 | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "robocopy $LASTEXITCODE" }
} catch { Bad ('download failed: ' + $_.Exception.Message); return }
try {
  $sha = [string](Invoke-RestMethod -UseBasicParsing -Uri "https://api.github.com/repos/$Repo/commits/main" -Headers @{ Accept = 'application/vnd.github.sha'; 'User-Agent' = 'sakrtir-installer' } -ErrorAction Stop)
  Set-Content -LiteralPath (Join-Path $Dir 'version.txt') -Value $sha.Trim() -Encoding ASCII
} catch {}
Ok "saved in $App"

# ---------- 3) settings (first time only) ----------
$envFile = Join-Path $Deploy '.env'
if (-not (Test-Path -LiteralPath $envFile)) {
  Say 'Step 3/6: your keys - paste each one and press Enter (pasted text is hidden, that is normal)'
  $ip = LanIp
  docker run --rm -it -e "LAN_IP=$ip" -v "${Deploy}:/deploy" python:3.12-alpine python /deploy/home/setup_env.py
  if (-not (Test-Path -LiteralPath $envFile)) { Bad 'settings were not completed - run the command again.'; return }
} else { Say 'Step 3/6: settings'; Ok 'already saved - not changed' }

# ---------- 4) start ----------
Say 'Step 4/6: starting all services (first time takes 10-20 minutes - do NOT close this window)'
Push-Location -LiteralPath $Deploy
docker compose @Files up -d --build
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { Bad 'something failed while starting - take a photo of this screen.'; return }
Ok 'services started'

# ---------- 5) auto-start + auto-update ----------
Say 'Step 5/6: auto-start and auto-update'
Copy-Item -LiteralPath (Join-Path $Deploy 'home\update-windows.ps1') -Destination (Join-Path $Dir 'update.ps1') -Force
$level = 'Limited'; if ($admin) { $level = 'Highest' }
try {
  $set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 40)
  $pr = New-ScheduledTaskPrincipal -UserId $Me -LogonType Interactive -RunLevel $level
  # open Docker Desktop at sign-in (the services come back by themselves: restart unless-stopped)
  if (Test-Path -LiteralPath $DockerExe) {
    Register-ScheduledTask -TaskName 'Sakrtir Docker' -Action (New-ScheduledTaskAction -Execute $DockerExe) -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $Me) -Principal $pr -Settings $set -Force -ErrorAction Stop | Out-Null
  }
  # updater every minute (GitHub check every 10 minutes), no window
  $act = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument ('--headless powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + (Join-Path $Dir 'update.ps1') + '"')
  $trg = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
  Register-ScheduledTask -TaskName 'Sakrtir Update' -Action $act -Trigger $trg -Principal $pr -Settings $set -Force -ErrorAction Stop | Out-Null
  Ok 'starts with the PC and updates itself'
} catch { Warn ('could not register the automatic tasks: ' + $_.Exception.Message) }
# do not sleep while on power
powercfg /change standby-timeout-ac 0 2>$null | Out-Null
powercfg /change hibernate-timeout-ac 0 2>$null | Out-Null
Ok 'PC will not sleep while plugged in'
# let phones/Macs at home open the dashboard
if ($admin) {
  try {
    if (-not (Get-NetFirewallRule -DisplayName 'Sakrtir' -ErrorAction SilentlyContinue)) {
      New-NetFirewallRule -DisplayName 'Sakrtir' -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Any -ErrorAction Stop | Out-Null
    }
    Ok 'dashboard reachable from other devices at home'
  } catch { Warn 'could not open port 3000 in the firewall' }
} else { Warn 'skipped opening the dashboard to other devices (needs administrator) - it still works on this PC' }

# ---------- 6) wait ----------
Say 'Step 6/6: waiting for the secretary to be ready'
$up = $false
for ($i = 0; $i -lt 72 -and -not $up; $i++) {
  try { Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:3000/manifest.json' -TimeoutSec 5 -ErrorAction Stop | Out-Null; $up = $true } catch { Start-Sleep -Seconds 5 }
}
$lan = LanIp
Write-Host ''
if ($up) { Write-Host 'DONE! The secretary is running on this PC.' -ForegroundColor Green } else { Write-Host 'Still starting - open the dashboard in 2 minutes.' -ForegroundColor Yellow }
Write-Host 'Dashboard on this PC:            http://localhost:3000'
if ($lan -ne 'localhost') { Write-Host "From your phone (same Wi-Fi):    http://${lan}:3000" }
Write-Host 'User name: admin  -  password: the one you chose.'
Start-Process 'http://localhost:3000'
}
