// دخول اللوحة: صفحة دخول وجلسة محفوظة (عشان تطبيق الجوال ما يطلب كلمة السر كل فتحة)، وضغط الملفات للجوال.
// الجلسة كوكي موقّع بكلمة سر اللوحة نفسها: لو تغيرت كلمة السر تنتهي كل الجلسات. ما نخزن كلمة السر في أي مكان.
const crypto = require('crypto'), fs = require('fs'), path = require('path'), zlib = require('zlib'), C = require('./config');
const DAYS = 180, NAME = 'skr', PUB = path.join(__dirname, '..', 'public');
const key = () => crypto.createHash('sha256').update('skr-session|' + C.DASHBOARD_PASSWORD).digest(), sign = v => crypto.createHmac('sha256', key()).update(v).digest('base64url');
const same = (a, b) => { const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };
const cookie = req => { const m = String(req.headers.cookie || '').match(/(?:^|;\s*)skr=([\w.-]+)/); return m ? m[1] : ''; };
const valid = req => { const [exp, sig] = cookie(req).split('.'); return !!(exp && sig && Number(exp) > Date.now() && same(sig, sign(exp))); };
const secure = req => req.secure || req.socket.encrypted || req.get('x-forwarded-proto') === 'https';
const set = (req, res, v, age) => res.append('Set-Cookie', `${NAME}=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure(req) ? '; Secure' : ''}`);

// معاينة المواقع معزولة بأصل مجهول، فالمتصفح ما يرسل معها كوكي الدخول، وتنسيقها وصورها ما تحمل. الحل: مسار موقّع لموقع واحد بس، ينولد بعد الدخول وينتهي بعد 12 ساعة
const pvSig = (id, exp) => sign(`preview|${id}|${exp}`).slice(0, 32), previewToken = id => { const exp = (Math.floor(Date.now() / 36e5) + 12).toString(36); return `${exp}.${pvSig(id, exp)}`; };
const previewOk = (id, t) => { const [exp, sig] = String(t || '').split('.'); return !!(exp && sig && parseInt(exp, 36) * 36e5 > Date.now() && same(sig, pvSig(id, exp))); };

// محاولات غلط: 8 كل 10 دقايق من نفس العنوان، و40 من الكل
const tries = new Map(); const bad = k => { const now = Date.now(), l = (tries.get(k) || []).filter(t => now - t < 6e5); tries.set(k, l); return l; };
const blocked = ip => bad(ip).length >= 8 || bad('*').length >= 40, miss = ip => { bad(ip).push(Date.now()); bad('*').push(Date.now()); if (tries.size > 2000) tries.clear(); };

const PAGE = () => `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>سكرتيري</title><meta name="theme-color" content="#08080b"><link rel="manifest" href="/manifest.json"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="سكرتيري"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<style>@font-face{font-family:P;font-weight:400;src:url(/fonts/ibm-plex-sans-arabic-arabic-400-normal.woff2)}@font-face{font-family:P;font-weight:600;src:url(/fonts/ibm-plex-sans-arabic-arabic-600-normal.woff2)}*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;background:radial-gradient(80% 50% at 50% 22%,#211c2e,transparent),#08080b;color:#f4f2ee;font:400 16px/1.7 P,system-ui,sans-serif;padding:env(safe-area-inset-top) 26px calc(env(safe-area-inset-bottom) + 24px)}form{width:min(340px,100%);display:grid;justify-items:center;gap:14px}img{width:112px;height:112px;border-radius:28px;box-shadow:0 30px 70px -20px #000}h1{margin:10px 0 0;font-size:30px;font-weight:600;line-height:1.3}p{margin:0 0 10px;color:#a9a7b1}input[type=password]{width:100%;height:56px;border-radius:18px;border:1px solid rgba(235,232,245,.17);background:rgba(255,255,255,.06);color:inherit;font:inherit;font-size:17px;text-align:center;outline:0}input:focus{border-color:#ecd9b4}button{width:100%;height:56px;border:0;border-radius:18px;background:#ecd9b4;color:#1b1408;font:600 17px P,system-ui;cursor:pointer}button:disabled{opacity:.6}#e{min-height:28px;color:#ff8f99;margin:0;text-align:center}.u{position:absolute;opacity:0;pointer-events:none;width:1px;height:1px}</style></head>
<body><form id="f"><img src="/icon-512.png" alt=""><h1>سكرتيري</h1><p>ادخل كلمة سر اللوحة</p><input class="u" name="username" autocomplete="username" value="sakrtiri" tabindex="-1" aria-hidden="true"><input id="p" name="password" type="password" autocomplete="current-password" aria-label="كلمة السر" required autofocus><button>دخول</button><p id="e" role="alert"></p></form>
<script>f.onsubmit=async e=>{e.preventDefault();const b=f.querySelector('button');b.disabled=true;document.getElementById('e').textContent='';try{const r=await fetch('/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:p.value})}),d=await r.json().catch(()=>({}));if(r.ok)return location.reload();document.getElementById('e').textContent=d.error||'ما قدرت أدخل';p.select()}catch(_){document.getElementById('e').textContent='ما وصلت لجهاز السكرتير'}b.disabled=false}</script></body></html>`;

