# سكرتيري — تثبيت على جهاز ويندوز 10/11 في البيت (عن طريق Docker Desktop)
# الاستخدام: افتح PowerShell «كمسؤول» (Run as administrator) والصق:
#   irm https://raw.githubusercontent.com/rioXroov54l-bot/agents-system/main/deploy/home/install-windows.ps1 | iex
# يسوي: ينزّل السكرتير ← يسأل عن المفاتيح (مرة وحدة) ← يشغّل كل الخدمات ← يشغّلها تلقائياً مع الجهاز
#        ← تحديث تلقائي من GitHub كل 10 دقايق (أو فوراً مع «حدّث الآن»)
& {
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Repo = 'rioXroov54l-bot/agents-system'
$Dir = Join-Path $env:USERPROFILE 'sakrtir'
$App = Join-Path $Dir 'app'
$Deploy = Join-Path $App 'deploy'
$Files = @('-f', 'docker-compose.yml', '-f', 'docker-compose.home.yml')
$DockerExe = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
if (-not (Test-Path -LiteralPath $DockerExe)) {
  # تثبيت «لهذا المستخدم فقط»: البرنامج في مكان ثاني — نلقاه من مكان أمر docker (...\Docker\resources\bin\docker.exe)
  $cli = Get-Command docker -ErrorAction SilentlyContinue
  if ($cli -and $cli.Source) {
    $guess = Join-Path (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $cli.Source))) 'Docker Desktop.exe'
    if (Test-Path -LiteralPath $guess) { $DockerExe = $guess }
  }
}
$Me = "$env:USERDOMAIN\$env:USERNAME"

function Say([string]$m) { Write-Host ''; Write-Host "▶ $m" -ForegroundColor Cyan }
function Ok([string]$m) { Write-Host "✔ $m" -ForegroundColor Green }
function Bad([string]$m) { Write-Host "✘ $m" -ForegroundColor Red }
function DockerUp { docker info *> $null; return ($LASTEXITCODE -eq 0) }
function LanIp {
  try {
    $c = Get-NetIPConfiguration -ErrorAction Stop | Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1
    $a = @($c.IPv4Address)[0].IPAddress
    if ($a) { return $a }
  } catch {}
  return 'localhost'
}

# ---------- 1) المتطلبات ----------
Say '1/6 فحص الجهاز'
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Bad 'لازم تفتح PowerShell كمسؤول: كليك يمين على PowerShell ← Run as administrator، وبعدين الصق الأمر مرة ثانية.'; return }
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  Bad 'برنامج Docker Desktop مو مثبت (أو تحتاج تقفل PowerShell وتفتحه من جديد بعد تثبيته).'
  Write-Host 'نزّله من الصفحة اللي بتنفتح الحين، ثبّته، أعد تشغيل الجهاز، افتح Docker Desktop مرة، وبعدين أعد هذا الأمر.'
  Start-Process 'https://www.docker.com/products/docker-desktop/'
  return
}
if (-not (DockerUp)) {
  Write-Host 'أشغّل Docker Desktop وأنتظره (ممكن ياخذ دقيقتين)...'
  if (Test-Path -LiteralPath $DockerExe) { Start-Process -FilePath $DockerExe }
  for ($i = 0; $i -lt 60 -and -not (DockerUp); $i++) { Start-Sleep -Seconds 5 }
  if (-not (DockerUp)) { Bad 'Docker Desktop ما اشتغل. افتحه بنفسك وانتظر لين يكتب Engine running، وبعدين أعد الأمر.'; return }
}
Ok 'Docker شغال'

# ---------- 2) تنزيل السكرتير ----------
Say '2/6 تنزيل السكرتير'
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
} catch { Bad ('فشل التنزيل: ' + $_.Exception.Message); return }
try {
  $sha = [string](Invoke-RestMethod -UseBasicParsing -Uri "https://api.github.com/repos/$Repo/commits/main" -Headers @{ Accept = 'application/vnd.github.sha'; 'User-Agent' = 'sakrtir-installer' } -ErrorAction Stop)
  Set-Content -LiteralPath (Join-Path $Dir 'version.txt') -Value $sha.Trim() -Encoding ASCII
} catch {}
Ok "انحفظ في $App"

