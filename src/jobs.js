// طابور الأعمال الثقيلة (رندر، تحليل مقاطع، تصدير): في قاعدة البيانات عشان يكمل بعد إعادة التشغيل.
// - يقدر المالك يوقف مؤقتاً، يستأنف، يلغي، أو يعيد المحاولة — من اللوحة أو المحادثة.
// - لو العامل طاح (نبضه وقف) العمل يرجع للطابور ويكمل من الأجزاء الجاهزة بدل ما يعيد من الصفر.
const crypto = require('crypto'), db = require('./db'), D = require('./diag');
const { Cancelled } = require('./ff');
const handlers = {};
const register = (kind, fn) => { handlers[kind] = fn; };
// كل تغيير بالعمل يوصل اللوحة لحظياً
const say = j => require('./bus').emit('job', { id: j.id, kind: j.kind, title: j.title, project: j.project_id, status: j.status, pct: j.progress || 0, stage: j.stage || null, error: j.error || null, room: (j.payload || {})._room || null, ...((j.payload || {})._conv ? { conv: j.payload._conv, msg: j.payload._msg || 0 } : {}) });
const QUIET = /^media\./, live = new Map(), held = new Map(); // الأعمال الجارية هنا: الإيقاف يوصلها فوراً. held = رمز الاستلام لكل عمل
let waiters = []; const wake = () => { const w = waiters; waiters = []; for (const f of w) f(); };
const HEARTBEAT = 3000, STALE_S = 45, MAX_ATTEMPTS = 3;

async function enqueue(kind, title, o = {}) {
  const als = require('./als'), room = als.get('room'), work = als.get('work'), c = als.get('chat'); if (!room && !work && !c) return enqueue0(kind, title, o); // عمل طلبه المجلس أو محادثة: نربطه عشان ترجع نتيجته لنفس المكان وتنحسب تكلفته
  const j = await enqueue0(kind, title, { ...o, payload: { ...(o.payload || {}), ...(room ? { _room: Number(room) } : {}), ...(c && c.conv ? { _conv: c.conv, _msg: c.id || null } : {}) } }); if (room || work) await require('./board/work').link('job', j.id, title).catch(() => {}); return j;
}
async function enqueue0(kind, title, { projectId = null, payload = {}, channel = null, dedupe = null, priority = 0 } = {}) {
  if (dedupe) { const ex = await db.one("SELECT * FROM jobs WHERE dedupe=$1 AND status IN ('queued','running','paused')", [dedupe]); if (ex) return ex; }
  const j = await db.one('INSERT INTO jobs (kind, title, project_id, payload, channel, dedupe, priority) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *', [kind, String(title).slice(0, 200), projectId, JSON.stringify(payload), channel, dedupe, priority]); wake(); say(j); return j;
}

async function recoverStale() {
  const rows = await db.many(`UPDATE jobs SET status = CASE WHEN attempts >= $1 THEN 'failed' ELSE 'queued' END, error = CASE WHEN attempts >= $1 THEN 'توقف أكثر من مرة قبل ما يكتمل' ELSE error END,
    finished_at = CASE WHEN attempts >= $1 THEN now() ELSE NULL END, recovered = recovered + 1, stage = 'رجع للطابور بعد انقطاع'
    WHERE status='running' AND heartbeat_at < now() - ($2 || ' seconds')::interval RETURNING id, title, status`, [MAX_ATTEMPTS, STALE_S]);
  for (const r of rows) await db.log('job', `♻️ استعادة «${r.title}» بعد انقطاع (${r.status === 'queued' ? 'يكمل' : 'فشل'})`);
  return rows;
}

// مسارين: الثقيل (رندر) والخفيف (معالجة الملفات والتصميم)، فرفع المقاطع ما ينتظر رندر طويل
const LIGHT = /^(media\.|design\.|image\.|meeting\.|grab\.|selftest)/;
async function claim(lane) {
  const kinds = Object.keys(handlers).filter(k => lane !== 'light' || LIGHT.test(k)); if (!kinds.length) return null;
  return db.one(`UPDATE jobs SET status='running', claim=$2, attempts=attempts+1, started_at=coalesce(started_at, now()), heartbeat_at=now(), error=NULL, stage='يبدأ'
    WHERE id = (SELECT id FROM jobs WHERE status='queued' AND kind = ANY($1) ORDER BY priority DESC, id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`, [kinds, crypto.randomBytes(8).toString('hex')]);
}

