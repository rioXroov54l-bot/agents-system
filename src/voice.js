// تحويل الرسائل الصوتية لنص: Groq أو OpenAI (إذا فيه مفتاح) وإلا Whisper على نفس السيرفر
const db = require('./db');

const ext = mime => /ogg|opus/.test(mime) ? 'ogg' : /mpeg|mp3/.test(mime) ? 'mp3' : /mp4|m4a|aac/.test(mime) ? 'm4a' : /wav/.test(mime) ? 'wav' : /webm/.test(mime) ? 'webm' : 'ogg';

async function cloud(url, key, model, buf, mime, prompt) {
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: mime || 'audio/ogg' }), 'voice.' + ext(mime));
  fd.append('model', model);
  fd.append('language', 'ar');
  fd.append('response_format', 'json');
  fd.append('prompt', prompt || 'محادثة باللهجة السعودية: مواعيد، تذكير، رسائل، حجوزات، فلوس.');
  const r = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + key }, body: fd, signal: AbortSignal.timeout(60000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d.error && d.error.message) || 'HTTP ' + r.status);
  return d.text || '';
}

async function local(buf, mime, prompt) {
  const base = (process.env.WHISPER_URL || '').replace(/\/$/, '');
  if (!base) throw new Error('خدمة الصوت غير مفعلة');
  const fd = new FormData();
  fd.append('audio_file', new Blob([buf], { type: mime || 'audio/ogg' }), 'voice.' + ext(mime));
  const r = await fetch(`${base}/asr?task=transcribe&language=ar&output=json&encode=true&vad_filter=true${prompt ? '&initial_prompt=' + encodeURIComponent(prompt) : ''}`, { method: 'POST', body: fd, signal: AbortSignal.timeout(180000) })
    .catch(e => { throw new Error(/fetch failed|ENOTFOUND|ECONNREFUSED|EAI_AGAIN/i.test(String(e.cause && e.cause.code || e.message)) || /fetch failed/.test(e.message) ? 'خدمة الصوت لسا تتجهز على السيرفر (أول مرة تاخذ شوي)' : e.message); });
  if (r.status === 503 || r.status === 502) throw new Error('خدمة الصوت لسا تتجهز');
  if (!r.ok) throw new Error('Whisper HTTP ' + r.status);
  const t = await r.text();
  try { return JSON.parse(t).text || ''; } catch (_) { return t; }
}

// يرجع النص المكتوب من الصوت
const transcribe = async (b, mime, o) => (await transcribeX(b, mime, o)).text;
// مع درجة الوضوح (lp): قريب من الصفر = واضح
async function transcribeX(base64, mime = 'audio/ogg', { prompt, hot } = {}) {
  const buf = Buffer.from(base64, 'base64');
  if (buf.length > 24e6) throw new Error('الرسالة الصوتية طويلة جداً');
  const s = await db.getSettings().catch(() => ({}));
  const groq = process.env.GROQ_API_KEY || s.groq_key, openai = process.env.OPENAI_API_KEY || s.openai_key;
  const E = require('./ears'), tries = [];
  if (E.on() && (await E.status()).ok) { try { const d = await E.hear(buf, { hot }); return { text: String(d.text || '').trim(), lp: d.lp, ms: d.ms, by: 'ears' }; } catch (e) { console.error('ears', e.message); } }
  if (groq) tries.push(() => cloud(process.env.GROQ_STT_URL || 'https://api.groq.com/openai/v1/audio/transcriptions', groq, 'whisper-large-v3-turbo', buf, mime, prompt));
  if (openai) tries.push(() => cloud(process.env.OPENAI_STT_URL || 'https://api.openai.com/v1/audio/transcriptions', openai, 'whisper-1', buf, mime, prompt));
  if (process.env.WHISPER_URL) tries.push(() => local(buf, mime, prompt));
  if (!tries.length) throw new Error('فهم الصوت غير مفعل');
  let last;
  for (const t of tries) {
    try { const text = String(await t()).trim(); if (text) return { text, by: 'whisper' }; } catch (e) { last = e; console.error('stt', e.message); }
  }
  throw last || new Error('ما قدرت أفهم الصوت');
}

// هل خدمة Whisper على السيرفر جاهزة؟
async function localReady() {
  const base = (process.env.WHISPER_URL || '').replace(/\/$/, '');
  if (!base) return false;
  try { const r = await fetch(base + '/docs', { signal: AbortSignal.timeout(3000) }); return r.ok; } catch (_) { return false; }
}
const enabled = async () => !!(process.env.EARS_URL || process.env.WHISPER_URL || process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY || (await db.getSettings().catch(() => ({}))).groq_key);

module.exports = { transcribe, transcribeX, enabled, localReady };