# ---------- 3) الإعدادات (مرة وحدة) ----------
$envFile = Join-Path $Deploy '.env'
if (-not (Test-Path -LiteralPath $envFile)) {
  Say '3/6 بيانات التشغيل — الصق كل وحدة واضغط Enter (الكتابة ما تظهر، وهذا طبيعي)'
  $ip = LanIp
  docker run --rm -it -e "LAN_IP=$ip" -v "${Deploy}:/deploy" python:3.12-alpine python /deploy/home/setup_env.py
  if (-not (Test-Path -LiteralPath $envFile)) { Bad 'ما اكتملت الإعدادات — أعد الأمر من جديد.'; return }
} else { Say '3/6 الإعدادات'; Ok 'موجودة من قبل — ما تغيرت' }

# ---------- 4) التشغيل ----------
Say '4/6 تشغيل الخدمات (أول مرة تاخذ 10 إلى 20 دقيقة — لا تقفل النافذة)'
Push-Location -LiteralPath $Deploy
docker compose @Files up -d --build
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { Bad 'صار خطأ وقت التشغيل — صوّر الشاشة وأرسلها.'; return }
Ok 'الخدمات اشتغلت'

# ---------- 5) يشتغل لحاله مع الجهاز + تحديث تلقائي ----------
Say '5/6 التشغيل التلقائي والتحديث'
Copy-Item -LiteralPath (Join-Path $Deploy 'home\update-windows.ps1') -Destination (Join-Path $Dir 'update.ps1') -Force
try {
  $set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 40)
  $pr = New-ScheduledTaskPrincipal -UserId $Me -LogonType Interactive -RunLevel Highest
  # Docker Desktop يفتح مع تسجيل الدخول (والخدمات ترجع لحالها لأنها restart: unless-stopped)
  if (Test-Path -LiteralPath $DockerExe) {
    Register-ScheduledTask -TaskName 'Sakrtir Docker' -Action (New-ScheduledTaskAction -Execute $DockerExe) -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $Me) -Principal $pr -Settings $set -Force -ErrorAction Stop | Out-Null
  }
  # التحديث كل دقيقة (فحص GitHub كل 10 دقايق) — بدون نافذة
  $act = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument ('--headless powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + (Join-Path $Dir 'update.ps1') + '"')
  $trg = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
  Register-ScheduledTask -TaskName 'Sakrtir Update' -Action $act -Trigger $trg -Principal $pr -Settings $set -Force -ErrorAction Stop | Out-Null
  Ok 'يشتغل لحاله مع الجهاز، ويتحدث تلقائياً'
} catch { Bad ('ما قدرت أسجل المهام التلقائية: ' + $_.Exception.Message) }
# الجهاز ما ينام وهو على الشاحن
powercfg /change standby-timeout-ac 0 | Out-Null
powercfg /change hibernate-timeout-ac 0 | Out-Null
Ok 'الجهاز ما ينام وهو على الكهرباء'
# أجهزة البيت (الجوال والماك) توصل للوحة
try {
  if (-not (Get-NetFirewallRule -DisplayName 'Sakrtir' -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -DisplayName 'Sakrtir' -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Any -ErrorAction Stop | Out-Null
  }
  Ok 'اللوحة مفتوحة لأجهزة البيت'
} catch { Bad 'ما قدرت أفتح المنفذ 3000 في جدار الحماية' }

# ---------- 6) انتظار السكرتير ----------
Say '6/6 أنتظر السكرتير يجهز'
$up = $false
for ($i = 0; $i -lt 72 -and -not $up; $i++) {
  try { Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:3000/manifest.json' -TimeoutSec 5 -ErrorAction Stop | Out-Null; $up = $true } catch { Start-Sleep -Seconds 5 }
}
$lan = LanIp
Write-Host ''
if ($up) { Write-Host '🎉 خلصنا! السكرتير شغال على جهازك.' -ForegroundColor Green } else { Write-Host '⏳ السكرتير لسا يجهز — افتح اللوحة بعد دقيقتين.' -ForegroundColor Yellow }
Write-Host 'لوحة التحكم من هذا الجهاز:  http://localhost:3000'
if ($lan -ne 'localhost') { Write-Host "ومن جوالك (على نفس الواي فاي): http://${lan}:3000" }
Write-Host 'اسم المستخدم: admin — وكلمة السر اللي اخترتها.'
Write-Host 'الخطوات الجاية في اللوحة ← الإعدادات: اربط واتساب (QR) وتيليجرام (كود الربط).'
Start-Process 'http://localhost:3000'
}
