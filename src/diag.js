// سجل التشخيص: كل عطل تقني ينحفظ هنا بتفاصيله بعد حذف المعلومات الحساسة. المالك يشوف جملة عربية قصيرة بس.
const crypto = require('crypto'), db = require('./db');

// نشيل المفاتيح والرموز وكلمات السر والأرقام والإيميلات والصور قبل الحفظ
const scrub = s => String(s === undefined || s === null ? '' : s)
  .replace(/sk-ant-[\w-]+/g, 'sk-ant-***').replace(/\b(sk|gsk|pk|rk|AIza|ghp|gho|xox[abp])[-_]?[A-Za-z0-9_-]{16,}/g, '$1-***').replace(/\b\d{6,12}:[\w-]{30,}/g, '***')
  .replace(/\b(bearer|basic)\s+[\w.~+/=-]{8,}/gi, '$1 ***').replace(/([?&](?:token|key|secret|password|code|sig|auth)=)[^&\s"']+/gi, '$1***').replace(/("[\w-]*(?:token|secret|passw|api[_-]?key|authorization|cookie)[\w-]*"\s*:\s*")[^"]*/gi, '$1***').replace(/:\/\/([^:/\s@]+):[^@/\s]+@/g, '://$1:***@')
  .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '***@***').replace(/(?:data:[\w/+.-]+;base64,)?[A-Za-z0-9+/]{180,}={0,2}/g, '[محتوى محذوف]').replace(/\+?\d[\d ]{8,18}\d/g, m => { const d = m.replace(/\D/g, ''); return d.length < 9 ? m : d.slice(0, 2) + '*'.repeat(d.length - 4) + d.slice(-2); });

const TECH = /Claude \d{3}|^(HTTP|TypeError|SyntaxError|ReferenceError|RangeError|Error:)|invalid_request|_error\b|"type"\s*:|request_id|\breq_\w+|\{\s*"|\bat \S+ \(|\.js:\d|\b(ECONN\w+|ENOENT|EPIPE|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|EACCES|EPERM|EEXIST|ENOSPC|EBUSY|EINVAL|EISDIR)\b|syntax error|violates|duplicate key|relation "|column "|is not (a function|defined)|Cannot read|Unexpected (token|end)|fetch failed|Conversion failed|Invalid data found|\/data\/|\/tmp\/|\/app\/|stack|undefined/i;
// جملة عربية وحدة للمالك. الأخطاء المكتوبة له أصلاً تنعرض كما هي
function nice(e, fallback) {
  const m = String((e && e.message) || e || '').replace(/^⚠️\s*/, '').trim(), st = e && e.status;
  if (e && (e.cap || e.ar)) return m;
  if (/credit balance|billing/i.test(m)) return 'رصيد الذكاء الاصطناعي (Anthropic) خلص. اشحنه من console.anthropic.com ← Billing وأرجع أشتغل على طول.';
  if (st === 401 || /authentication|invalid x-api-key/i.test(m)) return 'مفتاح Anthropic (ANTHROPIC_API_KEY) غير صالح. لازم يتحدث في الإعدادات.';
  if (e && e.network || /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|socket hang/i.test(m)) return 'تعذر الاتصال بالذكاء الاصطناعي. تأكد من نت الكمبيوتر وجرّب مرة ثانية.';
  if ([429, 529].includes(st) || /overloaded|rate_limit/i.test(m)) return 'الذكاء الاصطناعي مزحوم الحين. جرّب بعد دقيقة.';
  if (e && e.slow || /TimeoutError|aborted due to timeout/i.test(m)) return 'الرد تأخر أكثر من اللازم ووقف. جرّب مرة ثانية.';
  if (/prompt is too long|context window|request_too_large/i.test(m)) return 'المحتوى أطول من اللي يقدر يقراه مرة وحدة. قسّمه وأرسله على دفعات.';
  if (/no space left|ENOSPC/i.test(m)) return 'مساحة الكمبيوتر خلصت. فضّي مساحة وجرّب مرة ثانية.';
  if (/[\u0600-\u06FF]/.test(m) && !TECH.test(m)) return m.slice(0, 400);
  return fallback || 'تعذر إكمال الطلب. جرّب مرة ثانية.';
}

// نفس العطل بنفس اليوم ينجمع بسطر واحد مع عداده
async function note({ area = 'system', code = 'error', title, err, detail, level = 'error', status = 'open', fix, meta = {} }) {
  try {
    const als = require('./als'), t = String(title || nice(err)).slice(0, 200), tech = scrub([detail, err && (err.tech || err.stack || err.message || err)].filter(Boolean).join('\n')).slice(0, 6000), day = new Date(Date.now() + 108e5).toISOString().slice(0, 10), at = /TypeError|ReferenceError|RangeError|SyntaxError|is not (?:a function|defined|iterable)|Cannot read/.test(tech) ? (/((?:src|voice|public)\/[\w./-]+\.js:\d+)/.exec(tech) || [])[1] || '' : '', key = crypto.createHash('sha1').update([area, code, t, status, day, ...(at ? [at] : [])].join('|')).digest('hex').slice(0, 24), m = { ...meta, ...(als.get('room') ? { room: als.get('room') } : {}), ...(als.get('work') ? { work: als.get('work') } : {}), ...(als.get('project') ? { project: als.get('project') } : {}) };
    return await db.one(`INSERT INTO diag (key, area, code, title, detail, level, status, fix, meta) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (key) DO UPDATE SET count=diag.count+1, last_at=now(), detail=excluded.detail, meta=excluded.meta, status=CASE WHEN diag.status='ignored' THEN 'ignored' ELSE excluded.status END RETURNING *`, [key, area, code, t, tech, level, status, fix || null, JSON.stringify(m)]);
  } catch (e) { console.error('diag', e.message); return null; }
}
const list = ({ area, status, limit = 100 } = {}) => db.many('SELECT * FROM diag WHERE ($1::text IS NULL OR area=$1) AND ($2::text IS NULL OR status=$2) ORDER BY last_at DESC LIMIT $3', [area || null, status || null, Math.min(300, limit)]);
const resolve = (area, code, fix) => db.q("UPDATE diag SET status='fixed', fix=coalesce($3, fix), fixed_at=now() WHERE area=$1 AND ($2::text IS NULL OR code=$2) AND status='open'", [area, code || null, fix || null]).catch(() => {});
const tidy = () => db.q("DELETE FROM diag WHERE last_at < now() - interval '60 days'").catch(() => {});
module.exports = { scrub, nice, note, list, resolve, tidy, TECH };
