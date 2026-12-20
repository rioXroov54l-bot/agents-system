#!/usr/bin/env bash
# سكرتيري — تثبيت كامل على سيرفر Ubuntu جديد (Contabo أو غيره)
#   1) تثبيت جديد من الصفر (يسأل عن مفتاح Claude وتوكن تيليجرام وكلمة سر اللوحة ورقم المالك)
#   2) أو نقل البيانات من سيرفر قديم شغال (كود نقل من لوحته)
# الاستخدام (كـ root):  bash <(curl -fsSL https://raw.githubusercontent.com/rioXroov54l-bot/agents-system/main/deploy/install.sh)
# بدون أسئلة الاختيار: MODE=1 (جديد) أو MODE=2 OLD_URL=https://app.x-x-x-x.sslip.io (نقل)
set -euo pipefail
REPO="https://github.com/rioXroov54l-bot/agents-system.git"
DIR="/opt/sakrtir"
OLD_URL="${OLD_URL:-}"
MODE="${MODE:-}"

say() { echo -e "\n\033[1;36m▶ $*\033[0m"; }
ok()  { echo -e "\033[1;32m✔ $*\033[0m"; }
warn(){ echo -e "\033[1;33m⚠️  $*\033[0m"; }
die() { echo -e "\033[1;31m✘ $*\033[0m"; exit 1; }
# سؤال سري (ما يظهر وقت الكتابة) — يرجع القيمة بدون مسافات زايدة
ask_secret() { local v=""; while [ -z "$v" ]; do read -rsp "$1: " v </dev/tty; echo >&2; v="$(printf %s "$v" | tr -d '[:space:]')"; done; printf %s "$v"; }
[ "$(id -u)" = 0 ] || die "شغّل السكربت كـ root"

say "1/8 تحديث النظام وتثبيت الأدوات"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y -qq
apt-get install -y -qq ca-certificates curl git ufw python3 cron >/dev/null
if ! command -v docker >/dev/null; then curl -fsSL https://get.docker.com | sh >/dev/null; fi
systemctl enable --now docker >/dev/null
ok "Docker $(docker --version | awk '{print $3}' | tr -d ,)"

say "2/8 الجدار الناري (SSH + الويب فقط)"
ufw allow OpenSSH >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; ufw --force enable >/dev/null
ok "مفتوح: 22, 80, 443"
# حماية الدخول من تخمين كلمة السر: أي عنوان يغلط مرات كثيرة ينحظر مؤقتاً
if apt-get install -y -qq fail2ban >/dev/null 2>&1 && systemctl enable --now fail2ban >/dev/null 2>&1; then ok "حماية SSH من التخمين (fail2ban)"; else warn "ما قدرت أشغّل fail2ban — نكمل بدونه"; fi

say "3/8 تنزيل الكود"
if [ -d "$DIR/.git" ]; then git -C "$DIR" pull -q; else git clone -q "$REPO" "$DIR"; fi
cd "$DIR/deploy"
ok "$DIR"

IP="$(curl -fsS https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
BASE="${BASE_DOMAIN:-${IP//./-}.sslip.io}"

if [ ! -f .env ] && [ -z "$MODE" ]; then
  echo
  echo "اختر طريقة التثبيت:"
  echo "  1) تثبيت جديد من الصفر"
  echo "  2) نقل بياناتي من سيرفر قديم شغال"
  while [ "$MODE" != 1 ] && [ "$MODE" != 2 ]; do read -rp "اكتب 1 أو 2: " MODE </dev/tty; done
fi

