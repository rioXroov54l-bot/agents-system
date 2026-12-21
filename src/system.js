// موارد جهاز السكرتير: معالج، ذاكرة، مساحة، ووش ماخذ المساحة. قراءات حقيقية كل 30 ثانية بالذاكرة فقط.
const os = require('os'), fs = require('fs'), fsp = require('fs/promises'), path = require('path'), C = require('./config'), db = require('./db');
const hist = []; let prev = null;
const cpuNow = () => os.cpus().reduce((s, c) => { const t = Object.values(c.times).reduce((a, b) => a + b, 0); return { idle: s.idle + c.times.idle, total: s.total + t }; }, { idle: 0, total: 0 });
const mem = () => { try { const m = Object.fromEntries(fs.readFileSync('/proc/meminfo', 'utf8').split('\n').map(l => l.match(/^(\w+):\s+(\d+)/)).filter(Boolean).map(x => [x[1], Number(x[2]) * 1024])); return { total: m.MemTotal, free: m.MemAvailable }; } catch (_) { return { total: os.totalmem(), free: os.freemem() }; } };
function sample() { const c = cpuNow(); if (prev && c.total > prev.total) { const m = mem(); hist.push({ at: Date.now(), cpu: Math.round((1 - (c.idle - prev.idle) / (c.total - prev.total)) * 100), mem: Math.round((1 - m.free / m.total) * 100) }); if (hist.length > 240) hist.shift(); } prev = c; }
let on = false; const start = () => { if (on) return; on = true; sample(); setInterval(sample, 30000).unref(); setTimeout(sample, 2000).unref(); };
async function dirSize(d) { let n = 0; for (const e of await fsp.readdir(d, { withFileTypes: true }).catch(() => [])) { const f = path.join(d, e.name); n += e.isDirectory() ? await dirSize(f) : (await fsp.stat(f).catch(() => ({ size: 0 }))).size; } return n; }
let sizes = { at: 0 };
async function status() {
  if (Date.now() - sizes.at > 6e4) { const root = path.resolve(C.DATA_DIR), sub = async p => dirSize(path.join(root, p)); let cache = 0; for (const p of await fsp.readdir(path.join(root, 'studio')).catch(() => [])) cache += await sub(`studio/${p}/cache`); const st = await sub('studio'); sizes = { at: Date.now(), studio: st - cache, cache, meetings: await sub('meetings'), backups: await sub('backups'), db: Number((await db.one('SELECT pg_database_size(current_database()) AS n')).n) }; }
  const m = mem(), disk = (() => { try { const s = fs.statfsSync(C.DATA_DIR); return { total: s.blocks * s.bsize, free: s.bavail * s.bsize }; } catch (_) { return null; } })(), beat = await db.one("SELECT value FROM settings WHERE key='studio_beat'");
  return { cores: os.cpus().length, load: os.loadavg()[0], uptime: Math.round(process.uptime()), mem: m, disk, sizes, hist, worker_age: beat ? Math.round((Date.now() - new Date(beat.value)) / 1000) : null, jobs: await db.many("SELECT status, count(*)::int n FROM jobs WHERE created_at > now() - interval '7 days' GROUP BY 1"), node: process.version };
}
// كاش الرندر ينبني من جديد عند الحاجة، فحذفه آمن. ما نلمس مشروع فيه عمل شغال
async function clearCache() { let n = 0; const busy = new Set((await db.many("SELECT project_id FROM jobs WHERE status IN ('running','queued','paused') AND project_id IS NOT NULL")).map(r => 'p' + r.project_id)), root = path.resolve(C.DATA_DIR, 'studio'); for (const p of await fsp.readdir(root).catch(() => [])) { if (!/^p\d+$/.test(p) || busy.has(p)) continue; const d = path.join(root, p, 'cache'); n += await dirSize(d); await fsp.rm(d, { recursive: true, force: true }); } sizes.at = 0; return n; }
module.exports = { start, status, clearCache };
