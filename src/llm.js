// محرك Claude: استدعاء مع أدوات + حلقة تنفيذ حتى ينتهي الوكيل
const C = require('./config');

// نقطة الدخول الوحيدة للذكاء: سقف الميزانية ← توجيه الوكيل لمزوده ← Claude (مع طبقة التوافق) ← نموذج بديل متوافق ← المزود الاحتياطي
const X = require('./compat'), D = require('./diag');
async function callClaude(req) {
  const H = require('./health'), P = require('./providers'), tag = req.tag || 'quick'; await H.assertBudget();
  const has = (...ty) => (req.messages || []).some(m => Array.isArray(m.content) && m.content.some(b => ty.includes(b.type) || b.type === 'tool_result' && Array.isArray(b.content) && b.content.some(x => ty.includes(x.type))));
  // only = قدرات ما هي إلا عند Claude (تشغيل كود، ملفات الحاوية، MCP). special = صيغة Claude، وDeepSeek يفهمها
  const only = req.container || (req.mcpServers && req.mcpServers.length) || (req.tools || []).some(t => /^code_execution/.test(t.type || '')) || has('container_upload'), special = only || req.format || has('document');
  const k = only ? null : await P.routeFor(tag).catch(() => null);
  if (k && (P.native(k) ? !has('image') || await P.canSee(k) : !special)) { try { return await P.call(k, { maxTokens: 4096, ...req, tag }); } catch (e) { P.trip(k, e); console.error('provider', k, e.message); D.note({ area: 'ai', code: 'provider', title: `المزود ${k} ما رد، وكمّلت بـ Claude`, err: e, level: 'warn', status: 'auto' }); if (!C.ANTHROPIC_API_KEY) throw e; } } // فشل المزود المختار: نكمل بـ Claude
  const ask = { ...req, messages: (req.messages || []).map(m => Array.isArray(m.content) && m.content.some(b => b._x || b._ds) ? { ...m, content: m.content.filter(b => !b._ds).map(({ _x, ...b }) => b) } : m).filter(m => !Array.isArray(m.content) || m.content.length) };
  try { return await rawClaude(ask); }
  catch (e) {
    // النموذج نفسه متعطل: نفس الطلب بنفس السياق على نموذج متوافق. الأدوات ما تتنفذ إلا بعد الرد، فما يتكرر شي
    if (X.modelDown(e)) for (const alt of X.alts(req.model || C.MODEL)) { try { const d = await rawClaude({ ...ask, model: alt, messages: X.noThinking(ask.messages) }); D.note({ area: 'ai', code: 'alt', title: `النموذج ${req.model || C.MODEL} ما رد، وكمّلت بـ ${alt}`, err: e, level: 'warn', status: 'auto', fix: 'نموذج بديل متوافق' }); return d; } catch (e2) { console.error('alt', alt, e2.message.slice(0, 200)); if (!X.modelDown(e2)) break; } }
    const down = e.network || e.slow || [401, 429, 500, 502, 503, 529].includes(e.status) || /credit balance|billing/i.test(e.message); if (!down || special) throw e;
    const k = await P.fallbackFor(tag).catch(() => null); if (!k) throw e;
    try { const d = await P.call(k, { maxTokens: 4096, ...req, tag }); require('./db').log('ai', `🔀 Claude تعطل، وكمّلت بـ ${k}`).catch(() => {}); return d; } catch (e2) { console.error('fallback', e2.message); throw e; }
  }
}
const API = () => (process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com') + '/v1/messages';
const heads = betas => ({ 'x-api-key': C.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json', ...(betas && betas.length ? { 'anthropic-beta': [...new Set(betas)].join(',') } : {}) });
const sysOf = system => system ? { system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }] } : {};
// خطأ من Anthropic: message تقني (للفحص بالكود)، وtech كامل لسجل التشخيص. المالك ما يشوف الاثنين
function apiError(status, data, body, res) { const m = (data && data.error && data.error.message) || JSON.stringify(data || {}), e = new Error(`Claude ${status}: ${String(m).slice(0, 400)}`); e.status = status; e.api = String(m); e.tech = `${e.message}\nالنموذج: ${body.model} · max_tokens ${body.max_tokens} · tool_choice ${JSON.stringify(body.tool_choice || null)} · thinking ${JSON.stringify(body.thinking || null)} · ${JSON.stringify(body.output_config || null).slice(0, 80)} · أدوات ${(body.tools || []).length}\nالطلب: ${(res && res.headers && res.headers.get('request-id')) || (data && data.request_id) || '-'}`; return e; }
const pause = (res, i, base) => { const h = Number(res && res.headers.get('retry-after')); return new Promise(r => setTimeout(r, h > 0 ? Math.min(h * 1000, 15000) : base * (i + 1))); };
const fixed = (r, body, e) => D.note({ area: 'ai', code: 'compat.' + r.code, title: r.title, detail: `النموذج: ${body.model}`, err: e, level: 'warn', status: 'auto', fix: 'طبقة التوافق صلحت الطلب وأعادته' });

async function rawClaude({ system, messages, tools, model = C.MODEL, maxTokens = 4096, toolChoice, format, container, mcpServers, betas = [], tag = 'quick', live, effort, timeout }) {
  let body = { model, max_tokens: maxTokens, messages, ...sysOf(system) };
  if (toolChoice) body.tool_choice = toolChoice;
  if (container) body.container = container;
  if (format) body.output_config = { format: { type: 'json_schema', schema: format } };
  if (tools && tools.length) {
    body.tools = tools.map((t, i) => (i === tools.length - 1 ? { ...t, cache_control: { type: 'ephemeral' } } : t));
  }
  // خدمات خارجية (MCP): تنضاف بعد نقطة الكاش عشان ما تكسرها
  if (mcpServers && mcpServers.length) {
    body.mcp_servers = mcpServers.map(m => ({ type: 'url', url: m.url, name: m.name, ...(m.token ? { authorization_token: m.token } : {}) }));
    body.tools = [...(body.tools || []), ...mcpServers.map(m => ({ type: 'mcp_toolset', mcp_server_name: m.name }))];
    betas = [...betas, 'mcp-client-2025-11-20'];
  }
  body = X.fit(body, { live, effort }).body;
  const headers = heads(betas), done = [], tries = live ? 2 : 4, ms = timeout || (live ? 45000 : 300000); let lastErr;
  for (let attempt = 0; attempt < tries; attempt++) {
    let res;
    try {
      res = await fetch(API(), { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
    } catch (e) { // انقطاع شبكة (اتصال قديم انقفل، DNS...): نعيد المحاولة باتصال جديد
      const code = (e.cause && (e.cause.code || e.cause.name || e.cause.message)) || e.name || e.message;
      lastErr = new Error(`انقطع الاتصال بـ Claude (${String(code).slice(0, 60)})`); lastErr.tech = `${e.name}: ${e.message} ${code}\nالنموذج: ${body.model}`; if (e.name === 'TimeoutError') lastErr.slow = true; else lastErr.network = true;
      console.error('claude fetch', attempt, code);
      if (e.name === 'TimeoutError' || attempt === tries - 1) break;
      await new Promise(r => setTimeout(r, (live ? 500 : 1500) * (attempt + 1)));
      continue;
    }
    const data = await res.json().catch(() => ({}));
    if (res.ok) { // نسجل الاستهلاك، ولو كان الرصيد خالص فهذا يعني إنه انشحن
      const H = require('./health');
      H.recordUsage(tag, data.model || body.model, data.usage).catch(() => {});
      if (H.claudeOut()) H.noteSuccess().catch(() => {});
      return data;
    }
    lastErr = apiError(res.status, data, body, res);
    if (res.status === 400) { const r = X.repair(body, lastErr.api, done); if (r) { fixed(r, body, lastErr); done.push(r.code); body = r.body; attempt--; continue; } }
    if (![429, 500, 502, 503, 529].includes(res.status) || attempt === tries - 1) break;
    await pause(res, attempt, live ? 700 : 2000);
  }
  // نسجل المشاكل الحقيقية: للمالك جملة مفهومة، والتفاصيل التقنية في سجل التشخيص
  if (!live || lastErr.status === 401 || /credit balance|billing/i.test(lastErr.message)) require('./db').log('error', '⚠️ ' + D.nice(lastErr)).catch(() => {});
  D.note({ area: 'ai', code: String(lastErr.status || (lastErr.slow ? 'timeout' : 'network')), err: lastErr, meta: { model: body.model, tag } });
  require('./health').noteError(lastErr).catch(() => {});
  throw lastErr;
}

/* بث لحظي للمجلس: onText يوصله الكلام أول بأول، وsignal يوقفه فوراً لما المالك يقاطع. يرجع { text, tools, usage, stopped }
   ما يعلّق أبداً: لو النموذج ما بدأ خلال وقت محدد، أو سكت بنص الكلام، نعيد، ثم نموذج بديل، ولو انقطع بنص الجملة يكملها من مكانها.
   onTry({ n, err }) قبل كل إعادة، وonTry({ ok: true }) لما يرجع يتكلم */
const LIVE = { first: Number(process.env.LIVE_FIRST_MS || 18000), word: Number(process.env.LIVE_WORD_MS || 30000), gap: Number(process.env.LIVE_GAP_MS || 35000) };
async function streamClaude({ system, messages, tools, model = C.MODEL, maxTokens = 700, tag = 'board', effort, onTry }, onText, signal) {
  const H = require('./health'), P = require('./providers'); await H.assertBudget(); const flat = d => { const text = textOf(d.content); if (text && !(signal && signal.aborted)) onText(text); return { text, tools: (d.content || []).filter(b => b.type === 'tool_use').map(b => ({ name: b.name, input: b.input })), usage: d.usage }; };
  const alt = await P.routeFor(tag).catch(() => null), pic = (messages || []).some(m => Array.isArray(m.content) && m.content.some(b => b.type === 'image'));
  if (alt && (!pic || !P.native(alt) || await P.canSee(alt))) try {
    const d = await P.stream(alt, { system, messages, tools, maxTokens, tag }, onText, signal), said = textOf(d.content), acts = (d.content || []).filter(b => b.type === 'tool_use').map(b => ({ name: b.name, input: b.input })); if (!said && !acts.length && !d.stopped && d.stop_reason !== 'refusal') throw Object.assign(new Error('الرد طلع فاضي'), { slow: true });
    return { text: said, tools: acts, usage: d.usage, stopped: d.stopped || undefined, cut: d.cut || undefined, refused: d.stop_reason === 'refusal' || undefined };
  } catch (e) { P.trip(alt, e); D.note({ area: 'ai', code: 'provider', title: `المزود ${alt} ما رد، وكمّلت بـ Claude`, err: e, level: 'warn', status: 'auto' }); if (!C.ANTHROPIC_API_KEY) throw e; }
  const make = (m, msgs) => X.fit({ model: m, max_tokens: maxTokens, stream: true, messages: msgs, ...sysOf(system), ...(tools && tools.length ? { tools } : {}) }, { live: true, effort }).body;
  const plan = [model, model, ...X.alts(model)], done = []; let i = 0, body = make(model, messages), text = '', err, back = false, broke = 0; const tell = o => { try { if (onTry) onTry(o); } catch (_) {} };
  while (i < plan.length) {
    const idle = new AbortController(), use = { input_tokens: 0, output_tokens: 0 }, blocks = {}, had = text.length; let timer, started = false, talking = false, slow = false; const arm = ms => { clearTimeout(timer); timer = setTimeout(() => { slow = true; idle.abort(); }, ms); }, sig = signal ? AbortSignal.any([signal, idle.signal]) : idle.signal; arm(LIVE.first);
    try {
      const r = await fetch(API(), { method: 'POST', signal: sig, headers: heads(), body: JSON.stringify(body) });
      if (!r.ok) { const d = await r.json().catch(() => ({})); throw apiError(r.status, d, body, r); }
      const dec = new TextDecoder(); let buf = '', end = false;
      const ev = d => {
        if (d.type === 'message_start') { Object.assign(use, (d.message || {}).usage || {}); started = true; arm(X.capsOf(body.model).off === null ? LIVE.word * 1.5 : LIVE.word); }
        else if (d.type === 'content_block_start') { blocks[d.index] = { ...d.content_block, json: '' }; }
        else if (d.type === 'content_block_stop') { if (blocks[d.index]) blocks[d.index].closed = true; }
        else if (d.type === 'content_block_delta') { if (['text_delta', 'input_json_delta'].includes(d.delta.type)) { talking = true; if (back) { back = false; tell({ ok: true }); } } if (talking) arm(LIVE.gap); if (d.delta.type === 'text_delta') { text += d.delta.text; onText(d.delta.text); } else if (d.delta.type === 'input_json_delta') blocks[d.index].json += d.delta.partial_json; }
        else if (d.type === 'message_delta') { use.output_tokens = (d.usage || {}).output_tokens || use.output_tokens; if (d.delta && d.delta.stop_reason) end = d.delta.stop_reason; }
        else if (d.type === 'error') { const e = new Error('Claude 529: ' + ((d.error || {}).message || 'stream')); e.status = 529; throw e; }
      };
      for await (const c of r.body) { buf += dec.decode(c, { stream: true }); let k; while ((k = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, k).trim(); buf = buf.slice(k + 1); if (l.startsWith('data:')) ev(JSON.parse(l.slice(5))); } }
      if (!end) { const e = new Error('انقطع البث قبل ما يكتمل'); e.network = true; throw e; }
      clearTimeout(timer); H.recordUsage(tag, body.model, use).catch(() => {}); if (H.claudeOut()) H.noteSuccess().catch(() => {}); if (i > 1) D.note({ area: 'ai', code: 'alt', title: `النموذج ${model} ما رد، وكمّل المدير بـ ${body.model}`, err, level: 'warn', status: 'auto', fix: 'نموذج بديل متوافق' });
      const acts = Object.values(blocks).filter(b => b.type === 'tool_use').map(b => { try { return { name: b.name, input: JSON.parse(b.json || '{}') }; } catch (_) { return null; } }).filter(Boolean);
      if (!text && !acts.length && end !== 'refusal' && i < plan.length - 1) { err = new Error('الرد طلع فاضي'); err.slow = true; i = Math.max(1, i + 1); back = true; tell({ n: i, err }); body = make(plan[i], messages); continue; }
      return { text, usage: use, tools: acts, refused: end === 'refusal' || undefined };
    } catch (e) {
      clearTimeout(timer); if (signal && signal.aborted) { if (started) H.recordUsage(tag, body.model, { ...use, output_tokens: Math.max(use.output_tokens, Math.ceil(text.length / 2.5)) }).catch(() => {}); return { text, tools: [], stopped: true, usage: use }; }
      err = e; if (slow) { e.slow = true; e.message = 'النموذج تأخر وما كمّل الرد'; } else if (!e.status) { e.network = true; e.tech = `${e.name}: ${e.message} ${(e.cause && (e.cause.code || e.cause.message)) || ''}`; e.message = 'انقطع الاتصال بـ Claude'; } if (started) H.recordUsage(tag, body.model, { ...use, output_tokens: Math.max(use.output_tokens, Math.ceil((text.length - had) / 2.5)) }).catch(() => {});
      if (e.status === 400) { const r = X.repair(body, e.api, done); if (r) { fixed(r, body, e); done.push(r.code); body = r.body; continue; } }
      if (!(e.network || e.slow || X.modelDown(e))) break; if (text && ++broke > 2) break;
      i = e.network || e.slow && i === 0 || [500, 502, 503].includes(e.status) && i === 0 ? i + 1 : Math.max(2, i + 1); if (i >= plan.length) break; back = true; tell({ n: i, err: e }); await new Promise(z => setTimeout(z, e.network ? 900 * i : 250)); if (signal && signal.aborted) return { text, tools: [], stopped: true, usage: use };
      body = make(e.network ? model : plan[i], text ? [...messages, { role: 'assistant', content: text.trimEnd() }, { role: 'user', content: 'انقطع الاتصال وسط كلامك. كمّل من نفس الكلمة بالضبط بدون ما تعيد اللي قلته وبدون اعتذار.' }] : messages);
    }
  }
  D.note({ area: 'ai', code: String(err.status || (err.slow ? 'timeout' : 'network')), err, meta: { model, tag, live: true } });
  if (text) return { text, tools: [], cut: true, usage: {} };
  const fb = err.status === 400 ? null : await P.fallbackFor(tag).catch(() => null); if (fb) return flat(await P.call(fb, { system, messages, tools, maxTokens, tag })); H.noteError(err).catch(() => {}); throw err;
}

const AGENT_MAX_TOKENS = Number(process.env.AGENT_MAX_TOKENS || 16000);
const CODE_EXEC_STABLE = 'code_execution_20250825';
// «أرسلت، حفظت، جدولت...» = ادعاء تنفيذ
const CLAIM = /(?:^|[\s،.✅!])(?:أرسلت(?:ها|ه)?|ارسلت|أضفت(?:ها|ه)?|اضفت|حفظت(?:ها|ه)?|جدولت(?:ها|ه)?|سجلت(?:ها|ه)?|حذفت(?:ها|ه)?|عدلت(?:ها|ه)?|أنشأت|انشأت|حجزت(?:ها|ه)?|صممت(?:ها|ه)?|رفعت(?:ها|ه)?|ذكّرتك|تم (?:إرسال|ارسال|إضافة|اضافة|حفظ|جدولة|تسجيل|حذف|تعديل|إنشاء|انشاء|حجز|تصميم|رفع|تنفيذ))(?=[\s،.!:]|$)/;
const textOf = content => (content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();

// استدعاء بسيط بدون أدوات (نص فقط)
async function ask(system, userText, { model = C.MODEL, maxTokens = 1500, tag = 'quick' } = {}) {
  const data = await callClaude({ system, messages: [{ role: 'user', content: userText }], model, maxTokens, tag });
  return textOf(data.content);
}
function parseJson(text) {
  const m = String(text || '').match(/\{[\s\S]*\}/);
  try { return m ? JSON.parse(m[0]) : null; } catch (_) { return null; }
}

/**
 * يشغّل وكيل بأدوات حتى ينتهي.
 * tools: [{name, description, input_schema, handler(input, ctx)}] أو أدوات خادم (type: web_search_...)
 */
// ملفات أنتجها تنفيذ الكود (Excel/PowerPoint/Word/PDF/صور...) داخل حاوية Anthropic
function filesOf(content) {
  const ids = [];
  for (const b of content || []) {
    if (b.type === 'bash_code_execution_tool_result' && b.content && b.content.type === 'bash_code_execution_result')
      for (const o of b.content.content || []) if (o.file_id) ids.push(o.file_id);
    if (b.type === 'code_execution_tool_result' && b.content && Array.isArray(b.content.content))
      for (const o of b.content.content) if (o.file_id) ids.push(o.file_id);
  }
  return ids;
}

// البحث كأداة عادية: DeepSeek يبحث بنفسه، ولو ما قدر يبحث Claude الاقتصادي بداله
async function webSearch(q, tag) {
  const P = require('./providers'), k = await P.nativeFor(tag).catch(() => null); q = String(q || '').trim(); if (!q) throw new Error('اكتب وش تبحث عنه');
  if (k) try { const r = await P.search(k, q, tag); if (r) return r; } catch (e) { P.trip(k, e); D.note({ area: 'ai', code: 'provider.web', title: 'البحث كمّل بـ Claude', err: e, level: 'warn', status: 'auto' }); }
  const d = await rawClaude({ system: 'ابحث في الإنترنت ورجّع الحقائق اللي لقيتها بأرقامها وتواريخها وروابطها، بدون مقدمات. لو ما لقيت الجواب قل إنك ما لقيته، ولا تخمن.', messages: [{ role: 'user', content: q }], tools: [{ ...SEARCH, max_uses: 3 }], model: require('./health').MODELS.economy, maxTokens: 3000, tag }); return textOf(d.content) || 'ما لقيت نتيجة واضحة';
}
const SEARCH = { type: 'web_search_20250305', name: 'web_search', user_location: { type: 'approximate', country: 'SA', city: 'Riyadh', timezone: 'Asia/Riyadh' } };
const searchTool = { name: 'web_search', description: 'يبحث في الإنترنت الحين ويرجع الخلاصة مع الروابط. للمعلومات اللي تتغير: أسعار، أخبار، مواعيد، توفر، قوانين، أرقام تواصل. سؤال واحد واضح بكل مرة، وتقدر تستدعيه أكثر من مرة.', input_schema: { type: 'object', properties: { query: { type: 'string', description: 'وش تبحث عنه بالتحديد' } }, required: ['query'] }, handler: (x, ctx) => webSearch(x.query, (ctx || {}).agent || 'other') };
const serviceTool = list => ({ name: 'connected_services', description: `ينفذ طلب في الخدمات المربوطة: ${list.map(m => m.label || m.name).join('، ')}. اكتب المطلوب كامل بكل تفاصيله.`, input_schema: { type: 'object', properties: { task: { type: 'string', description: 'وش المطلوب بالضبط وفي أي خدمة' } }, required: ['task'] }, handler: async (x, ctx) => (await runAgent({ system: 'تنفذ طلب واحد في خدمة خارجية مربوطة عن طريق أدواتها، وترجع وش صار فعلاً بالضبط مع الروابط. لا تدّعي تنفيذ ما صار.', input: x.task, model: require('./health').MODELS.economy, maxSteps: 12, ctx: { ...(ctx || {}), agent: 'mcp' }, mcpServers: list })).text });

async function runAgent({ system, input, history = [], tools = [], model = C.MODEL, maxSteps = 16, ctx = {}, onStep, skills, mcpServers }) {
  const Shelf = require('./shelf'); let later = null; const take = n => { const t = later && later.get(n); if (t && !byName[n]) { byName[n] = t; apiTools = [...apiTools, { name: t.name, description: t.description, input_schema: t.input_schema }]; } return t || null; }; // أداة من الرف
  // المزود اللي ما يعرف أدوات خادم Claude: نعطيه البحث والخدمات المربوطة كأدوات عادية، فما يفقد شي
  if (!(skills && skills.length) && !tools.some(t => t.spec && /^code_execution/.test(t.spec.type)) && await require('./providers').nativeFor(ctx.agent || 'other').catch(() => null)) {
    tools = tools.map(t => t.spec && /^web_search/.test(t.spec.type) ? searchTool : t); if (mcpServers && mcpServers.length) { tools = [...tools, serviceTool(mcpServers)]; mcpServers = null; }
    const s = Shelf.split(tools, Shelf.textIn(input, history)); if (s.later.length) { later = new Map(s.later.map(t => [t.name, t])); tools = [...s.now, Shelf.opener(s.later, names => names.map(n => take(n)).filter(Boolean))]; }
  }
  const clientTools = tools.filter(t => t.handler);
  const byName = Object.fromEntries(clientTools.map(t => [t.name, t]));
  let apiTools = tools.map(t => t.handler ? { name: t.name, description: t.description, input_schema: t.input_schema } : t.spec);
  const messages = [...history, { role: 'user', content: input }];
  const steps = [], files = [];
  let usage = { in: 0, out: 0 }, containerId = null, nudged = false;
  let mcp = mcpServers && mcpServers.length ? mcpServers : null, betas = [];
  const call = async (extra = {}) => {
    const container = skills && skills.length ? { ...(containerId ? { id: containerId } : {}), skills: skills.map(id => ({ type: 'anthropic', skill_id: id, version: 'latest' })) } : (containerId || undefined);
    try { return await callClaude({ system, messages, tools: apiTools, model, maxTokens: AGENT_MAX_TOKENS, container, mcpServers: mcp, betas, tag: ctx.agent || 'other', ...extra }); }
    catch (e) { // خدمة MCP خارجية معطلة: نكمل بدونها بدل ما يفشل الطلب كله
      if (mcp && /mcp/i.test(e.message)) { console.error('mcp off:', e.message.slice(0, 200)); mcp = null; steps.push({ tool: 'mcp', ok: false, result: 'تعذر الاتصال بخدمة خارجية' }); return call(extra); }
      // نسخة أداة تشغيل الكود غير مدعومة: نرجع للنسخة المستقرة
      const ce = apiTools.find(t => t && t.type && /^code_execution_/.test(t.type) && t.type !== CODE_EXEC_STABLE);
      if (ce && /code_execution|tool|type/i.test(e.message) && / 400/.test(e.message)) { console.error('code exec fallback:', e.message.slice(0, 200)); apiTools = apiTools.map(t => t === ce ? { ...t, type: CODE_EXEC_STABLE } : t); betas = ['code-execution-2025-08-25', 'skills-2025-10-02', 'files-api-2025-04-14']; return call(extra); }
      throw e;
    }
  };

  const ctl = ctx.runId ? require('./control') : null; // إيقاف فوري وتوجيه أثناء التنفيذ
  for (let i = 0; i < maxSteps; i++) {
    if (ctl) { await ctl.gate(ctx.runId); const note = i ? ctl.takeNote(ctx.runId) : null; if (note) { const last = messages[messages.length - 1], t = 'رسالة من المالك وصلت وأنت تشتغل: «' + note + '»\nلو تعدل على الشغل الحالي طبقها عليه نفسه (لا تبدأ مشروع جديد). ولو طلب ثاني مستقل، خلص الاثنين وجاوب عليهم بردك النهائي.'; if (last.role === 'user' && Array.isArray(last.content)) last.content.push({ type: 'text', text: t }); else if (last.role === 'user') last.content += '\n\n' + t; else messages.push({ role: 'user', content: t }); } }
    const data = await call();
    if (data.container && data.container.id) containerId = data.container.id;
    files.push(...filesOf(data.content));
    usage.in += (data.usage?.input_tokens || 0) + (data.usage?.cache_read_input_tokens || 0);
    usage.out += data.usage?.output_tokens || 0;
    messages.push({ role: 'assistant', content: data.content });

    for (const b of data.content || []) {
      if (b.type === 'server_tool_use') steps.push({ tool: b.name, input: b.input });
      if (b.type === 'mcp_tool_use') steps.push({ tool: (b.server_name || 'mcp') + ':' + b.name, input: b.input });
    }

    if (data.stop_reason === 'pause_turn') continue;
    // انقطع لأنه طول: إذا انقطع وسط أداة نطلب منه يكمل باختصار
    if (data.stop_reason === 'max_tokens' && (data.content || []).some(b => b.type === 'tool_use')) {
      messages.pop();
      const partial = textOf(data.content);
      if (partial) messages.push({ role: 'assistant', content: partial });
      messages.push({ role: 'user', content: 'ردك طلع طويل وانقطع. كمّل بنفس المطلوب لكن قسّمه: لو مستند طويل اكتبه أقصر ومركز، ولو أدوات نفذها وحدة وحدة.' });
      continue;
    }
    if (data.stop_reason === 'refusal') return { text: 'اعتذر النموذج عن هذا الطلب بالصيغة هذي. وضّح لي الهدف أكثر أو غيّر الصياغة وأنفذه لك.', steps, usage, files: [...new Set(files)], refused: true };
    if (data.stop_reason !== 'tool_use') {
      let text = textOf(data.content);
      // قال إنه نفّذ وهو ما استخدم ولا أداة: يا ينفذ فعلاً يا يقولها بصراحة
      if (!nudged && !steps.length && clientTools.length && CLAIM.test(text)) { nudged = true; messages.push({ role: 'user', content: 'قلت إنك نفذت، بس ما استخدمت أي أداة فما صار شي فعلياً. لو الطلب يحتاج تنفيذ استخدم الأداة المناسبة الحين. ولو ما يحتاج أو ما عندك أداة له، اكتب ردك بدون ما تقول إنه تنفذ.' }); continue; }
      { const note = ctl && i < maxSteps - 1 ? ctl.takeNote(ctx.runId) : null; if (note) { messages.push({ role: 'user', content: 'رسالة من المالك وصلت وأنت تشتغل: «' + note + '»\nلو تعدل على الشغل الحالي طبقها عليه نفسه (لا تبدأ مشروع جديد). ولو طلب ثاني مستقل، خلص الاثنين وجاوب عليهم بردك النهائي.' }); continue; } } // وصلت قبل ما يسلّم رده
      if (!String(text || '').trim()) { // أحياناً ينهي بدون نص: نطلب الرد النهائي صراحة
        messages.push({ role: 'user', content: 'اكتب الحين ردك النهائي للمالك (وش انعمل وش الخطوة الجاية) بدون أدوات.' });
        const fin = await call({ toolChoice: { type: 'none' } }).catch(() => null);
        text = fin ? textOf(fin.content) : '';
      }
      if (!String(text || '').trim()) text = files.length ? '✅ جهزت الملفات المطلوبة' : fallbackText(steps);
      return { text, steps, usage, files: [...new Set(files)] };
    }

    const results = [];
    for (const b of data.content) {
      if (b.type !== 'tool_use') continue;
      const tool = byName[b.name] || take(b.name); if (ctl) ctl.check(ctx.runId);
      let out, isError = false;
      try {
        if (!tool) throw new Error('أداة غير معروفة: ' + b.name);
        out = await tool.handler(b.input || {}, ctx);
      } catch (e) {
        isError = true; out = 'خطأ: ' + e.message;
      }
      const blocks = out && out.__blocks; // نتيجة فيها صور (لقطة شاشة)
      const str = blocks ? String(out.__text || '') : typeof out === 'string' ? out : JSON.stringify(out, null, 0);
      const shown = tool && tool.redact ? tool.redact(b.input || {}) : b.input; // ما نحفظ الأرقام الحساسة في السجل
      steps.push({ tool: b.name, input: shown, ok: !isError, result: str.slice(0, 300) });
      if (ctl) ctl.step(ctx.runId, b.name, !isError, str);
      if (onStep) { try { await onStep(b.name, shown, isError); } catch (_) {} }
      results.push({ type: 'tool_result', tool_use_id: b.id, content: blocks || str.slice(0, 20000), is_error: isError });
    }
    messages.push({ role: 'user', content: results });
  }
  // تجاوز الحد: نطلب خلاصة نهائية
  messages.push({ role: 'user', content: 'توقف عن استخدام الأدوات الآن واكتب خلاصة ما أنجزته وما بقي.' });
  const final = await call({ toolChoice: { type: 'none' } }).catch(() => null);
  if (final) files.push(...filesOf(final.content));
  const text = final ? textOf(final.content) : '';
  return { text: String(text || '').trim() ? text : fallbackText(steps), steps, usage, files: [...new Set(files)] };
}

// لو ما رجع نص أبداً: نلخص وش انعمل من الأدوات بدل رد فاضي
function fallbackText(steps) {
  const done = steps.filter(s => s.ok !== false && s.result).slice(-4).map(s => '• ' + String(s.result).replace(/^"|"$/g, '').slice(0, 220));
  return done.length ? '✅ تم:\n' + done.join('\n') : 'تمام 👍 وش تبيني أسوي بالضبط؟';
}

// خطأ مفهوم للمالك بدل رسائل تقنية (التفاصيل في سجل التشخيص)
const friendlyError = e => '⚠️ ' + D.nice(e);

module.exports = { streamClaude, callClaude, rawClaude, ask, runAgent, parseJson, textOf, filesOf, friendlyError };
