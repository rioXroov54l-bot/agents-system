// طبقة توافق النماذج: المكان الوحيد اللي يعرف وش يقبل كل نموذج Claude، وكل طلب للذكاء يمر منها.
// fit    = تضبط الطلب قبل ما ينرسل (إجبار الأدوات، التفكير، الجهد، حرارة الكتابة، نهاية المحادثة)
// repair = لو رجع 400 معروف: تصلح الطلب نفسه، وتتذكر عشان ما يتكرر
// alts   = لو النموذج نفسه متعطل: نموذج ثاني بنفس المستوى قبل أي شي أضعف
// المرجع: platform.claude.com/docs ← tool-use/define-tools وthinking/reference/configuration وeffort وapi/errors
const LEARNED = new Map(); // اللي تعلمناه من ردود Anthropic الفعلية (نموذج ← قدرات)

// claude-sonnet-5-5 ← { fam: 'sonnet', v: 505 }
function parse(model) { const m = /claude-(opus|sonnet|haiku|fable|mythos)-(\d{1,2})(?:-(\d{1,2})(?!\d))?/.exec(String(model || '')); return m ? { fam: m[1], v: Number(m[2]) * 100 + Number(m[3] || 0) } : null; }

/* قدرات النموذج:
   force  يقبل إجباره على أداة؟         off    كيف نوقف التفكير المسبق ('omit' = موقوف أصلاً، null = ما يتوقف)
   effort مستويات الجهد اللي يقبلها     strict كم أداة صارمة بالطلب */
function capsOf(model) {
  const p = parse(model), more = LEARNED.get(model) || {};
  if (!p) return { known: false, force: false, off: null, effort: [], sampling: false, prefill: false, strict: 20, ...more }; // نموذج ما نعرفه: أحوط إعداد يمشي مع الكل
  const { fam, v } = p, mid = fam === 'opus' || fam === 'sonnet', top = fam === 'fable' || fam === 'mythos';
  return {
    known: true,
    force: !(mid && v >= 505 || top && v >= 501 || fam === 'haiku' && v > 505),
    off: fam === 'sonnet' && v === 505 ? { type: 'between_tools' } : fam === 'haiku' && v === 505 || mid && v === 500 ? { type: 'disabled' } : v < 500 ? 'omit' : null,
    effort: v >= 407 ? ['low', 'medium', 'high', 'xhigh', 'max'] : v === 406 ? ['low', 'medium', 'high', 'max'] : [],
    sampling: v < 407, prefill: v < 406, strict: v > 505 ? 256 : 20, ...more
  };
}
const learn = (model, o) => LEARNED.set(model, { ...(LEARNED.get(model) || {}), ...o });

const blocks = c => typeof c === 'string' ? [{ type: 'text', text: c }] : c || [];
// الأدوات اختيارية للنموذج، فنطلبها منه صراحة بآخر رسالة
function nudge(messages, name) {
  const i = messages.length - 1, t = name ? `سلّم النتيجة الحين باستدعاء الأداة «${name}» مرة وحدة، بكل حقولها، وبدون أي كلام قبلها أو بعدها.` : 'استخدم وحدة من الأدوات المتاحة الحين، ولا تكتفي بالكلام.';
  return messages.map((m, k) => k === i && m.role === 'user' ? { ...m, content: [...blocks(m.content), { type: 'text', text: t }] } : m);
}
const noThinking = messages => messages.map(m => m.role === 'assistant' && Array.isArray(m.content) ? { ...m, content: m.content.filter(b => !['thinking', 'redacted_thinking'].includes(b.type)) } : m).filter(m => m.role !== 'assistant' || typeof m.content === 'string' || m.content.length);

/* live = كلام مباشر (اجتماع، منسق): بدون تفكير مسبق وبجهد خفيف عشان يرد بسرعة
   effort = جهد محدد، وإلا نخلي النموذج على طبيعته */
