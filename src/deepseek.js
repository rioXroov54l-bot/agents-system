// محوّل DeepSeek: عنده بوابة تتكلم صيغة Claude نفسها، فالأدوات والبث والصور تمشي بدون ترجمة. هنا بس الفروقات الموثقة عندهم:
//   • التفكير مفتوح افتراضياً (أبطأ وأغلى): نقفله للكلام السريع، ونفتحه للوكلاء اللي شغلهم تحليل
//   • مع التفكير: لازم ترجع له بلوكات تفكيره كاملة، وما يقبل إجباره على أداة
//   • ملفات PDF ما تنرسل داخل الطلب: نستخرج نصها هنا، والمصوّر ينرفع لهم ويرجع برقم
//   • البحث أداة من عندهم، نشغله بطلب مستقل عشان ما يختلط بأدواتنا
//   • ما عنده تشغيل كود ولا MCP: هذي تبقى على Claude
// المرجع: api-docs.deepseek.com ← guides/anthropic_api وweb_tools وdocument_parsing وthinking_mode وquick_start/error_codes
const crypto = require('crypto'), fs = require('fs/promises'), os = require('os'), path = require('path'), zlib = require('zlib');
const FILES = 'files-api-2025-04-14', DEEP = new Set(['research', 'planner', 'money', 'gov', 'design', 'marketing', 'ideas', 'dev', 'business', 'career', 'automation', 'evolution', 'video', 'writer']);
// $ لكل مليون: دخول، خروج، دخول مكرر. وقت الذروة، وباقي اليوم نصها
const PRICE = { 'deepseek-flash': [.3, 1.2, .006], 'deepseek-v4-pro': [1.32, 3.96, .044] }, PAGE = .225 / 1000;
const peak = at => { const d = at.getUTCDay(), h = at.getUTCHours(); return d > 0 && d < 6 && (h >= 1 && h < 4 || h >= 6 && h < 10); };
function costOf(p, u, at = new Date()) { const d = PRICE[p.model] || PRICE['deepseek-flash'], i = Number(p.price_in) || d[0], o = Number(p.price_out) || d[1], h = Number(p.price_in) ? i * d[2] / d[0] : d[2]; return (peak(at) ? 1 : .5) * (((u.input_tokens || 0) + (u.cache_creation_input_tokens || 0)) * i + (u.cache_read_input_tokens || 0) * h + (u.output_tokens || 0) * o) / 1e6 + (u.pages || 0) * PAGE; }

const tie = (m, x) => Object.assign(new Error(m), { ar: true, ...x });
function fail(p, status, raw) {
  const m = String(raw || '').slice(0, 300), n = p.name;
  return tie(status === 401 || status === 403 ? `مفتاح ${n} غير صحيح أو انحذف` : status === 402 ? `رصيد ${n} خلص` : /content exists risk/i.test(m) ? `${n} ما قبل محتوى هذا الطلب` : status === 429 ? `${n} مزحوم الحين` : status >= 500 ? `خدمة ${n} فيها عطل مؤقت` : `${n} رفض الطلب`, { status, api: m, tech: `${n} ${status}: ${m}` });
}
const lost = (p, e) => tie(`ما قدرت أوصل لـ ${p.name}`, { network: true, tech: `${p.name} ${(e.cause && e.cause.code) || e.name}: ${e.message}` });

