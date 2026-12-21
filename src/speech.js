// تفريغ كلام المقاطع مع توقيت كل كلمة (للترجمة على الفيديو): Whisper المحلي أو Groq إذا له مفتاح
const fs = require('fs/promises'), os = require('os'), path = require('path'), crypto = require('crypto');
const ff = require('./ff'), db = require('./db');
async function transcribeFile(file, { signal, start = 0, dur = 1200 } = {}) {
  const tmp = path.join(os.tmpdir(), 'sp_' + crypto.randomBytes(6).toString('hex') + '.mp3');
  try {
    await ff.run([...(start ? ['-ss', String(start)] : []), '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-af', 'highpass=f=80,loudnorm=I=-18', '-b:a', '48k', '-t', String(dur), tmp], { signal });
    const buf = await fs.readFile(tmp), blob = new Blob([buf], { type: 'audio/mpeg' }), s = await db.getSettings().catch(() => ({})), groq = process.env.GROQ_API_KEY || s.groq_key; let d = null, err;
    if (groq) { const fd = new FormData(); fd.append('file', blob, 'a.mp3'); fd.append('model', 'whisper-large-v3-turbo'); fd.append('response_format', 'verbose_json'); fd.append('timestamp_granularities[]', 'word'); fd.append('timestamp_granularities[]', 'segment'); const r = await fetch(process.env.GROQ_STT_URL || 'https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + groq }, body: fd, signal: AbortSignal.timeout(120000) }).catch(e => { err = e; }); if (r && r.ok) d = await r.json(); }
    const base = (process.env.WHISPER_URL || '').replace(/\/$/, '');
    if (!d && base) { const fd = new FormData(); fd.append('audio_file', blob, 'a.mp3'); const r = await fetch(`${base}/asr?task=transcribe&output=json&encode=true&word_timestamps=true&vad_filter=true`, { method: 'POST', body: fd, signal: AbortSignal.timeout(900000) }).catch(e => { err = e; }); if (r && r.ok) d = JSON.parse(await r.text()); else if (r) err = new Error('Whisper HTTP ' + r.status); }
    if (!d) throw new Error(err ? 'خدمة الصوت ما ردت: ' + err.message : 'خدمة فهم الصوت غير مفعلة');
    const all = (d.words || []).map(w => ({ text: String(w.word || w.text).trim(), start: Number(w.start), end: Number(w.end) }));
    return (d.segments || []).filter(x => String(x.text || '').trim() && !((x.no_speech_prob ?? 0) > .65 && (x.avg_logprob ?? 0) < -.8)).map(x => ({ start: Number(x.start), end: Number(x.end), text: String(x.text).trim(), words: (x.words || []).length ? x.words.map(w => ({ text: String(w.word || w.text).trim(), start: Number(w.start), end: Number(w.end) })) : all.filter(w => w.start >= x.start - .05 && w.end <= x.end + .25) }));
  } finally { await fs.unlink(tmp).catch(() => {}); }
}
module.exports = { transcribeFile };
