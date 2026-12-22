// فهم كلام المالك على جهازه (خدمة ears: Cohere Transcribe 2.0 Nano): الصوت ما يطلع من الجهاز. لو ما جهزت نرجع لـ Whisper.
const URLB = (process.env.EARS_URL || '').replace(/\/$/, ''); let last = { at: 0, v: null };
async function status() { if (!URLB) return { ok: false, off: true, stage: 'غير مفعّلة' }; if (Date.now() - last.at < 3000) return last.v; let v; try { v = await (await fetch(URLB + '/', { signal: AbortSignal.timeout(2500) })).json(); } catch (_) { v = { ok: false, down: true, stage: 'ما ترد' }; } last = { at: Date.now(), v }; return v; }
const is16k = b => b.length > 44 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 12, 16) === 'fmt ' && b.readUInt16LE(20) === 1 && b.readUInt16LE(22) === 1 && b.readUInt32LE(24) === 16000 && b.readUInt16LE(34) === 16;
async function hear(buf, { hot = [] } = {}) {
  const w = is16k(buf) ? buf : (await require('./ff').run(['-i', 'pipe:0', '-vn', '-ac', '1', '-ar', '16000', '-af', 'highpass=f=70', '-c:a', 'pcm_s16le', '-f', 'wav', 'pipe:1'], { capture: true, stdin: buf })).stdout; let r;
  try { r = await fetch(`${URLB}/stt?hot=${encodeURIComponent(hot.filter(Boolean).join(','))}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: w, signal: AbortSignal.timeout(120000) }); } catch (_) { throw new Error('خدمة فهم الكلام ما ترد'); }
  const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'ما فهمت الصوت'); return d;
}
module.exports = { status, hear, on: () => !!URLB };
