// رفع على أجزاء: يستأنف من آخر جزء وصل، ويعيد لحاله، والملف الأصلي يوصل كامل بجودته.
const path = require('path'), fsp = require('fs/promises'), fs = require('fs'), crypto = require('crypto'), db = require('./db'), L = require('./library'), D = require('./diag');
const TMP = path.join(L.ROOT, 'up'), MAX = Number(process.env.MAX_UPLOAD_GB || 20) * 1e9, chunkFor = s => s > 2e9 ? 16e6 : s > 2e8 ? 8e6 : 4e6;
const row = async id => { const u = await db.one('SELECT * FROM uploads WHERE id=$1', [String(id)]); if (!u) throw new Error('الرفع غير موجود. ابدأه من جديد'); return u; }, total = u => Math.max(1, Math.ceil(Number(u.size) / u.chunk));
async function start(b) {
  const size = Number(b.size), name = L.safeName(b.name), fp = String(b.fp || '').slice(0, 120) || null; if (!(size > 0)) throw new Error('الملف فاضي'); if (size > MAX) throw new Error(`الملف أكبر من الحد (${Math.round(MAX / 1e9)} GB)`);
  fs.mkdirSync(path.dirname(L.ROOT), { recursive: true }); const st = fs.statfsSync(path.dirname(L.ROOT)), free = st.bavail * st.bsize; if (free < size * 2.2 + 1e9) throw new Error(`مساحة الكمبيوتر ما تكفي: الملف ${L.size(size)} والفاضي ${L.size(free)}`); if (b.set) await L.newSet({ id: b.set, source: b.source || 'upload', conv: b.conv, room: Number(b.room) || null });
  // نفس الملف انرفع قبل (نفس البصمة): ما نرفعه مرة ثانية
  if (fp) { const was = await db.one("SELECT u.*, m.id AS mid FROM uploads u JOIN media m ON m.id=u.media_id AND m.trashed_at IS NULL WHERE u.fp=$1 AND u.size=$2 AND u.status='done' ORDER BY u.updated_at DESC LIMIT 1", [fp, size]); if (was) { await L.again({ id: was.mid }, b.source || 'upload'); if (b.set) await L.putInSet(b.set, was.mid, Number(b.ord), b.note); return { id: was.id, done: true, media: L.card(await L.get(was.mid)), duplicate: true }; } }
  const open = fp && await db.one("SELECT * FROM uploads WHERE fp=$1 AND size=$2 AND status='open' ORDER BY updated_at DESC LIMIT 1", [fp, size]); if (open && fs.existsSync(open.path)) { const u = await db.one('UPDATE uploads SET set_id=coalesce($2,set_id), ord=$3, note=coalesce($4,note), source=coalesce($5,source), updated_at=now() WHERE id=$1 RETURNING *', [open.id, b.set || null, Number(b.ord) || 0, b.note || null, b.source || null]); return { id: u.id, chunk: u.chunk, have: [...new Set(u.have)], total: total(u), resumed: u.have.length > 0 }; }
  const id = 'u' + crypto.randomBytes(12).toString('hex'), chunk = chunkFor(size), p = path.join(TMP, id); await fsp.mkdir(TMP, { recursive: true }); const fh = await fsp.open(p, 'w'); await fh.truncate(size); await fh.close();
  const u = await db.one('INSERT INTO uploads (id, name, mime, size, chunk, fp, path, set_id, ord, note, source) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *', [id, name, String(b.mime || '').slice(0, 100) || null, size, chunk, fp, p, b.set || null, Number(b.ord) || 0, b.note || null, b.source || 'upload']); return { id, chunk: u.chunk, have: [], total: total(u) };
}
async function put(id, n, buf) {
  const u = await row(id), i = Number(n); if (u.status !== 'open') return { ok: true, status: u.status }; if (!Number.isInteger(i) || i < 0 || i >= total(u)) throw new Error('جزء غير صحيح'); const want = Math.min(u.chunk, Number(u.size) - i * u.chunk); if (!buf || buf.length !== want) throw new Error('الجزء وصل ناقص');
  const fh = await fsp.open(u.path, 'r+'); try { await fh.write(buf, 0, buf.length, i * u.chunk); } finally { await fh.close(); } const r = await db.one("UPDATE uploads SET have = CASE WHEN have @> to_jsonb($2::int) THEN have ELSE have || to_jsonb($2::int) END, updated_at=now() WHERE id=$1 RETURNING jsonb_array_length(have) AS n", [id, i]); return { ok: true, n: r.n, total: total(u) };
}
async function done(id, b = {}) {
  let u = await row(id); if (u.status === 'done') return { media: L.card(await L.get(u.media_id)) }; const missing = [...Array(total(u)).keys()].filter(i => !u.have.includes(i)); if (missing.length) return { missing };
  const lock = await db.one("UPDATE uploads SET status='closing', updated_at=now() WHERE id=$1 AND (status='open' OR status='closing' AND updated_at < now() - interval '2 minutes') RETURNING *", [id]); if (!lock) { for (let i = 0; i < 120; i++) { await new Promise(r => setTimeout(r, 500)); u = await row(id); if (u.status === 'done') return { media: L.card(await L.get(u.media_id)) }; } throw new Error('الملف لسا يتجهز'); }
  try { const m = await L.add({ file: u.path, move: true, name: u.name, mime: u.mime || '', source: u.source || 'upload', set: u.set_id, ord: Number(u.ord), note: b.note || u.note, meta: b.note || u.note ? { note: b.note || u.note } : {} }); await fsp.unlink(u.path).catch(() => {}); await db.q("UPDATE uploads SET status='done', media_id=$2, updated_at=now() WHERE id=$1", [id, m.id]); return { media: L.card(m), duplicate: !!m.duplicate }; }
  catch (e) { await db.q("UPDATE uploads SET status='open' WHERE id=$1", [id]); throw e; }
}
async function cancel(id) { const u = await row(id); await fsp.unlink(u.path).catch(() => {}); await db.q("DELETE FROM uploads WHERE id=$1 AND status<>'done'", [id]); }
// رفع متروك أكثر من أسبوع: نحذف أجزاءه المؤقتة
async function tidy() { for (const u of await db.many("SELECT id, path FROM uploads WHERE status<>'done' AND updated_at < now() - interval '7 days'")) { await fsp.unlink(u.path).catch(() => {}); await db.q('DELETE FROM uploads WHERE id=$1', [u.id]); } }
function mount(app, act) {
  const raw = require('express').raw({ type: () => true, limit: '20mb' });
  app.post('/api/up', act(async q => start(q.body))); app.get('/api/up/:id', act(async q => { const u = await row(q.params.id); return { id: u.id, status: u.status, have: [...new Set(u.have)], chunk: u.chunk, total: total(u), media: u.media_id }; }));
  app.put('/api/up/:id/:n', raw, act(async q => put(q.params.id, q.params.n, q.body))); app.post('/api/up/:id/done', act(async q => done(q.params.id, q.body))); app.delete('/api/up/:id', act(async q => cancel(q.params.id)));
}
module.exports = { mount, start, put, done, cancel, tidy }; void D;