// ---------- تجهيز الطلب ----------
const seen = new Map(); // PDF ← نصه أو رقمه عندهم
async function pdf(b, p, key, st) {
  const buf = Buffer.from(b.source.data || '', 'base64'), id = crypto.createHash('sha1').update(buf).digest('hex'); if (seen.has(id)) { const v = seen.get(id); if (v.source) st.file = true; return v; }
  const f = path.join(os.tmpdir(), `ds_${crypto.randomBytes(6).toString('hex')}.pdf`); let text = ''; try { await fs.writeFile(f, buf); text = await new Promise(r => require('child_process').execFile('pdftotext', ['-layout', '-enc', 'UTF-8', f, '-'], { maxBuffer: 32e6, timeout: 60000 }, (e, o) => r(e ? '' : o))); } finally { fs.unlink(f).catch(() => {}); }
  const pages = Math.max(1, (text.match(/\f/g) || []).length); let out;
  if (text.replace(/\s/g, '').length > 60 * pages) out = { type: 'text', text: `محتوى ملف PDF (${pages} صفحة):\n${text.replace(/\f/g, '\n--- صفحة ---\n').slice(0, 400000)}` };
  else { // مصوّر بدون نص: يقراه من عندهم
    const fd = new FormData(); fd.append('purpose', 'text_recognition'); fd.append('file', new Blob([buf], { type: 'application/pdf' }), 'file.pdf'); let r; try { r = await fetch(p.base_url + '/files', { method: 'POST', headers: { authorization: 'Bearer ' + key }, body: fd, signal: AbortSignal.timeout(240000) }); } catch (e) { throw lost(p, e); }
    const d = await r.json().catch(() => null); if (!r.ok || !d || !d.id) throw fail(p, r.status, d && d.error && d.error.message); out = { type: 'document', source: { type: 'file', file_id: d.id } }; st.file = true; st.pages += pages;
  }
  seen.set(id, out); if (seen.size > 40) seen.delete(seen.keys().next().value); return out;
}
const img = b => ({ type: 'image', source: b.source });
async function msgsOf(list, think, p, key, st) {
  const out = [], push = (role, c) => { if (!c.length) return; const l = out[out.length - 1]; if (l && l.role === role) l.content.push(...c); else out.push({ role, content: c }); };
  for (const m of list || []) {
    if (typeof m.content === 'string') { if (m.content.trim()) push(m.role, [{ type: 'text', text: m.content }]); continue; } const c = [];
    for (const b of m.content || []) {
      if (b.type === 'text') { if (String(b.text || '').trim()) c.push({ type: 'text', text: b.text }); } else if (b.type === 'image') c.push(img(b));
      else if (b.type === 'tool_use') c.push({ type: 'tool_use', id: b.id, name: b.name, input: b.input || {} });
      else if (b.type === 'tool_result') c.push({ type: 'tool_result', tool_use_id: b.tool_use_id, content: Array.isArray(b.content) ? b.content.filter(x => ['text', 'image'].includes(x.type)).map(x => x.type === 'image' ? img(x) : { type: 'text', text: x.text || ' ' }) : String(b.content || 'تم') });
      else if (b.type === 'document') c.push(b.source && b.source.type === 'base64' ? await pdf(b, p, key, st) : { type: 'document', source: b.source });
      else if (b._ds && think) { const { _ds, ...x } = b; void _ds; c.push(x); } // تفكيره هو: يرجع له مثل ما طلع
    }
    push(m.role, c);
  }
  return out;
}
const hasThought = m => m.role !== 'assistant' || Array.isArray(m.content) && m.content.some(b => b._ds);
async function bodyOf(req, p, key, caps = {}) {
  const st = { file: false, pages: 0 }, fns = (req.tools || []).filter(t => t.input_schema).map(t => ({ name: t.name, description: t.description || t.name, input_schema: t.input_schema })), web = (req.tools || []).some(t => /^web_search/.test(t.type || '')), tc = req.toolChoice, forced = tc && ['tool', 'any'].includes(tc.type), max = req.maxTokens || 4096;
  const think = caps.think !== false && DEEP.has(req.tag) && req.mode !== 'economy' && !req.live && !forced && max >= 4000 && (req.messages || []).every(hasThought);
  const messages = await msgsOf(req.messages, think, p, key, st), sys = [req.system, req.format && `أخرج JSON فقط بدون أي كلام قبله أو بعده، مطابق لهذا المخطط:\n${JSON.stringify(req.format)}`].filter(Boolean).join('\n\n');
  const tools = fns.length ? fns : web && caps.web !== false ? [serverSearch(caps)] : [];
  return { st, think, body: { model: p.model, max_tokens: max + (think ? 6000 : 0), ...(sys ? { system: sys } : {}), messages, thinking: { type: think ? 'enabled' : 'disabled' }, ...(think ? { output_config: { effort: req.mode === 'max' ? 'high' : 'low' } } : {}), ...(tools.length ? { tools, ...(tc && fns.length ? { tool_choice: { type: tc.type, ...(tc.name ? { name: tc.name } : {}) } } : {}) } : {}) } };
}
const serverSearch = caps => caps.web === 'web_search_20250305' ? { type: 'web_search_20250305', name: 'web_search', max_uses: 3 } : { type: 'deepseek_web_search', name: 'deepseek_web_search' };
const post = (p, key, body, st, signal) => fetch(p.base_url + '/anthropic/v1/messages', { method: 'POST', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json', ...(st.file ? { 'anthropic-beta': FILES } : {}) }, body: JSON.stringify(body), signal });
const errText = async r => { const t = await r.text().catch(() => ''); try { const d = JSON.parse(t); return (d.error && (d.error.message || d.error)) || d.message || t; } catch (_) { return t; } };
const tidy = (d, st) => ({ ...d, usage: { ...(d.usage || {}), ...(st.pages ? { pages: st.pages } : {}) }, content: (d.content || []).map(b => /thinking/.test(b.type) ? { ...b, _ds: true } : b) });

// ---------- الإرسال ----------
async function send(p, key, req, caps, ms = 300000) {
  const { body, st } = await bodyOf(req, p, key, caps); let r; try { r = await post(p, key, body, st, AbortSignal.timeout(ms)); } catch (e) { throw lost(p, e); }
  if (!r.ok) throw fail(p, r.status, await errText(r)); const d = await r.json().catch(() => null); if (!d || !Array.isArray(d.content)) throw tie(`${p.name} رجع رد ما ينفهم`, { status: 502 }); return tidy(d, st);
}
// بث لحظي. نفس أحداث Claude. يرجع cut لو انقطع بعد ما بدأ يتكلم، وstopped لو المالك قاطعه
async function stream(p, key, req, caps, onText, signal, { first = 20000, gap = 30000 } = {}) {
  const idle = new AbortController(); let timer, text = '', end = '', usage = {}; const arm = ms => { clearTimeout(timer); timer = setTimeout(() => idle.abort(), ms); }, bl = {}, done = (x = {}) => tidy({ role: 'assistant', model: p.model, stop_reason: end || 'end_turn', usage, content: [...(text ? [{ type: 'text', text }] : []), ...(x.stopped || x.cut ? [] : Object.values(bl).filter(b => b.type === 'tool_use').map(b => { try { return { type: 'tool_use', id: b.id, name: b.name, input: b.json ? JSON.parse(b.json) : b.input || {} }; } catch (_) { return null; } }).filter(Boolean))], ...x }, { pages: 0 });
  const { body, st } = await bodyOf({ ...req, live: true }, p, key, caps); arm(first);
  try {
    let r; try { r = await post(p, key, { ...body, stream: true }, st, signal ? AbortSignal.any([signal, idle.signal]) : idle.signal); } catch (e) { if (signal && signal.aborted) return done({ stopped: true }); throw lost(p, e); }
    if (!r.ok) throw fail(p, r.status, await errText(r)); const dec = new TextDecoder(); let buf = '';
    const ev = d => {
      if (d.type === 'message_start') usage = { ...((d.message || {}).usage || {}) }; else if (d.type === 'content_block_start') bl[d.index] = { ...d.content_block, json: '' };
      else if (d.type === 'content_block_delta') { if (d.delta.type === 'text_delta') { text += d.delta.text; onText(d.delta.text); } else if (d.delta.type === 'input_json_delta' && bl[d.index]) bl[d.index].json += d.delta.partial_json; }
      else if (d.type === 'message_delta') { if (d.usage) usage = { ...usage, ...d.usage }; if (d.delta && d.delta.stop_reason) end = d.delta.stop_reason; } else if (d.type === 'error') throw fail(p, 503, (d.error || {}).message);
    };
    try { for await (const c of r.body) { arm(gap); buf += dec.decode(c, { stream: true }); let k; while ((k = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, k).trim(); buf = buf.slice(k + 1); if (l.startsWith('data:')) { const j = l.slice(5).trim(); if (j && j !== '[DONE]') ev(JSON.parse(j)); } } } if (!end) throw lost(p, new Error('stream ended early')); }
    catch (e) { if (signal && signal.aborted) return done({ stopped: true }); if (text) return done({ cut: true }); throw e.ar ? e : lost(p, e); }
    return done();
  } finally { clearTimeout(timer); }
}

// ---------- البحث: طلب مستقل، والخلاصة ترجع للوكيل مع روابطها ----------
async function search(p, key, q, caps) {
  const run = web => send(p, key, { system: `ابحث في الإنترنت ورجّع الحقائق اللي لقيتها مباشرة وبأرقامها وتواريخها، بدون مقدمات. اللي يسأل في الرياض، السعودية. اليوم ${new Date(Date.now() + 108e5).toISOString().slice(0, 10)}. لو ما لقيت الجواب قل إنك ما لقيته، ولا تخمن.`, messages: [{ role: 'user', content: q }], tools: [{ type: 'web_search_20250305' }], maxTokens: 2600, tag: 'web' }, { ...caps, web }, 120000); let d;
  if (caps.web === false) return null; try { d = await run(caps.web || 'deepseek_web_search'); } catch (e) { if (e.status !== 400 || caps.web === 'web_search_20250305') throw e; d = await run('web_search_20250305'); d.web = 'web_search_20250305'; }
  const text = d.content.filter(b => b.type === 'text').map(b => b.text).join('').trim(), src = new Map(), ran = d.content.some(b => b.type === 'web_search_tool_result' || b.type === 'server_tool_use');
  for (const b of d.content) { for (const c of b.citations || []) if (c.url) src.set(c.url, c.title || c.url); if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const r of b.content.slice(0, 6)) if (r.url && src.size < 8 && !src.has(r.url)) src.set(r.url, r.title || r.url); }
  return { text, ran, usage: d.usage, web: d.web, sources: [...src].slice(0, 8).map(([url, title]) => ({ url, title })) };
}
async function balance(p, key) {
  let r; try { r = await fetch(p.base_url + '/user/balance', { headers: { authorization: 'Bearer ' + key, accept: 'application/json' }, signal: AbortSignal.timeout(12000) }); } catch (e) { throw lost(p, e); }
  if (!r.ok) throw fail(p, r.status, await errText(r)); const d = await r.json(), b = (d.balance_infos || []).find(x => x.currency === 'USD') || (d.balance_infos || [])[0]; return { ok: d.is_available !== false, total: b ? Number(b.total_balance) : null, currency: b ? b.currency : 'USD' };
}

// ---------- الفحص الفعلي وقت الربط: نجرب كل قدرة على الخدمة نفسها، ونضبط المحوّل حسب اللي ينجح ----------
function redPng() { const crc = b => { let c, n = -1; for (const x of b) { c = (n ^ x) & 255; for (let k = 0; k < 8; k++) c = c & 1 ? c >>> 1 ^ 0xEDB88320 : c >>> 1; n = n >>> 8 ^ c; } return (n ^ -1) >>> 0; }, ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(b.length + 8); o.writeUInt32BE(d.length, 0); b.copy(o, 4); o.writeUInt32BE(crc(b), b.length + 4); return o; }, h = Buffer.alloc(13); h.writeUInt32BE(64, 0); h.writeUInt32BE(64, 4); h[8] = 8; h[9] = 2; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', h), ch('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: 64 }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(192, Buffer.from([225, 20, 20]))]))))), ch('IEND', Buffer.alloc(0))]).toString('base64'); }
async function check(p, key, spent = () => {}) {
  const T = { name: 'save_number', description: 'يحفظ رقم للمالك', input_schema: { type: 'object', properties: { n: { type: 'integer', description: 'الرقم' } }, required: ['n'] } }, txt = d => d.content.filter(b => b.type === 'text').map(b => b.text).join(' ').trim(), t0 = Date.now(), full = { think: true, web: 'deepseek_web_search' };
  const go = async (r, caps = full) => { const d = await send(p, key, { maxTokens: 300, tag: 'test', ...r }, caps, 45000); spent(d.usage); return d; };
  const first = await go({ messages: [{ role: 'user', content: 'رد بكلمة وحدة: جاهز' }] }), ms = Date.now() - t0; // لو فشل هذا فالمفتاح أو الرصيد فيه مشكلة، والسبب يوصل المالك مباشرة
  // الباقي مع بعض، عشان الجواب يوصل الجوال خلال ثواني. نفس الترتيب دايم
  const caps = { think: true, web: 'deepseek_web_search', image: p.model !== 'deepseek-v4-pro' }, q = [{ role: 'user', content: 'احفظ الرقم 7' }], one = async (k, label, f) => { try { return { k, label, ok: !!(await f()) }; } catch (e) { if ([401, 402].includes(e.status)) throw e; return { k, label, ok: false, note: e.message, tech: e.tech }; } };
  const loop = async (r, forced) => { const d = await go({ ...r, messages: q, ...(forced ? { toolChoice: { type: 'tool', name: 'save_number' } } : {}) }), u = d.content.find(b => b.type === 'tool_use'); if (!u) return !forced && !!txt(d); if (forced && Number(u.input.n) !== 7) return false; const e = await go({ ...r, messages: [...q, { role: 'assistant', content: d.content }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: u.id, content: 'انحفظ' }] }] }); return !!txt(e); };
  const out = await Promise.all([
    one('stream', 'الكلام المباشر في المجلس', async () => { let s = ''; const d = await stream(p, key, { messages: [{ role: 'user', content: 'عد من 1 إلى 5' }], maxTokens: 100, tag: 'test' }, full, t => { s += t; }); spent(d.usage); return s.length > 4 && !d.cut; }),
    one('tool', 'استخدام أدوات السكرتير', () => loop({ tools: [T] }, true)),
    one('think', 'التفكير العميق في الشغل الصعب', () => loop({ tag: 'research', maxTokens: 4000, tools: [T] })),
    one('web', 'البحث في الإنترنت', async () => { const r = await search(p, key, 'وش آخر سعر صرف للدولار مقابل الريال السعودي؟', caps); spent(r.usage); if (r.web) caps.web = r.web; return r.text && r.ran; }),
    ...(caps.image ? [one('image', 'قراءة الصور', async () => /أحمر|حمراء|احمر|red/i.test(txt(await go({ messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: redPng() } }, { type: 'text', text: 'وش لون الصورة؟ كلمة وحدة.' }] }] }))))] : [])
  ]), good = k => (out.find(x => x.k === k) || {}).ok; caps.think = !!good('think'); if (!good('web')) caps.web = false; caps.image = !!good('image');
  return { reply: txt(first).slice(0, 80), ms, checks: out.map(({ tech, ...x }) => x), tech: out.filter(x => x.tech).map(x => `${x.k}: ${x.tech}`).join('\n'), caps, ready: out.every(x => x.ok || !['stream', 'tool'].includes(x.k)) };
}
module.exports = { send, stream, search, balance, check, costOf, bodyOf, peak, PRICE, redPng };
