// ناقل الأحداث: السكرتير وعامل الاستوديو يعلنون وش صار، واللوحة تستقبله لحظياً (SSE).
// الأحداث تنبيه بس. الحالة الأصلية دايم في قاعدة البيانات، فلو ضاع حدث الواجهة تقرأها من هناك.
const { EventEmitter } = require('events'), C = require('./config'), db = require('./db');
const em = new EventEmitter(); em.setMaxListeners(0); const ME = process.pid + '-' + Math.random().toString(36).slice(2, 7); let on = false, seq = Date.now();
function emit(t, data = {}) { const e = { t, ...data }; em.emit('e', e); const s = JSON.stringify({ f: ME, e }); db.q("SELECT pg_notify('skr', $1)", [Buffer.byteLength(s) < 7600 ? s : JSON.stringify({ f: ME, e: { t, big: true, id: data.id } })]).catch(() => {}); return e; }
// قناة بين العمليات عن طريق Postgres، وترجع لحالها لو انقطعت
async function listen() {
  if (on) return; on = true; const { Client } = require('pg');
  (async function loop() {
    for (;;) {
      const c = new Client({ connectionString: C.DATABASE_URL, ssl: db.needsSsl && db.needsSsl(C.DATABASE_URL) ? { rejectUnauthorized: false } : false, keepAlive: true });
      try { await c.connect(); c.on('notification', m => { try { const d = JSON.parse(m.payload); if (d.f !== ME) em.emit('e', d.e); } catch (_) {} }); await c.query('LISTEN skr'); await new Promise(r => { c.on('error', r); c.on('end', r); }); } catch (e) { console.error('bus', e.message); }
      await c.end().catch(() => {}); await new Promise(r => setTimeout(r, 2000));
    }
  })();
}
const clients = new Set();
function sse(req, res) {
  res.set({ 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no', connection: 'keep-alive' }); res.flushHeaders(); const id = /^[\w-]{4,40}$/.test(String((req.query || {}).c || '')) ? req.query.c : null, c = { res, id, at: Date.now() }; clients.add(c);
  const w = s => { try { res.write(s); } catch (_) {} }, f = e => w(`id: ${++seq}\ndata: ${JSON.stringify(e)}\n\n`); w('retry: 1500\n'); f({ t: 'hello' }); em.on('e', f); const hb = setInterval(() => w(': hb\n\n'), 15000); res.on('close', () => { clearInterval(hb); em.off('e', f); clients.delete(c); if (id) setTimeout(() => { if (![...clients].some(x => x.id === id)) eyes.delete(id); }, 4000).unref(); }); // انقفل التطبيق فجأة وما رجع الخط: ما عاد هو قدام الشاشة
}
// هل المالك فاتح التطبيق قدامه الحين؟ الاتصال لحاله ما يكفي: الآيفون يجمّد الصفحة والخط يبقى مفتوح عند السيرفر دقايق.
let left = 0; const eyes = new Map(); function see(id, on) { if (!/^[\w-]{4,40}$/.test(String(id || ''))) return; if (on) eyes.set(id, Date.now()); else if (eyes.delete(id)) left = Date.now(); if (eyes.size > 60) for (const [k, t] of eyes) if (Date.now() - t > 3e5) eyes.delete(k); }
const present = () => [...eyes.values()].some(t => Date.now() - t < 70e3);
// شافها فعلاً؟ النبضة القديمة ما تكفي عشان نسكت عن نتيجة. true: كمّل قدام الشاشة، أو طلع بنفسه بعد ما ظهرت له. false: اختفى فجأة (انقفل التطبيق أو انقطع)
async function here() { const t0 = Date.now(); if (!present()) return false; while (Date.now() - t0 < 32e3) { await new Promise(r => setTimeout(r, 500)); if ([...eyes.values()].some(t => t > t0)) return true; if (!present()) return left > t0 && left - t0 > 2500; } return false; }
module.exports = { emit, listen, sse, see, present, here, on: f => em.on('e', f), off: f => em.off('e', f), watching: () => clients.size };
