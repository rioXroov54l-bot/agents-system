// التحكم اللحظي: نعرف وش يشتغل الحين، ونوجهه وهو يشتغل، ونوقفه مؤقتاً أو نهائياً، أو نوقف كل شي بزر واحد.
const db = require('./db');
const runs = new Map(), sleep = ms => new Promise(r => setTimeout(r, ms));
class Stopped extends Error { constructor(m) { super(m || 'أوقفه المالك'); this.stopped = true; } }
async function begin(runId, agent, title) {
  if (await halted()) throw new Stopped('النظام موقوف بزر الطوارئ. شغّله من مركز القيادة أو اكتب «شغّل النظام».'); const als = require('./als'), c = als.get('chat');
  runs.set(runId, { id: runId, agent, title: String(title || '').slice(0, 160), at: Date.now(), steps: [], stop: false, paused: false, notes: [], work: als.get('work') || null, msg: c ? c.id : null, conv: c ? c.conv : null }); if (als.get('work')) db.q('UPDATE board_works SET run_id=$2 WHERE id=$1', [als.get('work'), runId]).catch(() => {});
}
const end = id => runs.delete(id);
function check(id) { const r = runs.get(id); if (r && r.stop) throw new Stopped(); }
// نحفظ كل خطوة أول بأول: لو انقطعت الكهرباء نعرف وش تنفذ وما نعيده
function step(id, tool, ok, info) { const r = runs.get(id); if (!r) return; const s = { tool, ok, at: Date.now() }; r.steps.push(s); if (r.steps.length > 200) r.steps.shift(); db.q('UPDATE runs SET steps = coalesce(steps,\'[]\') || $2::jsonb WHERE id=$1', [id, JSON.stringify([{ tool, ok, result: String(info || '').slice(0, 200) }])]).catch(() => {}); }
const byId = id => { const r = runs.get(Number(id)); if (!r) throw new Error('هذا التشغيل خلص أو مو موجود'); return r; };
function stop(id) { const r = byId(id); r.stop = true; r.paused = false; return r; }
function pause(id, on = true) { const r = byId(id); r.paused = !!on; return r; }
async function gate(id) { const r = runs.get(id); while (r && r.paused && !r.stop) await sleep(300); check(id); }
// رسالة أو توجيه وصل وهو يشتغل: ياخذه بالخطوة الجاية. onTake = صار جزء من الشغل فعلاً
function direct(id, text, onTake) { byId(id).notes.push({ text: String(text).slice(0, 4000), onTake }); }
function takeNote(id) { const r = runs.get(id); if (!r || !r.notes.length) return null; const l = r.notes.splice(0); for (const n of l) if (n.onTake) n.onTake(); return l.map(n => n.text).join('\n'); }
const halted = async () => { const r = await db.one("SELECT value FROM settings WHERE key='halt'"); return !!(r && r.value && r.value.on); };
async function haltAll(by = 'المالك') { await db.setSetting('halt', { on: true, at: new Date().toISOString(), by }); for (const r of runs.values()) r.stop = true; const j = await require('./jobs').pauseAll(); await db.log('halt', `🛑 إيقاف كل العمليات: ${runs.size} وكيل و${j.length} عمل`); return { runs: runs.size, jobs: j.length }; }
async function resumeAll() { await db.setSetting('halt', { on: false, at: new Date().toISOString() }); const j = await db.many("UPDATE jobs SET status='queued', stage='رجع بعد إيقاف الطوارئ' WHERE status='paused' AND stage='إيقاف الطوارئ' RETURNING id"); await db.log('halt', `▶️ رجع النظام للعمل (${j.length} عمل يكمل)`); return { jobs: j.length }; }
module.exports = { begin, end, check, step, stop, pause, gate, direct, takeNote, halted, haltAll, resumeAll, get: id => runs.get(Number(id)), list: () => [...runs.values()], Stopped };