// ينفذ عمل واحد إن وجد. يرجع true إذا اشتغل على شي
async function runOne(lane) {
  const job = await claim(lane); if (!job) return false; say(job);
  const ac = new AbortController(), mine = job.claim; live.set(Number(job.id), ac); held.set(Number(job.id), mine); let last = { progress: 0, stage: '' }, pushed = '';
  const beat = setInterval(async () => {
    try {
      const r = await db.one('UPDATE jobs SET heartbeat_at=now(), progress=$2, stage=$3 WHERE id=$1 AND status=\'running\' AND claim=$4 RETURNING status', [job.id, Math.round(last.progress), last.stage, mine]);
      if (!r) ac.abort(); // المالك أوقفه، أو عامل ثاني استلمه بعد ما تأخر نبضنا
    } catch (_) {}
  }, HEARTBEAT);
  const ctx = {
    job, signal: ac.signal,
    progress: (pct, stage) => { last = { said: last.said, progress: Math.max(0, Math.min(100, pct)), stage: stage !== undefined ? stage : last.stage }; const k = Math.round(last.progress) + last.stage; if (stage !== undefined && k !== pushed) { pushed = k; db.q("UPDATE jobs SET progress=$2, stage=$3 WHERE id=$1 AND status='running' AND claim=$4", [job.id, Math.round(last.progress), last.stage, mine]).catch(() => {}); if (Date.now() - (last.said || 0) > 700) { const t = Date.now(); say({ ...job, status: 'running', progress: Math.round(last.progress), stage: last.stage }); last.said = t; } } }
  };
  try {
    const result = await require('./als').run({ project: job.project_id, room: (job.payload || {})._room }, () => handlers[job.kind](job.payload || {}, ctx));
    clearInterval(beat);
    if (!(await db.one("UPDATE jobs SET status='done', progress=100, stage='اكتمل', result=$2, finished_at=now() WHERE id=$1 AND status='running' AND claim=$3 RETURNING id", [job.id, JSON.stringify(result || {}), mine]))) return true; say({ ...job, status: 'done', progress: 100, stage: 'اكتمل' });
    if (!QUIET.test(job.kind)) await db.log('job', `✅ ${job.title}`); if (/^(video\.(auto|render)|design\.)/.test(job.kind)) require('./automations').emit('job', { title: job.title, project: job.project_id, kind: job.kind }, 'j' + job.id).catch(() => {});
  } catch (e) {
    clearInterval(beat);
    if (e instanceof Cancelled || e.cancelled || ac.signal.aborted) { await db.log('job', `⏹️ توقف: ${job.title}`); return true; } // الحالة غيّرها المالك
    console.error('job', job.id, e.message);
    if (!(await db.one("UPDATE jobs SET status='failed', error=$2, finished_at=now() WHERE id=$1 AND status='running' AND claim=$3 RETURNING id", [job.id, D.nice(e).slice(0, 800), mine]))) return true; say({ ...job, status: 'failed', error: D.nice(e) });
    await db.log('error', `⚠️ ${job.title}: ${D.nice(e)}`); await D.note({ area: 'job', code: job.kind, title: `«${String(job.title).slice(0, 80)}» ما اكتمل: ${D.nice(e)}`, err: e, meta: { job: job.id } });
    if (handlers[job.kind].onFail) await handlers[job.kind].onFail(job, e).catch(() => {});
  } finally { clearInterval(beat); live.delete(Number(job.id)); held.delete(Number(job.id)); }
  return true;
}

const ACTIONS = {
  pause: ["UPDATE jobs SET status='paused', stage='موقوف مؤقتاً' WHERE id=$1 AND status IN ('queued','running') RETURNING *", 'موقوف مؤقتاً'],
  resume: ["UPDATE jobs SET status='queued', stage='رجع للطابور' WHERE id=$1 AND status='paused' RETURNING *", 'رجع يكمل'],
  cancel: ["UPDATE jobs SET status='cancelled', stage='ملغي', finished_at=now() WHERE id=$1 AND status IN ('queued','running','paused') RETURNING *", 'انلغى'],
  retry: ["UPDATE jobs SET status='queued', attempts=0, error=NULL, progress=0, finished_at=NULL, stage='إعادة محاولة' WHERE id=$1 AND status IN ('failed','cancelled') RETURNING *", 'يعيد المحاولة']
};
async function act(id, action) {
  const a = ACTIONS[action]; if (!a) throw new Error('إجراء غير معروف');
  const r = await db.one(a[0], [Number(id)]); if (!r) throw new Error('العمل مو في حالة تسمح بهذا الإجراء');
  await db.log('job', `${a[1]}: ${r.title}`); say(r); wake(); return r;
}
const pauseAll = () => db.many("UPDATE jobs SET status='paused', stage='إيقاف الطوارئ' WHERE status IN ('queued','running') RETURNING id");

let on = false;
function start({ lanes } = {}) {
  if (on) return; on = true; require('./bus').on(e => { if (e.t === 'job' && ['paused', 'cancelled'].includes(e.status) && live.has(Number(e.id))) live.get(Number(e.id)).abort(); });
  let lastRecover = 0; const n = lanes || (require('os').cpus().length >= 4 ? 2 : 1);
  for (let i = 0; i < n; i++) (async function loop() {
    while (on) {
      let worked = false;
      try { if (!i && Date.now() - lastRecover > 20000) { lastRecover = Date.now(); await recoverStale(); } worked = await runOne(i ? 'light' : null); } catch (e) { console.error('jobs', e.message); await new Promise(r => setTimeout(r, 1000)); }
      if (!worked) await new Promise(r => { const t = setTimeout(r, 1500); waiters.push(() => { clearTimeout(t); r(); }); });
    }
  })();
}
const stop = () => { on = false; };
/** إيقاف مرتب: أعمالنا نحن بس ترجع للطابور وتكمل من الأجزاء الجاهزة، وعمليات FFmpeg توقف معها */
async function release() { on = false; const ids = [...held.keys()], cl = [...held.values()]; if (ids.length) await db.q("UPDATE jobs SET status='queued', attempts=greatest(attempts-1,0), stage='ينتظر رجوع العامل' WHERE id = ANY($1) AND claim = ANY($2) AND status='running'", [ids, cl]).catch(() => {}); for (const a of live.values()) a.abort(); }

module.exports = { register, enqueue, enqueue0, wake, runOne, recoverStale, act, pauseAll, start, stop, handlers, release };