if [ ! -f .env ] && [ "$MODE" = 1 ]; then
  say "4/8 بيانات التشغيل (تنكتب هنا في السيرفر بس، ما تطلع لأي مكان)"

  while :; do
    NEW_AK="$(ask_secret "الصق مفتاح Claude (يبدأ بـ sk-ant-) ثم Enter")"
    CODE=$(curl -s -m 20 -o /dev/null -w '%{http_code}' https://api.anthropic.com/v1/models \
      -H "x-api-key: $NEW_AK" -H "anthropic-version: 2023-06-01" || true)
    if [ "$CODE" = 200 ]; then ok "مفتاح Claude شغال"; break; fi
    if [ "$CODE" = 401 ] || [ "$CODE" = 403 ]; then echo "✘ المفتاح غلط — انسخه مرة ثانية من console.anthropic.com"; continue; fi
    warn "ما قدرت أتأكد من المفتاح الحين (HTTP $CODE) — بكمل فيه"; break
  done

  while :; do
    NEW_TG="$(ask_secret "الصق توكن بوت تيليجرام (من BotFather) ثم Enter")"
    ME=$(curl -s -m 20 "https://api.telegram.org/bot${NEW_TG}/getMe" || true)
    if printf %s "$ME" | grep -q '"ok":true'; then
      ok "البوت: @$(printf %s "$ME" | python3 -c 'import json,sys; print(json.load(sys.stdin)["result"].get("username",""))')"; break
    fi
    if [ -z "$ME" ]; then warn "ما قدرت أوصل تيليجرام الحين — بكمل فيه"; break; fi
    echo "✘ التوكن غلط — من BotFather: /mybots ← اختر البوت ← API Token"
  done

  while :; do
    P1="$(ask_secret "اختر كلمة سر للوحة التحكم (8 حروف أو أكثر)")"
    if [ ${#P1} -lt 8 ]; then echo "✘ قصيرة — 8 حروف أو أكثر"; continue; fi
    case "$P1" in *"'"*) echo "✘ لا تستخدم علامة '"; continue;; esac
    P2="$(ask_secret "اكتبها مرة ثانية للتأكيد")"
    [ "$P1" = "$P2" ] && break
    echo "✘ الكلمتين مو نفس بعض — حاول مرة ثانية"
  done
  NEW_PW="$P1"; unset P1 P2

  while :; do
    read -rp "رقم جوالك أنت (المالك) مثل 05xxxxxxxx: " PH </dev/tty
    PH="$(printf %s "$PH" | tr -cd '0-9')"; PH="${PH#00}"
    case "$PH" in 05????????) PH="966${PH#0}";; 5????????) PH="966$PH";; esac
    [ ${#PH} -ge 10 ] && break
    echo "✘ الرقم غير صحيح"
  done
  NEW_PH="$PH"
  ok "رقم المالك: $NEW_PH"
fi

if [ ! -f .env ] && [ "$MODE" = 2 ]; then
  say "4/8 نقل بياناتك من السيرفر القديم"
  if [ -z "$OLD_URL" ]; then read -rp "رابط لوحة التحكم القديمة (مثل https://app.1-2-3-4.sslip.io): " OLD_URL </dev/tty; fi
  OLD_URL="${OLD_URL%/}"
  echo "افتح لوحة التحكم القديمة ← الإعدادات ← «إنشاء كود نقل»"
  read -rsp "كلمة سر لوحة التحكم: " OLDPASS </dev/tty; echo
  read -rp  "كود النقل: " CODE </dev/tty
  HTTP=$(curl -sS -X POST "$OLD_URL/api/admin/export" -u "admin:$OLDPASS" -H "x-migrate-code: $CODE" -o migrate.json -w '%{http_code}')
  [ "$HTTP" = "200" ] || { cat migrate.json 2>/dev/null || true; rm -f migrate.json; die "فشل سحب البيانات (HTTP $HTTP). تأكد من كلمة السر والكود."; }
  chmod 600 migrate.json
  ok "وصلت البيانات ($(du -h migrate.json | cut -f1))"

  if ! python3 -c "import json,sys; sys.exit(0 if json.load(open('migrate.json'))['env'].get('N8N_ENCRYPTION_KEY') else 1)"; then
    echo "مفتاح تشفير n8n ما انتقل تلقائياً. انسخه من السيرفر القديم (متغير N8N_ENCRYPTION_KEY)"
    read -rsp "N8N_ENCRYPTION_KEY (اتركه فاضي لو تبي تعيد ربط Google): " N8NKEY </dev/tty; echo
  else N8NKEY=""; fi
fi

if [ ! -f .env ]; then
  say "5/8 إنشاء الإعدادات"
  SRC="$([ -f migrate.json ] && echo migrate.json || true)" N8NKEY="${N8NKEY:-}" BASE="$BASE" \
  NEW_ANTHROPIC_API_KEY="${NEW_AK:-}" NEW_TELEGRAM_BOT_TOKEN="${NEW_TG:-}" NEW_DASHBOARD_PASSWORD="${NEW_PW:-}" NEW_OWNER_PHONE="${NEW_PH:-}" \
  python3 - <<'PY'
import json, os, secrets
src = os.environ.get('SRC')
env = dict(json.load(open(src)).get('env', {})) if src else {}
for k in ('ANTHROPIC_API_KEY', 'TELEGRAM_BOT_TOKEN', 'DASHBOARD_PASSWORD', 'OWNER_PHONE'):
    if os.environ.get('NEW_' + k): env[k] = os.environ['NEW_' + k]
missing = [k for k in ('ANTHROPIC_API_KEY', 'TELEGRAM_BOT_TOKEN', 'DASHBOARD_PASSWORD') if not env.get(k)]
if missing: raise SystemExit('ناقص: ' + ', '.join(missing))
base = os.environ['BASE']
gen = lambda n=32: secrets.token_hex(n)
env.setdefault('N8N_ENCRYPTION_KEY', os.environ.get('N8NKEY') or gen(16))
env.setdefault('N8N_SECRET', gen(24))
env.update({
  'POSTGRES_PASSWORD': gen(16), 'REDIS_PASSWORD': gen(16), 'EVOLUTION_API_KEY': gen(24), 'EVOLUTION_INSTANCE': 'secretary',
  'APP_DOMAIN': 'app.' + base, 'N8N_DOMAIN': 'n8n.' + base, 'KUMA_DOMAIN': 'kuma.' + base,
})
with open('.env', 'w') as f:
    for k, v in env.items():
        v = str(v).replace('\n', ' ')
        if "'" in v: raise SystemExit(f'القيمة {k} فيها علامة اقتباس مفردة، غيّرها وأعد المحاولة')
        f.write(f"{k}='{v}'\n")
os.chmod('.env', 0o600)
print('keys:', ', '.join(sorted(env)))
PY
  ok ".env جاهز"
  unset NEW_AK NEW_TG NEW_PW
else
  ok "الإعدادات موجودة مسبقاً (.env) — تحديث فقط"
fi
set -a; . ./.env; set +a

say "6/8 تشغيل قاعدة البيانات وتجهيز n8n"
docker compose build -q agents
docker compose up -d postgres redis
docker compose up -d n8n
for i in $(seq 1 60); do
  if docker compose logs n8n 2>/dev/null | grep -q "Editor is now accessible"; then break; fi; sleep 5
done
ok "n8n جاهز"

if [ -f migrate.json ]; then
  say "7/8 استيراد بياناتك"
  docker compose stop n8n >/dev/null
  SKIP=""
  python3 -c "import json,sys; sys.exit(0 if json.load(open('migrate.json'))['env'].get('N8N_ENCRYPTION_KEY') else 1)" || [ -n "${N8NKEY:-}" ] || SKIP=1
  docker compose run --rm -e SKIP_N8N="$SKIP" -v "$PWD/migrate.json:/migrate.json:ro" agents node deploy/import.js /migrate.json
  [ -z "$SKIP" ] || echo "⚠️ ما انتقلت بيانات n8n لأن مفتاح التشفير ناقص: استورد n8n/agents-bridge.json وأعد ربط Google."
  shred -u migrate.json 2>/dev/null || rm -f migrate.json
  ok "انتقلت البيانات وانحذف ملف النقل"
fi

say "8/8 تشغيل كل الخدمات"
docker compose up -d
# نسخة احتياطية يومية لقاعدة البيانات (آخر 14 يوم)
mkdir -p /opt/sakrtir-backups
cat > /etc/cron.daily/sakrtir-backup <<CRON
#!/bin/sh
cd $DIR/deploy && docker compose exec -T postgres pg_dumpall -U postgres | gzip > /opt/sakrtir-backups/db-\$(date +%F).sql.gz
find /opt/sakrtir-backups -name 'db-*.sql.gz' -mtime +14 -delete
CRON
chmod +x /etc/cron.daily/sakrtir-backup
# تحديث تلقائي من GitHub (update.sh يفحص كل دقيقة لـ«حدّث الآن»، والفحص الكامل كل 10 دقايق)
echo '* * * * * root sh /opt/sakrtir/deploy/update.sh' > /etc/cron.d/sakrtir-update
sleep 20
docker compose ps --format 'table {{.Service}}\t{{.Status}}'

echo -e "\n\033[1;32m🎉 خلصنا!\033[0m"
echo "لوحة التحكم:   https://$APP_DOMAIN"
echo "n8n:           https://$N8N_DOMAIN"
echo "Uptime Kuma:   https://$KUMA_DOMAIN"
echo "الشهادات تطلع تلقائياً خلال دقيقة أو دقيقتين أول مرة."
echo "الحين افتح لوحة التحكم (اسم المستخدم admin) ← الإعدادات:"
echo "  • واتساب: امسح رمز QR من جوال رقم السكرتير"
echo "  • تيليجرام: أرسل كود الربط اللي في اللوحة للبوت"
echo "  • التحكم بجوالك: أعد تثبيت جسر الماك بالأمر الجديد"
