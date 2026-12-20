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


def say(m): print(f'\n>> {m}', flush=True)
def ok(m): print(f'   OK  {m}', flush=True)
def bad(m): print(f'   XX  {m}', flush=True)
def warn(m): print(f'   !!  {m}', flush=True)


def ask_secret(prompt):
    while True:
        # نخلي بس الحروف العادية: المنسوخ من واتساب ممكن يجي معه رموز مخفية (اتجاه النص) تخرب المفتاح
        v = re.sub(r'[^\x21-\x7E]', '', getpass.getpass(prompt + ': '))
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
        k = ask_secret('1) Paste your Claude API key (starts with sk-ant-) and press Enter')
        code, _ = http_status(f'{ANTHROPIC}/v1/models', {'x-api-key': k, 'anthropic-version': '2023-06-01'})
        if code == 200:
            ok('Claude key works')
            return k
        if code in (401, 403):
            bad('Wrong key - copy it again from platform.claude.com')
            continue
        warn(f'Could not check the key right now (HTTP {code}) - continuing with it')
        return k


def ask_telegram_token():
    while True:
        t = ask_secret('2) Paste your Telegram bot token (from BotFather) and press Enter')
        code, body = http_status(f'{TELEGRAM}/bot{t}/getMe')
        if code == 200:
            try:
                name = json.loads(body)['result'].get('username', '')
            except Exception:
                name = ''
            ok(f'Telegram bot: @{name}')
            return t
        if code == 0:
            warn('Could not reach Telegram right now (' + body[:80] + ') - continuing with it')
            return t
        bad('Wrong token - in BotFather: /mybots -> your bot -> API Token')


def ask_password():
    while True:
        p1 = ask_secret('3) Choose a dashboard password (8+ characters) and press Enter')
        if len(p1) < 8:
            bad('Too short - use 8 or more characters')
            continue
        if "'" in p1:
            bad("Do not use the ' character")
            continue
        if ask_secret('   Type the same password again and press Enter') == p1:
            return p1
        bad('The two passwords do not match - try again')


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
        p = normalize_phone(input('4) Your own mobile number, like 05xxxxxxxx, then Enter: '))
        if p:
            ok(f'Owner number: {p}')
            return p
        bad('That number is not valid')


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
            raise SystemExit(f'{k} contains a character that is not allowed')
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
        ok('Settings already exist (.env) - nothing changed')
        return 0
    say('Your keys are saved only on this PC')
    answers = {
        'ANTHROPIC_API_KEY': ask_claude_key(),
        'TELEGRAM_BOT_TOKEN': ask_telegram_token(),
        'DASHBOARD_PASSWORD': ask_password(),
        'OWNER_PHONE': ask_phone(),
    }
    env = build_env(answers, os.environ.get('LAN_IP', '').strip())
    write_env(env)
    ok('Settings saved')
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (KeyboardInterrupt, EOFError):
        print()
        bad('Cancelled - nothing was saved')
        sys.exit(1)