function fit(body, { live, effort } = {}) {
  const c = capsOf(body.model), b = { ...body }, fixes = [], tools = b.tools || [];
  if (!c.sampling) for (const k of ['temperature', 'top_p', 'top_k']) if (k in b) { delete b[k]; fixes.push(k); }
  const tc = b.tool_choice;
  if (tc && !tools.length) delete b.tool_choice;
  else if (tc && (tc.type === 'any' || tc.type === 'tool') && !c.force) { b.tool_choice = { type: 'auto' }; b.messages = nudge(b.messages, tc.name); fixes.push('tool_choice'); }
  const last = b.messages[b.messages.length - 1];
  if (last && last.role === 'assistant' && !c.prefill) { b.messages = [...b.messages, { role: 'user', content: 'كمّل من نفس المكان.' }]; fixes.push('prefill'); }
  // التفكير ينحسب من max_tokens: الرد القصير بدون مساحة له يطلع فاضي أو مقطوع
  const quick = live || b.max_tokens < 3000, level = effort || (quick ? 'low' : null);
  if (quick && c.off && c.off !== 'omit') b.thinking = c.off;
  else if (c.off !== 'omit') b.max_tokens = quick ? b.max_tokens + 1536 : Math.max(b.max_tokens, Math.min(21000, b.max_tokens + 6000));
  if (level && c.effort.length) { const i = ['low', 'medium', 'high', 'xhigh', 'max'].indexOf(level), max = b.thinking && b.thinking.type !== 'adaptive' ? 2 : 4; b.output_config = { ...(b.output_config || {}), effort: c.effort[Math.min(i, max, c.effort.length - 1)] }; }
  return { body: b, fixes };
}

