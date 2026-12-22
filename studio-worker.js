// عامل الاستوديو: ينفذ الرندر والتحليل في عملية منفصلة عشان السكرتير يرد عليك وهو يشتغل
require('./src/dnsfix').install();
const db = require('./src/db'), C = require('./src/config');
(async () => {
  for (let i = 0; ; i++) { try { await db.connect(); break; } catch (e) { if (i > 40) throw e; console.log('ننتظر قاعدة البيانات…', e.message); await new Promise(r => setTimeout(r, 3000)); } }
  const sync = async () => { db.dropCache(); const s = await db.getSettings(); if (s.owner_phone) C.OWNER_PHONE = String(s.owner_phone).replace(/\D/g, ''); if (s.tg_token) C.TELEGRAM_BOT_TOKEN = s.tg_token; };
  await sync(); const bus = require('./src/bus'); bus.listen(); setInterval(() => sync().catch(() => {}), 30000);
  require('./src/agents'); const jobs = require('./src/jobs'); bus.on(e => { if (e.t === 'job' && e.status === 'queued') jobs.wake(); }); jobs.start();
  const caps = await require('./src/ff').capabilities(); await db.setSetting('studio_worker', { started_at: new Date().toISOString(), caps });
  setInterval(() => db.q("INSERT INTO settings (key, value) VALUES ('studio_beat', to_jsonb(now())) ON CONFLICT (key) DO UPDATE SET value=to_jsonb(now())").catch(() => {}), 15000);
  console.log('🎬 عامل الاستوديو شغال', caps.ok ? 'FFmpeg ' + caps.version : caps.error);
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, async () => { jobs.stop(); await db.q("UPDATE jobs SET status='queued', attempts=greatest(attempts-1,0), stage='ينتظر رجوع العامل' WHERE status='running'").catch(() => {}); process.exit(0); });
})().catch(e => { console.error('❌ عامل الاستوديو:', e); process.exit(1); });
