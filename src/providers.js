// مزودو ذكاء اصطناعي إضافيون (OpenAI وGemini وOpenRouter وGroq وOllama أو أي خدمة متوافقة).
// - ما يتفعل أي مزود إلا إذا المالك حط مفتاحه وشغّله بنفسه. المفاتيح مشفرة في قاعدة البيانات وما ترجع للواجهة أبداً.
// - الوكلاء اللي يشوفون بيانات شخصية (المدير، المالية، الصحة...) ما يروحون لمزود خارجي إلا بإذن منفصل. Ollama محلي فمسموح.
// - نحوّل صيغة Claude لصيغة OpenAI وبالعكس، فباقي النظام ما يتغير.
const db = require('./db'), V = require('./vault'), als = require('./als');
const PRESETS = {
  openai: { name: 'OpenAI', base_url: 'https://api.openai.com/v1', image: true, keyUrl: 'https://platform.openai.com/api-keys' },
  gemini: { name: 'Google Gemini', base_url: 'https://generativelanguage.googleapis.com/v1beta/openai', image: true, keyUrl: 'https://aistudio.google.com/apikey' },
  deepseek: { name: 'DeepSeek', base_url: process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com', keyUrl: 'https://platform.deepseek.com/api_keys', model: 'deepseek-flash', native: true },
  openrouter: { name: 'OpenRouter', base_url: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/keys' },
  groq: { name: 'Groq', base_url: 'https://api.groq.com/openai/v1', keyUrl: 'https://console.groq.com/keys' },
  ollama: { name: 'Ollama (على جهازك)', base_url: 'http://host.docker.internal:11434/v1', local: true, noKey: true }
};
const PERSONAL = ['manager', 'board', 'secretary', 'money', 'health', 'gov', 'web', 'phone', 'reception', 'contacts', 'travel', 'shopping', 'planner', 'business', 'career', 'meetings', 'other', 'quick'];
const CLAUDE_ONLY = ['builder', 'mcp']; // يحتاج تشغيل كود داخل Claude
const one = key => db.one('SELECT * FROM ai_providers WHERE key=$1', [key]);
const secretOf = p => p.secret ? V.dec(p.secret) : '';
const isLocal = p => p.key === 'ollama';
const masked = p => ({ ...p, secret: undefined, has_key: !!p.secret, local: isLocal(p), image: !!(PRESETS[p.key] || {}).image });

const list = async () => { const rows = await db.many('SELECT * FROM ai_providers ORDER BY created_at'); return Object.entries(PRESETS).map(([key, d]) => { const r = rows.find(x => x.key === key); return r ? { ...masked(r), keyUrl: d.keyUrl, noKey: !!d.noKey } : { key, name: d.name, base_url: d.base_url, model: d.model || '', enabled: false, has_key: false, local: !!d.local, image: !!d.image, keyUrl: d.keyUrl, noKey: !!d.noKey, isNew: true }; }); };
async function save(key, b) {
  const d = PRESETS[key]; if (!d) throw new Error('مزود غير معروف'); const old = await one(key), num = x => Math.max(0, Number(x) || 0);
  let base = String(b.base_url || (old && old.base_url) || d.base_url).trim().replace(/\/+$/, ''); if (!/^https?:\/\/[^\s]+$/.test(base)) throw new Error('الرابط غير صحيح'); if (!d.local && !/^https:/.test(base) && process.env.NODE_ENV === 'production') throw new Error('لازم رابط https');
  if (!d.local) { const h = new URL(base).host, dh = new URL(d.base_url).host; if (h !== dh && process.env.NODE_ENV === 'production') throw new Error('الرابط ما يطابق ' + d.name); }
  const key2 = String(b.secret || '').trim(), secret = key2 ? V.enc(key2) : old ? old.secret : null; if (b.enabled && !secret && !d.noKey) throw new Error('حط المفتاح أول');
  if (b.enabled && !String(b.model || (old && old.model) || d.model || '').trim()) throw new Error('اختر النموذج أول');
  const v = [key, d.name, base, secret, String(b.model ?? (old && old.model) ?? '').trim() || d.model || null, String(b.image_model ?? (old && old.image_model) ?? '').trim() || null, num(b.price_in ?? (old && old.price_in)), num(b.price_out ?? (old && old.price_out)), num(b.price_image ?? (old && old.price_image)), b.enabled ?? (old ? old.enabled : false), b.allow_personal ?? (old ? old.allow_personal : false)];
  const r = await db.one(`INSERT INTO ai_providers (key,name,base_url,secret,model,image_model,price_in,price_out,price_image,enabled,allow_personal) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
    ON CONFLICT (key) DO UPDATE SET base_url=$3, secret=$4, model=$5, image_model=$6, price_in=$7, price_out=$8, price_image=$9, enabled=$10, allow_personal=$11, updated_at=now() RETURNING *`, v);
  if (key === 'gemini' && (b.voice_model !== undefined || b.price_voice !== undefined)) await db.q('UPDATE ai_providers SET voice_model=$2, price_voice=$3 WHERE key=$1', [key, String(b.voice_model || '').trim() || null, num(b.price_voice)]);
  if (key2) { trips.delete(key); bal.delete(key); } if (!old || old.enabled !== r.enabled) await db.log('settings', `🧠 ${d.name}: ${r.enabled ? 'مفعّل' : 'موقوف'}`); return masked(r);
}
async function remove(key) { await db.q('DELETE FROM ai_providers WHERE key=$1', [key]); const s = await db.getSettings(), r = { ...(s.ai_routes || {}) }; if (r.fallback === key) r.fallback = ''; if (r.all === key) r.all = ''; r.agents = Object.fromEntries(Object.entries(r.agents || {}).filter(([, v]) => v !== key)); await db.setSetting('ai_routes', r); trips.delete(key); await sync(); }
const headers = p => { const k = secretOf(p); return { 'content-type': 'application/json', ...(k ? { authorization: 'Bearer ' + k } : {}), ...(p.key === 'openrouter' ? { 'X-Title': 'Sakrtir' } : {}) }; };
const clean = (p, m) => { const k = secretOf(p); return (k ? String(m).split(k).join('***') : String(m)).slice(0, 300); };
async function http(p, path, opt = {}, ms = 180000) {
  let r; try { r = await fetch(p.base_url + path, { ...opt, headers: headers(p), signal: AbortSignal.timeout(ms) }); } catch (e) { const x = new Error(`ما قدرت أوصل لـ ${p.name} (${(e.cause && e.cause.code) || e.name})`); x.network = true; throw x; }
  const t = await r.text(); let d; try { d = JSON.parse(t); } catch (_) { d = null; }
  if (!r.ok || !d) { const raw = d && (d.error ? (d.error.message || d.error) : (Array.isArray(d) && d[0] && d[0].error && d[0].error.message)); const x = new Error(r.status === 401 || r.status === 403 ? `مفتاح ${p.name} غير صحيح أو ما له صلاحية` : `${p.name} ${r.status}: ${clean(p, typeof raw === 'string' ? raw : t)}`); x.status = r.status; throw x; }
  return d;
}
async function models(key) { const p = await one(key); if (!p) throw new Error('احفظ المفتاح أول'); const d = await http(p, '/models', {}, 20000); return (d.data || d.models || []).map(m => String(m.id || m.name || '').replace(/^models\//, '')).filter(Boolean).sort().slice(0, 500); }

// ---------- تحويل الصيغ ----------
const idOk = s => String(s || 'c' + Math.random().toString(36).slice(2)).replace(/[^\w-]/g, '_').slice(0, 60);
const txt = c => typeof c === 'string' ? c : (c || []).filter(b => b.type === 'text').map(b => b.text).join('\n');
function toOpenAI({ system, messages, tools, toolChoice, maxTokens }, p) {
  const out = [], dropped = (tools || []).some(t => !t.input_schema);
  const sys = (system || '') + (dropped ? '\n\n[ملاحظة النظام: البحث في الإنترنت وتشغيل الكود غير متاحين في هذا الرد. لا تدّعي أنك بحثت، ووضح إن المعلومة تحتاج تأكد إذا كانت متغيرة.]' : ''); if (sys) out.push({ role: 'system', content: sys });
  for (const m of messages) {
    if (typeof m.content === 'string') { out.push({ role: m.role, content: m.content }); continue; }
    if (m.role === 'assistant') {
      const calls = m.content.filter(b => b.type === 'tool_use').map(b => ({ id: idOk(b.id), type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input || {}) }, ...(b._x ? { extra_content: b._x } : {}) }));
      const t = txt(m.content); if (t || calls.length) out.push({ role: 'assistant', content: t || null, ...(calls.length ? { tool_calls: calls } : {}) }); continue;
    }
    const parts = [], pics = b => ({ type: 'image_url', image_url: { url: b.source.type === 'base64' ? `data:${b.source.media_type};base64,${b.source.data}` : b.source.url } });
    for (const b of m.content) {
      if (b.type === 'tool_result') { const c = b.content, imgs = Array.isArray(c) ? c.filter(x => x.type === 'image') : []; out.push({ role: 'tool', tool_call_id: idOk(b.tool_use_id), content: (typeof c === 'string' ? c : txt(c)) || (imgs.length ? 'الصورة في الرسالة التالية' : 'تم') }); for (const i of imgs) parts.push(pics(i)); }
      else if (b.type === 'text') parts.push({ type: 'text', text: b.text }); else if (b.type === 'image') parts.push(pics(b)); else parts.push({ type: 'text', text: '[مرفق ما يقدر هذا النموذج يقراه]' });
    }
    if (parts.length) out.push({ role: 'user', content: parts.every(x => x.type === 'text') ? parts.map(x => x.text).join('\n') : parts });
  }
  const fns = (tools || []).filter(t => t.input_schema).map(t => ({ type: 'function', function: { name: t.name, description: String(t.description || '').slice(0, 1000), parameters: t.input_schema } }));
  const body = { model: p.model, messages: out, [p.key === 'openai' ? 'max_completion_tokens' : 'max_tokens']: maxTokens };
  if (fns.length) { body.tools = fns; if (toolChoice) body.tool_choice = toolChoice.type === 'tool' ? { type: 'function', function: { name: toolChoice.name } } : toolChoice.type === 'any' ? 'required' : toolChoice.type; }
  if (p.key === 'openrouter') body.usage = { include: true }
  return body;
}
function fromOpenAI(d, p) {
  const ch = (d.choices || [])[0]; if (!ch) throw new Error(`${p.name} رجع رد فاضي`); const m = ch.message || {}, content = []; const t = txt(m.content); if (t) content.push({ type: 'text', text: t });
  for (const c of m.tool_calls || []) { let input = null; try { input = JSON.parse(c.function.arguments || '{}'); } catch (_) {} if (input === null && ch.finish_reason !== 'length') throw new Error(`${p.name} رجع معطيات أداة غير صالحة`); content.push({ type: 'tool_use', id: idOk(c.id), name: c.function.name, input: input || {}, ...(c.extra_content ? { _x: c.extra_content } : {}) }); }
  const u = d.usage || {}, stop = ch.finish_reason === 'length' ? 'max_tokens' : (m.tool_calls || []).length ? 'tool_use' : 'end_turn';
  return { id: d.id, role: 'assistant', model: d.model || p.model, provider: p.key, content, stop_reason: stop, usage: { input_tokens: u.prompt_tokens || 0, output_tokens: u.completion_tokens || 0 }, _cost: Number(u.cost) };
}
const isDs = p => !!(PRESETS[p.key] || {}).native, DS = require('./deepseek');
const costOf = (p, u, given) => Number.isFinite(given) ? given : isDs(p) ? DS.costOf(p, u) : (u.input_tokens * Number(p.price_in) + u.output_tokens * Number(p.price_out)) / 1e6;
const capsOf = async p => ((await db.getSettings().catch(() => ({}))).ai_caps || {})[p.key] || {}, modeOf = async () => (await db.getSettings().catch(() => ({}))).ai_mode || 'balanced';

// ---------- المزود لو وقف: نكمل بـ Claude على طول بدل ما ننتظره بكل طلب، ونجربه بعد شوي لحالنا ----------
const trips = new Map(); let main = null; // main = المزود الماسك كل الشغل
function trip(key, e) {
  const hard = [401, 402, 403].includes(e.status), soft = e.network || e.slow || [408, 429, 500, 502, 503, 504, 529].includes(e.status), no = [400, 404, 422].includes(e.status) && !/content exists risk/i.test(e.api || ''); if (!hard && !soft && !no) return;
  const t = trips.get(key) || { n: 0, bad: 0, since: Date.now(), until: 0 }; if (no) t.bad++; else t.n++; if (no && t.bad < 4) return void trips.set(key, t); // رفض طلب أو طلبين: يكملها Claude. أربعة ورا بعض بدون أي نجاح = فيه شي غلط
  t.why = no ? `${(PRESETS[key] || {}).name || key} يرفض الطلبات` : require('./diag').nice(e); t.credit = e.status === 402; t.hard = hard || no; if (t.hard || t.n >= 3) t.until = Date.now() + (t.hard ? 10 : 2) * 6e4; trips.set(key, t);
}
const resting = key => { const t = trips.get(key); return !!t && t.until > Date.now(); }, okNow = key => { trips.delete(key); };
const covers = () => !!main && !(trips.get(main) || {}).until; // الشغل ماشي بدون Claude؟
// نتأكد لحالنا إذا رجع يرد (بدون صرف): الرصيد أو قائمة النماذج
async function probe(key) { const p = await one(key), t = trips.get(key); if (!p || !t || !t.until || t.until > Date.now() && !t.credit || Date.now() - (t.probed || 0) < 9e4) return; t.probed = Date.now(); try { if (isDs(p)) { const b = await balance(key, true); if (!b || !b.ok) return; } else await http(p, '/models', {}, 15000); okNow(key); } catch (e) { t.why = require('./diag').nice(e); } }
const down = () => [...trips].filter(([, t]) => t.until).map(([key, t]) => ({ key, name: (PRESETS[key] || {}).name || key, main: key === main, ...t }));
async function call(key, req) {
  const p = await one(key); if (!p || !p.enabled) throw new Error('المزود غير مفعّل: ' + key); if (!p.model) throw new Error('ما اخترت نموذج لـ ' + p.name);
  const caps = isDs(p) ? await capsOf(p) : null, mode = await modeOf(); let last; for (let i = 0; i < 3; i++) {
    try { const d = isDs(p) ? await DS.send(p, secretOf(p), { ...req, mode }, caps) : fromOpenAI(await http(p, '/chat/completions', { method: 'POST', body: JSON.stringify(toOpenAI(req, p)) }, 300000), p); await require('./health').recordUsage(req.tag, d.model || p.model, d.usage, { provider: key, cost: costOf(p, d.usage, d._cost) }); delete d._cost; okNow(key); db.q('UPDATE ai_providers SET last_ok=now(), last_error=NULL WHERE key=$1', [key]).catch(() => {}); return d; }
    catch (e) { last = e; if (!(e.network || [429, 500, 502, 503].includes(e.status))) break; await new Promise(r => setTimeout(r, 1200 * (i + 1))); }
  }
  await db.q('UPDATE ai_providers SET last_error=$2 WHERE key=$1', [key, last.message.slice(0, 300)]).catch(() => {}); throw last;
}
/** بث لحظي للمجلس. DeepSeek بصيغة Claude، والباقي بصيغة OpenAI. يرجع cut لو انقطع بعد ما بدأ، وstopped لو المالك قاطع */
async function stream(key, req, onText, signal) {
  const p = await one(key); if (!p || !p.enabled || !p.model) throw new Error('المزود غير مفعّل: ' + key);
  const fin = async d => { await require('./health').recordUsage(req.tag, d.model || p.model, d.usage, { provider: key, cost: costOf(p, d.usage, d._cost) }); if (!d.stopped && !d.cut) { okNow(key); db.q('UPDATE ai_providers SET last_ok=now(), last_error=NULL WHERE key=$1', [key]).catch(() => {}); } return d; };
  try {
    if (isDs(p)) { const caps = await capsOf(p); for (let i = 0; ; i++) { let said = false; try { return await fin(await DS.stream(p, secretOf(p), req, caps, t => { said = true; onText(t); }, signal)); } catch (e) { if (i || said || !(e.network || [500, 502, 503].includes(e.status))) throw e; await new Promise(r => setTimeout(r, 500)); } } }
    const idle = new AbortController(), calls = [], dec = new TextDecoder(); let timer, said = '', buf = '', why = '', usage = null, stopped = false, cut = false; const arm = ms => { clearTimeout(timer); timer = setTimeout(() => idle.abort(), ms); }; arm(20000);
    try {
      let r; try { r = await fetch(p.base_url + '/chat/completions', { method: 'POST', headers: headers(p), body: JSON.stringify({ ...toOpenAI(req, p), stream: true, stream_options: { include_usage: true } }), signal: signal ? AbortSignal.any([signal, idle.signal]) : idle.signal }); } catch (e) { if (signal && signal.aborted) return { content: [], usage: {}, stopped: true }; throw Object.assign(new Error(`ما قدرت أوصل لـ ${p.name}`), { network: true, ar: true }); }
      if (!r.ok) { const t = await r.text(); let d = null; try { d = JSON.parse(t); } catch (_) {} const m = d && d.error && (d.error.message || d.error); throw Object.assign(new Error([401, 403].includes(r.status) ? `مفتاح ${p.name} غير صحيح أو ما له صلاحية` : `${p.name} ${r.status}: ${clean(p, typeof m === 'string' ? m : t)}`), { status: r.status }); }
      const ev = d => { if (d.usage) usage = d.usage; const c = (d.choices || [])[0]; if (!c) return; if (c.finish_reason) why = c.finish_reason; const t = c.delta || {}; if (typeof t.content === 'string' && t.content) { said += t.content; onText(t.content); } for (const x of t.tool_calls || []) { const i = x.index || 0, k = calls[i] = calls[i] || { id: '', function: { name: '', arguments: '' } }; if (x.id) k.id = x.id; if (x.function) { k.function.name += x.function.name || ''; k.function.arguments += x.function.arguments || ''; } } };
      try { for await (const c of r.body) { arm(30000); buf += dec.decode(c, { stream: true }); let k; while ((k = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, k).trim(); buf = buf.slice(k + 1); if (l.startsWith('data:') && l.slice(5).trim() !== '[DONE]') ev(JSON.parse(l.slice(5))); } } } catch (e) { stopped = !!(signal && signal.aborted); cut = !stopped; if (cut && !said) throw Object.assign(new Error(`${p.name} انقطع قبل ما يرد`), { network: true, ar: true }); }
    } finally { clearTimeout(timer); }
    return await fin({ ...fromOpenAI({ model: p.model, choices: [{ message: { content: said, tool_calls: stopped || cut ? [] : calls.filter(c => c && c.function.name) }, finish_reason: why || 'stop' }], usage: usage || { prompt_tokens: 0, completion_tokens: Math.round(said.length / 3) } }, p), stopped, cut });
  } catch (e) { db.q('UPDATE ai_providers SET last_error=$2 WHERE key=$1', [key, e.message.slice(0, 300)]).catch(() => {}); throw e; }
}
async function test(key) { const p = await one(key); if (!p) throw new Error('احفظ المفتاح أول'); if (!p.model) throw new Error('اختر النموذج أول'); if (isDs(p)) { if (!p.secret) throw new Error('حط المفتاح أول'); const use = u => require('./health').recordUsage('test', p.model, u, { provider: key, cost: costOf(p, u) }); try { const r = await DS.check(p, secretOf(p), use); await setCaps(key, { ...r.caps, model: p.model, at: new Date().toISOString() }); okNow(key); if (r.tech) require('./diag').note({ area: 'ai', code: 'provider.check', title: `فحص ${p.name}: فيه قدرات ما نجحت`, detail: r.tech, level: 'warn', status: 'auto', fix: 'اللي ما ينجح يبقى على Claude' }); await db.q('UPDATE ai_providers SET last_ok=now(), last_error=NULL WHERE key=$1', [key]); const { tech, caps, ...x } = r; void tech; void caps; return x; } catch (e) { await db.q('UPDATE ai_providers SET last_error=$2 WHERE key=$1', [key, e.message.slice(0, 300)]); throw e; } } const t0 = Date.now(), d = fromOpenAI(await http(p, '/chat/completions', { method: 'POST', body: JSON.stringify(toOpenAI({ messages: [{ role: 'user', content: 'رد بكلمة واحدة: جاهز' }], maxTokens: 300 }, p)) }, 60000), p); await require('./health').recordUsage('test', d.model, d.usage, { provider: key, cost: costOf(p, d.usage, d._cost) }); await db.q('UPDATE ai_providers SET last_ok=now(), last_error=NULL WHERE key=$1', [key]); return { reply: txt(d.content).slice(0, 100), ms: Date.now() - t0 }; }

// ---------- البحث في الإنترنت للي ما يبحث لحاله وسط أدواتنا ----------
async function search(key, q, tag) { const p = await one(key); if (!p || !isDs(p)) return null; const caps = await capsOf(p), r = await DS.search(p, secretOf(p), q, caps); if (!r) return null; await require('./health').recordUsage(tag, p.model, r.usage, { provider: key, cost: costOf(p, r.usage) }); if (r.web) await setCaps(key, { ...caps, web: r.web }); if (!r.ran || !r.text) return null; return `${r.text}${r.sources.length ? `\n\nالمصادر:\n${r.sources.map(s => `- ${s.title}: ${s.url}`).join('\n')}` : ''}`; }
const setCaps = async (key, c) => { const s = await db.getSettings(); await db.setSetting('ai_caps', { ...(s.ai_caps || {}), [key]: c }); };
const bal = new Map(); async function balance(key, force) { const p = await one(key); if (!p || !isDs(p) || !p.secret) return null; const b = bal.get(key); if (!force && !(trips.get(key) || {}).credit && b && Date.now() - b.at < 60000) return b.v; const v = await DS.balance(p, secretOf(p)); bal.set(key, { at: Date.now(), v }); if (v.ok && (trips.get(key) || {}).credit) okNow(key); return v; }

// ---------- «حوّل كل شي»: نحفظ المفتاح، نجربه فعلاً على الخدمة، ولو نجح ننقل له الشغل كله ----------
async function takeAll(key, { on = true, secret, model, consent } = {}) {
  const d = PRESETS[key]; if (!d) throw new Error('مزود غير معروف');
  if (!on) { const s = await db.getSettings(), r = s.ai_routes || {}; await db.setSetting('ai_routes', { ...r, all: '', agents: Object.fromEntries(Object.entries(r.agents || {}).filter(([, v]) => v !== key)) }); await sync(); await db.log('settings', `🧠 رجع الشغل على Claude`); return { on: false }; }
  const old = await one(key); if (!consent && !(old && old.allow_personal) && !d.local) throw new Error(`لازم توافق إن كلامك وملفاتك تنرسل لـ ${d.name}`); await save(key, { secret, model, enabled: old ? old.enabled : false }); let t; try { t = await test(key); } catch (e) { if (secret && [401, 403].includes(e.status)) await db.q('UPDATE ai_providers SET secret=$2, model=$3 WHERE key=$1', [key, old ? old.secret : null, old ? old.model : model || d.model || null]); throw e; } // مفتاح غلط ما يحل مكان مفتاح شغال
  if (t.ready === false) throw new Error(`${d.name} رد، بس ما نجح في: ${t.checks.filter(c => !c.ok).map(c => c.label).join('، ')}. ما حوّلت شي، والشغل باقي على Claude.`);
  await save(key, { enabled: true, allow_personal: true }); const s = await db.getSettings(), r = s.ai_routes || {}; await db.setSetting('ai_routes', { agents: {}, fallback: r.fallback === key ? '' : r.fallback || '', all: key }); await sync(); await db.log('settings', `🧠 كل الشغل صار على ${d.name}`); return { on: true, ...t, balance: await balance(key, true).catch(() => null) };
}


// ---------- التوجيه ----------
const allowed = (p, agent) => !!p && p.enabled && !CLAUDE_ONLY.includes(agent) && (isLocal(p) || p.allow_personal || !PERSONAL.includes(agent || 'other'));
async function routeFor(agent) { const r = (await db.getSettings().catch(() => ({}))).ai_routes || {}, k = (r.agents || {})[agent] || r.all; main = r.all || null; if (!k || k === 'claude') return null; const p = await one(k).catch(() => null); return allowed(p, agent) && !resting(k) ? k : null; }
// المزود اللي يحتاج بحثنا وخدماتنا الخارجية كأدوات عادية (DeepSeek)، أو null
async function nativeFor(agent) { const k = await routeFor(agent); return k && (PRESETS[k] || {}).native ? k : null; }
const native = k => !!(PRESETS[k] || {}).native, canSee = async k => { const p = await one(k); return !p || (await capsOf(p)).image !== false; };
async function sync() { main = ((await db.getSettings().catch(() => ({}))).ai_routes || {}).all || null; return main; }
async function fallbackFor(agent, except) { const r = (await db.getSettings().catch(() => ({}))).ai_routes || {}; if (!r.fallback || r.fallback === except) return null; const p = await one(r.fallback).catch(() => null); return allowed(p, agent) ? r.fallback : null; }
async function setRoutes(b) {
  const { AGENTS } = require('./agents'), rows = await db.many('SELECT * FROM ai_providers'), agents = {}, blocked = [], all = ((await db.getSettings()).ai_routes || {}).all || '';
  for (const [a, k] of Object.entries(b.agents || {})) { if (!k || k === all || k === 'claude' && !all) continue; if (k === 'claude') { agents[a] = k; continue; } if (!['manager', 'board'].includes(a) && !AGENTS[a]) continue; const p = rows.find(x => x.key === k); if (!allowed(p, a)) { blocked.push(a === 'manager' ? 'المدير' : a === 'board' ? 'المجلس' : AGENTS[a].name); continue; } agents[a] = k; }
  const fb = rows.find(x => x.key === b.fallback && x.enabled); await db.setSetting('ai_routes', { agents, fallback: fb && fb.key !== all ? fb.key : '', all }); return { agents, fallback: fb ? fb.key : '', all, blocked };
}

// ---------- توليد الصور ----------
async function imageProvider(want) { const rows = await db.many("SELECT * FROM ai_providers WHERE enabled AND coalesce(image_model,'')<>'' ORDER BY (key=$1) DESC, updated_at DESC", [want || '']); return rows.find(p => (PRESETS[p.key] || {}).image) || null; }
async function image({ prompt, aspect = '1:1', provider, tag = 'design', input }) {
  const p = await imageProvider(provider); if (!p) throw new Error('توليد الصور يحتاج مزود مفعّل فيه نموذج صور (OpenAI أو Gemini). فعّله من: مزودو الذكاء.');
  await require('./health').assertBudget(); const k = secretOf(p); let buf, mime = 'image/png', usage = {}, extra = Number(p.price_image) || 0;
  if (p.key === 'gemini') {
    const base = p.base_url.replace(/\/openai$/, ''); let r; try { r = await fetch(`${base}/models/${encodeURIComponent(p.image_model)}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': k }, body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }, ...(input ? [{ inlineData: { mimeType: 'image/jpeg', data: input } }] : [])] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: aspect } } }), signal: AbortSignal.timeout(240000) }); } catch (e) { throw new Error('ما قدرت أوصل لـ ' + p.name); }
    const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`${p.name}: ${clean(p, (d.error && d.error.message) || r.status)}`); const part = (((d.candidates || [])[0] || {}).content || { parts: [] }).parts.find(x => x.inlineData); if (!part) throw new Error('المزود ما رجع صورة (غالباً رفض الوصف)'); buf = Buffer.from(part.inlineData.data, 'base64'); mime = part.inlineData.mimeType || mime; const u = d.usageMetadata || {}; usage = { input_tokens: u.promptTokenCount || 0, output_tokens: u.candidatesTokenCount || 0 };
  } else {
    if (input) throw new Error('تصور المكان من صورة يحتاج Gemini'); const size = { '1:1': '1024x1024', '9:16': '1024x1536', '4:5': '1024x1536', '3:4': '1024x1536', '16:9': '1536x1024', '4:3': '1536x1024' }[aspect] || '1024x1024'; const d = await http(p, '/images/generations', { method: 'POST', body: JSON.stringify({ model: p.image_model, prompt, n: 1, size }) }, 300000);
    if (!d.data || !d.data[0] || !d.data[0].b64_json) throw new Error('المزود ما رجع صورة'); buf = Buffer.from(d.data[0].b64_json, 'base64'); usage = d.usage || {};
  }
  await require('./health').recordUsage(tag, p.image_model, { input_tokens: usage.input_tokens || 0, output_tokens: usage.output_tokens || 0 }, { provider: p.key, cost: extra }); return { buf, mime, provider: p.name, model: p.image_model };
}
// ---------- أصوات الأعضاء (Gemini TTS): كل عضو له صوت وأسلوب ----------
async function voiceProvider() { const p = await one('gemini').catch(() => null); return p && p.enabled && p.voice_model ? p : null; }
async function speech(text, voice, style) {
  const p = await voiceProvider(); if (!p) throw new Error('الأصوات السحابية تحتاج تفعيل Gemini ونموذج صوت من مزودي الذكاء'); await require('./health').assertBudget(); const k = secretOf(p), base = p.base_url.replace(/\/openai$/, ''); let r;
  try { r = await fetch(`${base}/models/${encodeURIComponent(p.voice_model)}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': k }, body: JSON.stringify({ contents: [{ parts: [{ text: `${style}:\n${text}` }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } } }), signal: AbortSignal.timeout(45000) }); } catch (e) { throw new Error('ما وصلت لخدمة الصوت'); }
  const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`${p.name}: ${clean(p, (d.error && d.error.message) || r.status)}`); const part = ((((d.candidates || [])[0] || {}).content || {}).parts || []).find(x => x.inlineData); if (!part) throw new Error('ما رجع صوت'); const pcm = Buffer.from(part.inlineData.data, 'base64'), rate = Number((String(part.inlineData.mimeType).match(/rate=(\d+)/) || [])[1]) || 24000, u = d.usageMetadata || {}, h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  await require('./health').recordUsage('voice', p.voice_model, { input_tokens: u.promptTokenCount || 0, output_tokens: u.candidatesTokenCount || 0 }, { provider: p.key, cost: ((u.promptTokenCount || 0) * Number(p.price_in) + (u.candidatesTokenCount || 0) * Number(p.price_voice || 0)) / 1e6 }); return Buffer.concat([h, pcm]);
}
module.exports = { speech, voiceProvider, PRESETS, PERSONAL, CLAUDE_ONLY, list, save, remove, models, test, call, stream, search, balance, takeAll, costOf, trip, covers, down, probe, native, nativeFor, canSee, sync, routeFor, fallbackFor, setRoutes, image, imageProvider, toOpenAI, fromOpenAI, allowed };