// رجع 400: وش السبب؟ نصلحه ونرجع طلب جديد، أو null لو ما نعرفه
function repair(body, message, done = []) {
  const m = String(message || ''), b = { ...body }, fix = (code, title) => done.includes(code) ? null : { body: b, code, title };
  if (/tool_choice/.test(m) && b.tool_choice && b.tool_choice.type !== 'auto') { learn(b.model, { force: false }); const n = b.tool_choice.name; b.tool_choice = { type: 'auto' }; b.messages = nudge(b.messages, n); return fix('tool_choice', 'النموذج ما يقبل إجبار الأدوات، حولناها لاختيارية مع طلب صريح'); }
  if (/between_tools/.test(m) && /instead of/.test(m)) { learn(b.model, { off: { type: 'between_tools' } }); b.thinking = { type: 'between_tools' }; return fix('thinking', 'إعداد التفكير تبدّل حسب النموذج'); }
  if (/thinking\.type|adaptive thinking is not supported|thinking is disabled/.test(m) && !/effort '/.test(m)) { learn(b.model, { off: /not supported on this model/.test(m) && /adaptive/.test(m) ? 'omit' : null }); delete b.thinking; b.max_tokens = Math.min(128000, b.max_tokens + 1536); return fix('thinking', 'إعداد التفكير ما يناسب النموذج، رجعناه للافتراضي'); }
  if (/effort/.test(m)) { const { effort, ...rest } = b.output_config || {}; void effort; if (/xhigh|max/.test(m) && b.output_config) b.output_config = { ...rest, effort: 'high' }; else { learn(b.model, { effort: [] }); if (Object.keys(rest).length) b.output_config = rest; else delete b.output_config; } return fix('effort', 'مستوى الجهد ما يناسب النموذج'); }
  if (/temperature|top_p|top_k/.test(m)) { for (const k of ['temperature', 'top_p', 'top_k']) delete b[k]; learn(b.model, { sampling: false }); return fix('sampling', 'إعداد حرارة الكتابة ما عاد مدعوم'); }
  if (/prefill|must end with a user message/.test(m)) { b.messages = [...b.messages, { role: 'user', content: 'كمّل من نفس المكان.' }]; learn(b.model, { prefill: false }); return fix('prefill', 'المحادثة لازم تنتهي برسالة منك'); }
  if (/different conversation|Invalid .?signature|blocks.*cannot be modified|thinking.*(must|expected)/i.test(m)) { b.messages = noThinking(b.messages); return fix('thinking_blocks', 'شلنا التفكير القديم من السياق'); }
  if (/too complex|strict|additionalProperties|input_schema|output_config\.format|json_schema|grammar/i.test(m) && ((b.tools || []).some(t => t.strict) || b.output_config && b.output_config.format)) { b.tools = (b.tools || []).map(({ strict, ...t }) => t); if (!b.tools.length) delete b.tools; if (b.output_config) { const { format, ...r } = b.output_config; void format; if (Object.keys(r).length) b.output_config = r; else delete b.output_config; } return fix('strict', 'شكل النتيجة معقد على النموذج، خففناه ونتحقق منه بأنفسنا'); }
  const mt = /max_tokens: \d+ > (\d+)/.exec(m); if (mt) { b.max_tokens = Number(mt[1]); return fix('max_tokens', 'طول الرد أكبر من حد النموذج'); }
  const tt = /does not support tool types?: ([\w, ]+)/.exec(m), like = (/one of[^:]*:?\s*(.+)$/.exec(m) || [])[1] || ''; if (tt) { const bad = tt[1].split(/,\s*/).map(x => x.trim()), base = x => x.replace(/_\d{8}$/, ''); b.tools = (b.tools || []).map(t => { if (!bad.includes(t.type)) return t; const n = (like.match(new RegExp(base(t.type) + '_\\d{8}', 'g')) || []).sort().pop(); return n ? { ...t, type: n } : null; }).filter(Boolean); return fix('tool_type', 'نسخة الأداة ما تناسب النموذج، بدلناها'); }
  return null;
}

// بديل متوافق لو النموذج نفسه متعطل: نفس المستوى أول، وبعده أقرب مستوى
const ALTS = { opus: ['claude-opus-5-6', 'claude-opus-5-5', 'claude-sonnet-5-5'], sonnet: ['claude-sonnet-5-6', 'claude-sonnet-5-5', 'claude-haiku-5-5'], haiku: ['claude-haiku-5-5', 'claude-sonnet-5-5'], fable: ['claude-opus-5-6', 'claude-sonnet-5-5'], mythos: ['claude-opus-5-6', 'claude-sonnet-5-5'] };
const alts = model => (ALTS[(parse(model) || { fam: 'sonnet' }).fam] || []).filter(m => m !== model).slice(0, 2);
// العطل من النموذج نفسه (مو من النت ولا الرصيد ولا المفتاح)؟
const modelDown = e => !!e && !e.cap && !/credit balance|billing/i.test(e.message) && ([404, 429, 500, 502, 503, 529].includes(e.status) || e.slow || e.status === 403 && /model/i.test(e.message) || e.status === 400 && /model/i.test(e.message) && !/tokens/.test(e.message));

// ---------- شكل النتيجة ----------
// نسخة صارمة من المخطط (Anthropic يضمن الشكل)، أو null لو المخطط ما ينفع يكون صارم
const DROP = ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'maxItems', 'uniqueItems', 'minLength', 'maxLength', 'pattern', 'minProperties', 'maxProperties', 'examples', '$schema'];
function strictify(schema) {
  let opt = 0, uni = 0, ok = true;
  const walk = s => {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return s; const o = {}; for (const [k, v] of Object.entries(s)) if (!DROP.includes(k)) o[k] = v;
    if (Array.isArray(o.type)) uni++; if (o.oneOf || o.not || o.$ref || o.allOf) ok = false; if (o.anyOf) { uni++; o.anyOf = o.anyOf.map(walk); }
    if (o.type === 'object' || o.properties) { const ks = Object.keys(o.properties || {}); if (!ks.length || o.additionalProperties && o.additionalProperties !== false) { ok = false; return s; } o.properties = Object.fromEntries(ks.map(k => [k, walk(o.properties[k])])); o.required = o.required || []; opt += ks.filter(k => !o.required.includes(k)).length; o.additionalProperties = false; }
    if (o.type === 'array') { if (!o.items) ok = false; else o.items = walk(o.items); if (o.minItems > 1) delete o.minItems; } return o;
  };
  const r = walk(schema); return ok && opt <= 24 && uni <= 16 ? r : null;
}
// يتأكد إن النتيجة بالشكل المطلوب ويصلح الفروق البسيطة (رقم كنص، حالة الأحرف). يرجع قائمة النواقص
function shape(v, s, at = '', miss = []) {
  if (!s) return { v, miss }; const types = [].concat(s.type || []), bad = m => { miss.push(`${at || 'النتيجة'}: ${m}`); return { v, miss }; };
  if (typeof v === 'string' && types.length && !types.includes('string')) { const t = v.trim(); if (types.includes('array') || types.includes('object')) { try { v = JSON.parse(t); } catch (_) { return bad('شكلها غلط'); } } else if ((types.includes('number') || types.includes('integer')) && t !== '' && !isNaN(t)) v = Number(t); else if (types.includes('boolean') && /^(true|false)$/i.test(t)) v = /^true$/i.test(t); }
  if (v === null && types.includes('null')) return { v, miss };
  if (s.enum && !s.enum.includes(v)) { const n = s.enum.find(x => String(x).trim().toLowerCase() === String(v).trim().toLowerCase()); if (n === undefined) return bad(`لازم وحدة من: ${s.enum.slice(0, 12).join('، ')}`); v = n; }
  if (types.includes('integer') && typeof v === 'number') v = Math.round(v);
  if (types.includes('object')) { if (!v || typeof v !== 'object' || Array.isArray(v)) return bad('ناقصة'); const o = { ...v }; for (const [k, x] of Object.entries(s.properties || {})) { if (o[k] === undefined || o[k] === null && ![].concat(x.type || []).includes('null')) { if ((s.required || []).includes(k)) miss.push(`${at ? at + '.' : ''}${k}: ناقص`); if (o[k] === null) delete o[k]; continue; } o[k] = shape(o[k], x, `${at ? at + '.' : ''}${k}`, miss).v; } v = o; }
  else if (types.includes('array')) { if (!Array.isArray(v)) return bad('لازم قائمة'); v = v.map((x, i) => shape(x, s.items, `${at}[${i}]`, miss).v); }
  else if (types.length === 1 && types[0] === 'string' && typeof v !== 'string') v = String(v);
  else if (types.length === 1 && (types[0] === 'number' || types[0] === 'integer') && typeof v !== 'number') return bad('لازم رقم');
  return { v, miss };
}

