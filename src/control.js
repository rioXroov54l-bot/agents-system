// التحكم اللحظي: نعرف وش يشتغل الحين، ونقدر نوقف أي وكيل فوراً، أو نوقف كل شي بزر واحد.
const db = require('./db');
const runs = new Map();
class Stopped extends Error { constructor(m) { super(m || 'أوقفه المالك'); this.stopped = true; } }
async function begin(runId, agent, title) { if (await halted()) throw new Stopped('النظام موقوف بزر الطوارئ. شغّله من مركز القيادة أو اكتب «شغّل النظام».'); runs.set(runId, { id: runId, agent, title: String(title || '').slice(0, 160), at: Date.now(), steps: [], stop: false, note: null }); }
const end = id => runs.delete(id);
function check(id) { const r = runs.get(id); if (r && r.stop) throw new Stopped(); }
function step(id, tool, ok) { const r = runs.get(id); if (!r) return; r.steps.push({ tool, ok, at: Date.now() }); if (r.steps.length > 200) r.steps.shift(); }
function stop(id) { const r = runs.get(Number(id)); if (!r) throw new Error('هذا التشغيل خلص أو مو موجود'); r.stop = true; return r; }
function direct(id, text) { const r = runs.get(Number(id)); if (!r) throw new Error('هذا التشغيل خلص'); r.note = [r.note, String(text).slice(0, 1000)].filter(Boolean).join('\n'); }
function takeNote(id) { const r = runs.get(id); if (!r || !r.note) return null; const n = r.note; r.note = null; return n; }
const halted = async () => { const r = await db.one("SELECT value FROM settings WHERE key='halt'"); return !!(r && r.value && r.value.on); };
async function haltAll(by = 'المالك') { await db.setSetting('halt', { on: true, at: new Date().toISOString(), by }); for (const r of runs.values()) r.stop = true; const j = await require('./jobs').pauseAll(); await db.log('halt', `🛑 إيقاف كل العمليات: ${runs.size} وكيل و${j.length} عمل`); return { runs: runs.size, jobs: j.length }; }
async function resumeAll() { await db.setSetting('halt', { on: false, at: new Date().toISOString() }); const j = await db.many("UPDATE jobs SET status='queued', stage='رجع بعد إيقاف الطوارئ' WHERE status='paused' AND stage='إيقاف الطوارئ' RETURNING id"); await db.log('halt', `▶️ رجع النظام للعمل (${j.length} عمل يكمل)`); return { jobs: j.length }; }
module.exports = { begin, end, check, step, stop, direct, takeNote, halted, haltAll, resumeAll, list: () => [...runs.values()], Stopped };
