#!/usr/bin/env python3
"""سكرتيري — إنشاء ملف الإعدادات (.env) لتشغيل السكرتير على جهاز في البيت.

يشتغل داخل حاوية بايثون (عشان يكون نفسه على ويندوز وماك):
  docker run --rm -it -e LAN_IP=192.168.1.5 -v "<مجلد deploy>:/deploy" python:3.12-alpine python /deploy/home/setup_env.py

يسأل عن: مفتاح Claude (ويتحقق منه)، توكن بوت تيليجرام (ويتحقق منه)، كلمة سر اللوحة، رقم المالك.
الأسرار تنكتب في ملف .env على الجهاز بس، وما تطلع لأي مكان.
"""
import getpass
import json
import os
import re
import secrets
import sys
import urllib.error
import urllib.request

DEPLOY = os.environ.get('DEPLOY_DIR', '/deploy')
ENV_PATH = os.path.join(DEPLOY, '.env')
ANTHROPIC = os.environ.get('ANTHROPIC_BASE_URL', 'https://api.anthropic.com')
TELEGRAM = os.environ.get('TELEGRAM_API_BASE', 'https://api.telegram.org')


def say(m): print(f'\n▶ {m}', flush=True)
def ok(m): print(f'✔ {m}', flush=True)
def bad(m): print(f'✘ {m}', flush=True)
def warn(m): print(f'⚠️  {m}', flush=True)


def ask_secret(prompt):
    while True:
        v = re.sub(r'\s+', '', getpass.getpass(prompt + ': '))
        if v:
            return v


def http_status(url, headers=None):
    """يرجع (رمز الحالة، النص) — 0 لو ما قدر يوصل."""
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers or {}), timeout=20) as r:
            return r.status, r.read().decode('utf-8', 'replace')
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode('utf-8', 'replace')
    except Exception as e:  # انقطاع نت / DNS
        return 0, str(e)


def ask_claude_key():
    while True:
        k = ask_secret('الصق مفتاح Claude (يبدأ بـ sk-ant-) ثم Enter')
        code, _ = http_status(f'{ANTHROPIC}/v1/models', {'x-api-key': k, 'anthropic-version': '2023-06-01'})
        if code == 200:
            ok('مفتاح Claude شغال')
            return k
        if code in (401, 403):
            bad('المفتاح غلط — انسخه مرة ثانية من console.anthropic.com')
            continue
        warn(f'ما قدرت أتأكد من المفتاح الحين (HTTP {code}) — بكمل فيه')
        return k


def ask_telegram_token():
    while True:
        t = ask_secret('الصق توكن بوت تيليجرام (من BotFather) ثم Enter')
        code, body = http_status(f'{TELEGRAM}/bot{t}/getMe')
        if code == 200:
            try:
                name = json.loads(body)['result'].get('username', '')
            except Exception:
                name = ''
            ok(f'البوت: @{name}')
            return t
        if code == 0:
            warn('ما قدرت أوصل تيليجرام الحين — بكمل فيه')
            return t
        bad('التوكن غلط — من BotFather: /mybots ← اختر البوت ← API Token')


def ask_password():
    while True:
        p1 = ask_secret('اختر كلمة سر للوحة التحكم (8 حروف أو أكثر)')
        if len(p1) < 8:
            bad('قصيرة — 8 حروف أو أكثر')
            continue
        if "'" in p1:
            bad("لا تستخدم علامة '")
            continue
        if ask_secret('اكتبها مرة ثانية للتأكيد') == p1:
            return p1
        bad('الكلمتين مو نفس بعض — حاول مرة ثانية')


def normalize_phone(raw):
    p = re.sub(r'\D', '', raw or '')
    if p.startswith('00'):
        p = p[2:]
    if re.fullmatch(r'05\d{8}', p):
        p = '966' + p[1:]
    elif re.fullmatch(r'5\d{8}', p):
        p = '966' + p
    return p if len(p) >= 10 else ''


def ask_phone():
    while True:
        p = normalize_phone(input('رقم جوالك أنت (المالك) مثل 05xxxxxxxx: '))
        if p:
            ok(f'رقم المالك: {p}')
            return p
        bad('الرقم غير صحيح')


def build_env(answers, lan_ip):
    gen = lambda n=32: secrets.token_hex(n)
    host = lan_ip or 'localhost'
    return {
        'ANTHROPIC_API_KEY': answers['ANTHROPIC_API_KEY'],
        'TELEGRAM_BOT_TOKEN': answers['TELEGRAM_BOT_TOKEN'],
        'DASHBOARD_PASSWORD': answers['DASHBOARD_PASSWORD'],
        'OWNER_PHONE': answers['OWNER_PHONE'],
        'N8N_ENCRYPTION_KEY': gen(16),
        'N8N_SECRET': gen(24),
        'POSTGRES_PASSWORD': gen(16),
        'REDIS_PASSWORD': gen(16),
        'EVOLUTION_API_KEY': gen(24),
        'EVOLUTION_INSTANCE': 'secretary',
        # ما فيه دومين في البيت — القيم هذي بس عشان الملف الأساسي ما يشتكي
        'APP_DOMAIN': 'localhost', 'N8N_DOMAIN': 'localhost', 'KUMA_DOMAIN': 'localhost',
        # الرابط اللي يوصل للسكرتير من أجهزة البيت (الجوال والماك على نفس الواي فاي)
        'PUBLIC_URL': f'http://{host}:3000',
        'TELEGRAM_MODE': 'polling',
    }


def write_env(env, path=ENV_PATH):
    for k, v in env.items():
        if "'" in str(v) or '\n' in str(v):
            raise SystemExit(f'القيمة {k} فيها رمز غير مسموح')
    data = ''.join(f"{k}='{v}'\n" for k, v in env.items())
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8', newline='\n') as f:
        f.write(data)
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    os.replace(tmp, path)


def main():
    if os.path.exists(ENV_PATH) and '--force' not in sys.argv:
        ok('الإعدادات موجودة من قبل (.env) — ما غيرت شي')
        return 0
    say('بيانات التشغيل (تنكتب في جهازك بس، ما تطلع لأي مكان)')
    answers = {
        'ANTHROPIC_API_KEY': ask_claude_key(),
        'TELEGRAM_BOT_TOKEN': ask_telegram_token(),
        'DASHBOARD_PASSWORD': ask_password(),
        'OWNER_PHONE': ask_phone(),
    }
    env = build_env(answers, os.environ.get('LAN_IP', '').strip())
    write_env(env)
    ok('الإعدادات جاهزة')
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (KeyboardInterrupt, EOFError):
        print()
        bad('انلغى — ما انكتب شي')
        sys.exit(1)