// أي نموذج يشتغل عليه كل مدير ووكيل، وبأي إعدادات
async function report() {
  const H = require('./health'), db = require('./db'), P = require('./providers'), { AGENTS } = require('./agents'), PS = require('./board/personas'), s = await db.getSettings(), E = require('./board/engine'), q = E.clampCfg(s.board || {}).quality, how = m => { const c = capsOf(m); return { model: m, tools: c.force ? 'إجبار مسموح' : 'اختيارية مع طلب صريح', thinking: c.off === null ? 'دايم، بجهد خفيف وقت الكلام' : 'يتوقف وقت الكلام المباشر' }; };
  const via = async (k, m) => { const a = await P.routeFor(k).catch(() => null), p = a && (await P.list()).find(x => x.key === a); return p ? { model: p.model, tools: `عن طريق ${p.name}`, thinking: p.key === 'deepseek' ? 'في الشغل الصعب بس' : '' } : how(m); };
  const speak = H.MODELS[E.QUAL[q][0]], sort = H.MODELS[E.QUAL[q][1]]; const agents = []; for (const [k, a] of Object.entries(AGENTS)) agents.push({ key: k, name: a.name, ...await via(k, await H.modelFor(k)) }); const talk = await via('board', speak), org = await via('board', sort);
  return { council: { quality: q, speakers: talk, organizer: org }, managers: (await PS.all()).map(p => ({ key: p.key, name: p.name, title: p.title, ...talk })), manager: await via('manager', await H.modelFor('manager')), agents, check: s.model_check || null };
}

// فحص حي: نجرب كل نموذج مستخدم بأداة فعلية (طلب صغير جداً). يشتغل مرة بعد كل تحديث ومن زر الفحص
async function probe() {
  const H = require('./health'), db = require('./db'), llm = require('./llm'), D = require('./diag'), used = [...new Set([...Object.values(H.MODELS), await H.modelFor('manager')])], tool = { name: 'submit', description: 'سلّم النتيجة', input_schema: { type: 'object', properties: { ok: { type: 'boolean', description: 'true' } }, required: ['ok'] } }, out = [];
  for (const model of used) { const t0 = Date.now(); try { const d = await llm.rawClaude({ model, system: 'فحص تقني قصير.', messages: [{ role: 'user', content: 'سلّم ok=true' }], tools: [tool], toolChoice: { type: 'tool', name: 'submit' }, maxTokens: 300, tag: 'check', live: true }); const b = (d.content || []).find(x => x.type === 'tool_use'); out.push({ model, ok: !!b, ms: Date.now() - t0, note: b ? 'يرد ويستخدم الأدوات' : 'رد بدون ما يستخدم الأداة' }); } catch (e) { out.push({ model, ok: false, ms: Date.now() - t0, note: D.nice(e) }); if (e.status === 401 || /credit balance/i.test(e.message) || e.network) break; } }
  const r = { at: new Date().toISOString(), build: require('./selftest').build(), results: out }; await db.setSetting('model_check', r); return r;
}
module.exports = { parse, capsOf, learn, LEARNED, fit, repair, alts, modelDown, strictify, shape, report, probe, noThinking };
