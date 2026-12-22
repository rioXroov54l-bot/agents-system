// أصوات المدراء على جهاز المالك نفسه: Supertonic 3 (31 لغة، منها العربي) عبر sherpa-onnx. مجاني وبدون نت بعد أول تنزيل، ولا يطلع النص من الجهاز.
// يشتغل داخل صورة موجودة أصلاً (playwright) بدون بناء. أول تشغيل ينزّل المحرك والنموذج (حوالي 170 ميجا) في فوليوم خاص، ولو انقطع يعيد لحاله.
const http = require('http'), https = require('https'), fs = require('fs'), path = require('path'), crypto = require('crypto'), { spawn, spawnSync } = require('child_process');
const DIR = process.env.VOICE_DIR || '/models', PORT = Number(process.env.PORT) || 9100, ENG = 'sherpa-onnx-node@2.0.4', BZ = 'unbzip2-stream@1.4.3', NAME = 'sherpa-onnx-supertonic-3-tts-int8-2026-05-11';
const URLS = (process.env.VOICE_MODEL_URL || 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/' + NAME + '.tar.bz2').split(','), MB = 128774318;
// بصمة كل ملف: ما نشغّل نموذج ناقص أو متغير
const SHA = {
  'duration_predictor.int8.onnx': 'c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db',
  'text_encoder.int8.onnx': 'c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff',
  'vector_estimator.int8.onnx': '20cd86fa5c6effedfda0e7cffe5b0569ca401c440a0c3a1d72bf39286c0db3fd',
  'vocoder.int8.onnx': 'e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152',
  'tts.json': '42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09',
  'unicode_indexer.bin': '8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30',
  'voice.bin': '67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8',
};
const st = { ok: false, stage: 'يبدأ', pct: 0, err: '', rtf: 0, steps: 8 }, MD = path.join(DIR, NAME), sleep = ms => new Promise(r => setTimeout(r, ms));
let T = null, sherpa = null;
const sha = f => new Promise((ok, no) => { const h = crypto.createHash('sha256'); fs.createReadStream(f).on('data', d => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', no); });
async function good() { for (const [f, h] of Object.entries(SHA)) { try { if (await sha(path.join(MD, f)) !== h) return false; } catch (_) { return false; } } return true; }
const get = (u, headers, n = 0) => new Promise((ok, no) => { const r = (u.startsWith('http:') ? http : https).get(u, { headers: { 'user-agent': 'sakrtir', ...headers } }, x => { if ([301, 302, 303, 307, 308].includes(x.statusCode) && n < 6) { x.resume(); return ok(get(new URL(x.headers.location, u).href, headers, n + 1)); } ok(x); }); r.setTimeout(45000, () => r.destroy(new Error('انقطع التنزيل'))); r.on('error', no); });
// يكمل من وين وقف لو انقطع النت
async function pull(u, f) {
  let at = 0; try { at = fs.statSync(f).size; } catch (_) {} if (at >= MB) return; const x = await get(u, at ? { range: `bytes=${at}-` } : {}); if (at && x.statusCode === 200) { at = 0; } else if (![200, 206].includes(x.statusCode)) { x.resume(); if (x.statusCode === 416) fs.rmSync(f, { force: true }); throw new Error('التنزيل رد ' + x.statusCode); }
  const w = fs.createWriteStream(f, { flags: at ? 'a' : 'w' }); await new Promise((ok, no) => { x.on('data', d => { at += d.length; st.pct = Math.min(99, Math.round(at / MB * 100)); }); x.on('error', no); x.on('aborted', () => no(new Error('انقطع التنزيل'))); w.on('error', no); w.on('finish', ok); x.pipe(w); }); if (at < MB) throw new Error('التنزيل ناقص');
}
function engine() {
  const req = n => require(path.join(DIR, 'node_modules', n)); const have = () => { try { return JSON.parse(fs.readFileSync(path.join(DIR, 'node_modules/sherpa-onnx-node/package.json'))).version === ENG.split('@')[1] && fs.existsSync(path.join(DIR, 'node_modules/unbzip2-stream')); } catch (_) { return false; } };
  if (!have()) { st.stage = 'ينزّل المحرك'; const r = spawnSync('npm', ['i', '--prefix', DIR, '--no-audit', '--no-fund', '--ignore-scripts', ENG, BZ], { encoding: 'utf8', timeout: 6e5 }); if (!have()) throw new Error('ما نزل المحرك: ' + String(r.stderr || r.error || '').slice(-160)); } return req;
}
async function prepare() {
  fs.mkdirSync(DIR, { recursive: true }); const req = engine(); if (!(await good())) {
    const f = path.join(DIR, 'model.tar.bz2'); st.stage = 'ينزّل الأصوات'; let last; for (const u of URLS) { try { await pull(u, f); last = null; break; } catch (e) { last = e; } } if (last) throw last; st.stage = 'يفك الملفات'; fs.rmSync(MD, { recursive: true, force: true });
    await new Promise((ok, no) => { const t = spawn('tar', ['x', '-C', DIR], { stdio: ['pipe', 'inherit', 'inherit'] }); t.on('error', no); t.on('exit', c => c ? no(new Error('tar ' + c)) : ok()); t.stdin.on('error', () => {}); fs.createReadStream(f).pipe(req('unbzip2-stream')()).on('error', no).pipe(t.stdin); }); fs.rmSync(f, { force: true }); if (!(await good())) throw new Error('بصمة الملفات ما تطابق');
  }
  st.stage = 'يحمّل الأصوات'; sherpa = req('sherpa-onnx-node'); const p = n => path.join(MD, n); T = await sherpa.OfflineTts.createAsync({ model: { supertonic: { durationPredictor: p('duration_predictor.int8.onnx'), textEncoder: p('text_encoder.int8.onnx'), vectorEstimator: p('vector_estimator.int8.onnx'), vocoder: p('vocoder.int8.onnx'), ttsJson: p('tts.json'), unicodeIndexer: p('unicode_indexer.bin'), voiceStyle: p('voice.bin') }, numThreads: Math.max(2, Math.min(6, Math.floor(require('os').cpus().length / 2))), provider: 'cpu', debug: false }, maxNumSentences: 1 });
  // تسخين وقياس: جهاز سريع = جودة أعلى، وجهاز بطيء = خطوات أقل عشان ما يتأخر الرد
  await make('حياك الله.', 6, 1, 5); const a = Date.now(), x = await make('المجلس جاهز، ونبدأ على بركة الله متى ما تبي.', 6, 1, 8); st.rtf = (Date.now() - a) / 1000 / (x.samples.length / x.sampleRate); st.steps = st.rtf < .3 ? 8 : st.rtf < .55 ? 6 : 5; st.ok = true; st.stage = 'جاهز'; st.err = ''; console.log('voice ready', st.rtf.toFixed(2), st.steps);
}
const make = (text, sid, speed, steps) => T.generateAsync({ text, enableExternalBuffer: false, generationConfig: new sherpa.GenerationConfig({ sid, speed, numSteps: steps || st.steps, silenceScale: .2, extra: { lang: 'ar' } }) });
// صوت 16 بت بمستوى موحد: كل المدراء بنفس العلو
function wav(x) { const s = x.samples, n = s.length, b = Buffer.alloc(44 + n * 2); let e = 0, k = 0, pk = 0; for (let i = 0; i < n; i++) { const v = Math.abs(s[i]); if (v > pk) pk = v; if (v > .02) { e += v * v; k++; } } const g = k ? Math.min(.14 / Math.sqrt(e / k), .97 / pk, 6) : 1; b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(x.sampleRate, 24); b.writeUInt32LE(x.sampleRate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(s[i] * g * 32767))), 44 + i * 2); return b; }
let q = Promise.resolve(); http.createServer((r, w) => {
  const j = (c, o) => { w.writeHead(c, { 'content-type': 'application/json' }); w.end(JSON.stringify(o)); }; if (r.method === 'GET') return j(200, st); if (r.url !== '/tts' || r.method !== 'POST') return j(404, {}); let b = ''; r.on('data', d => { b += d; if (b.length > 2e4) r.destroy(); }); r.on('end', () => { let o; try { o = JSON.parse(b); } catch (_) { return j(400, { error: 'طلب غير مفهوم' }); } if (!st.ok) return j(503, { error: st.stage, ...st }); const text = String(o.text || '').slice(0, 900), sid = Math.max(0, Math.min(9, Number(o.sid) || 0)), sp = Math.max(.7, Math.min(1.6, Number(o.speed) || 1)); if (!text.trim()) return j(400, { error: 'نص فاضي' });
    q = q.then(async () => { if (w.destroyed || r.socket.destroyed) return; const x = wav(await make(text, sid, sp)); w.writeHead(200, { 'content-type': 'audio/wav', 'content-length': x.length }); w.end(x); }).catch(e => { console.error('tts', e.message); if (!w.headersSent) j(500, { error: 'ما طلع الصوت' }); }); });
}).listen(PORT, () => console.log('voice on', PORT));
// لو تحدث البرنامج في agents يعيد تشغيل نفسه بالنسخة الجديدة
if (process.env.SELF_URL) { const me = fs.readFileSync(__filename, 'utf8'); setInterval(async () => { try { const r = await fetch(process.env.SELF_URL, { signal: AbortSignal.timeout(8000) }), t = r.ok && await r.text(); if (t && t.includes('sherpa-onnx') && t !== me) { console.log('نسخة جديدة'); process.exit(0); } } catch (_) {} }, 60000); }
(async () => { for (let n = 0; ; n++) { try { return await prepare(); } catch (e) { st.err = String(e.message).slice(0, 200); console.error('voice', st.err); await sleep(Math.min(3e5, 5000 * 2 ** Math.min(n, 6))); } } })();