function mount(app) {
  app.post('/login', (req, res) => {
    const o = req.get('origin'); if (o) { let h = ''; try { h = new URL(o).host; } catch (_) {} if (h !== (req.get('x-forwarded-host') || req.get('host'))) return res.status(403).json({ error: 'طلب من صفحة غير موثوقة' }); }
    const ip = req.ip || 'x'; if (!C.DASHBOARD_PASSWORD) return res.status(500).json({ error: 'حدد DASHBOARD_PASSWORD في الإعدادات' }); if (blocked(ip)) return res.status(429).json({ error: 'محاولات كثيرة. جرب بعد 10 دقايق' });
    if (!same(String((req.body || {}).password || ''), C.DASHBOARD_PASSWORD)) { miss(ip); return res.status(401).json({ error: 'كلمة السر غلط' }); } tries.delete(ip);
    const exp = String(Date.now() + DAYS * 864e5); set(req, res, exp + '.' + sign(exp), DAYS * 86400); res.json({ ok: true });
  });
  app.post('/logout', (req, res) => { set(req, res, '', 0); res.json({ ok: true }); });
}
// كوكي الجلسة، أو كلمة السر مباشرة (للأدوات)، أو صفحة الدخول
function auth(req, res, next) {
  if (!C.DASHBOARD_PASSWORD) return res.status(500).send('حدد DASHBOARD_PASSWORD في الإعدادات'); if (valid(req)) return next(); { const m = /^GET \/preview\/(\d+)\/~([\w.-]+)\//.exec(req.method + ' ' + req.path); if (m && previewOk(m[1], m[2])) return next(); }
  const h = req.get('authorization') || ''; if (/^Basic /i.test(h)) { const ip = req.ip || 'x'; if (blocked(ip)) return res.status(429).send('محاولات كثيرة'); const pass = Buffer.from(h.slice(6), 'base64').toString().split(':').slice(1).join(':'); if (same(pass, C.DASHBOARD_PASSWORD)) return next(); miss(ip); }
  if (req.method === 'GET' && !req.path.startsWith('/api/') && /text\/html/.test(req.get('accept') || '')) return res.status(401).set('Cache-Control', 'no-store').type('html').send(PAGE());
  if (!req.get('sec-fetch-mode')) res.set('WWW-Authenticate', 'Basic realm="dashboard"'); res.status(401).json({ error: 'سجل دخولك من جديد' });
}

// ---------- الملفات: مضغوطة، ومخزنة في الجوال حسب رقم النسخة ----------
const VER = (() => { let b = ''; try { b = fs.readFileSync(path.join(__dirname, '..', '.build'), 'utf8').trim(); } catch (_) {} const f = d => fs.readdirSync(path.join(PUB, d)).map(x => { const s = fs.statSync(path.join(PUB, d, x)); return x + s.size + (b ? '' : s.mtimeMs); }).join(); return crypto.createHash('sha1').update(require('../package.json').version + b + f('js') + f('css') + fs.statSync(path.join(PUB, 'index.html')).size).digest('hex').slice(0, 10); })();
const TYPE = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8' }, mem = new Map();
function asset(req, res, next) {
  if (!['GET', 'HEAD'].includes(req.method)) return next(); const p = req.path === '/' ? '/index.html' : req.path, ext = path.extname(p); if (!TYPE[ext] || !/^\/(?:(?:js|css|vendor)\/)?[\w.-]+$/.test(p)) return next(); const f = path.join(PUB, p); let st; try { st = fs.statSync(f); } catch (_) { return next(); }
  let e = mem.get(f); if (!e || e.m !== st.mtimeMs) { let b = fs.readFileSync(f); if (p === '/index.html') b = Buffer.from(b.toString().replace(/((?:src|href)="\/(?:js|css)\/[\w.-]+)"/g, `$1?v=${VER}"`).replace('</head>', `<script>window.SKR_V='${VER}'</script></head>`)); e = { m: st.mtimeMs, b, z: zlib.gzipSync(b, { level: 8 }) }; mem.set(f, e); }
  res.set({ 'Content-Type': TYPE[ext], Vary: 'Accept-Encoding', 'Cache-Control': req.query.v === VER ? 'private, max-age=31536000, immutable' : 'no-cache' }); const z = /\bgzip\b/.test(req.get('accept-encoding') || ''); if (z) res.set('Content-Encoding', 'gzip'); const out = z ? e.z : e.b; res.set('Content-Length', out.length); req.method === 'HEAD' ? res.end() : res.end(out);
}
module.exports = { mount, auth, asset, valid, VER, previewToken, previewOk };
