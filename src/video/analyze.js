// تحليل المقاطع فعلياً: نفكك الفيديو لإطارات صغيرة ونقيس الإضاءة والحدة والحركة والاهتزاز والألوان، ونقسمه للقطات بدرجات جودة.
// بعدها الذكاء الاصطناعي (إذا متاح) يشوف صورة كل لقطة ويوصفها. القياسات تشتغل حتى بدونه.
const path = require('path');
const fs = require('fs/promises');
const ff = require('../ff');

const W = 160, H = 90, PX = W * H;
const TONEMAP = 'zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p';
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const std = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };
const pctl = (a, p) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * b.length))] : 0; };
const r2 = x => Math.round(x * 100) / 100;

// إزاحة الصورة بين إطارين من مجموع الأعمدة والصفوف (سريعة وكافية لكشف الاهتزاز والتحريك)
function shift(a, b, max) {
  let best = 0, bs = Infinity; const n = a.length;
  for (let d = -max; d <= max; d++) { let s = 0, c = 0; for (let i = Math.max(0, d); i < Math.min(n, n + d); i++) { s += Math.abs(a[i] - b[i - d]); c++; } s /= c; if (s < bs - 1e-9) { bs = s; best = d; } }
  return best;
}

function measure(buf) {
  const n = Math.floor(buf.length / (PX * 3)), fr = []; let prev = null;
  for (let f = 0; f < n; f++) {
    const o = f * PX * 3, y = new Float32Array(PX), hist = new Float32Array(24); let R = 0, G = 0, B = 0, L = 0, clipHi = 0;
    for (let i = 0; i < PX; i++) { const r = buf[o + i * 3], g = buf[o + i * 3 + 1], b = buf[o + i * 3 + 2]; const l = .2126 * r + .7152 * g + .0722 * b; y[i] = l; R += r; G += g; B += b; L += l; if (l > 250) clipHi++; hist[Math.min(7, l >> 5)]++; hist[8 + Math.min(7, r >> 5)]++; hist[16 + Math.min(7, b >> 5)]++; }
    const m = L / PX; let v = 0, lap = 0, lapN = 0; const cols = new Float32Array(W), rows = new Float32Array(H); let cx = 0, cy = 0, cw = 0;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const k = j * W + i, q = y[k]; v += (q - m) ** 2; cols[i] += q / H; rows[j] += q / W; if (i && j && i < W - 1 && j < H - 1) { const z = Math.abs(4 * q - y[k - 1] - y[k + 1] - y[k - W] - y[k + W]); lap += z * z; lapN++; const e = Math.max(0, z - 12); cx += e * i; cy += e * j; cw += e; } }
    const x = { m, c: Math.sqrt(v / PX), s: lap / lapN, r: R / PX, g: G / PX, b: B / PX, hi: clipHi / PX, fx: cw ? cx / cw / W : .5, fy: cw ? cy / cw / H : .5, motion: 0, hd: 0, dx: 0, dy: 0 };
    if (prev) { let d = 0, hd = 0; for (let i = 0; i < PX; i++) d += Math.abs(y[i] - prev.y[i]); for (let i = 0; i < 24; i++) hd += Math.abs(hist[i] - prev.hist[i]); x.motion = d / PX; x.hd = hd / (PX * 6); x.dx = shift(prev.cols, cols, 10); x.dy = shift(prev.rows, rows, 7); }
    fr.push(x); prev = { y, hist, cols, rows };
  }
  return fr;
}

function describeWindow(fr, a, b, fps) {
  const w = fr.slice(a, Math.max(a + 2, b)), inner = w.slice(1);
  const jerk = inner.slice(1).map((x, i) => Math.hypot(x.dx - inner[i].dx, x.dy - inner[i].dy));
  const bright = mean(w.map(x => x.m)), contrast = mean(w.map(x => x.c)), sharp = mean(w.map(x => x.s)), motion = mean(inner.map(x => x.motion)), shake = mean(jerk) * fps / 5, hi = mean(w.map(x => x.hi));
  const pdx = mean(inner.map(x => x.dx)), pdy = mean(inner.map(x => x.dy));
  const move = shake > 2.2 ? 'مهزوزة' : Math.abs(pdx) > .7 ? (pdx > 0 ? 'تحريك يمين' : 'تحريك يسار') : Math.abs(pdy) > .7 ? (pdy > 0 ? 'تحريك تحت' : 'تحريك فوق') : motion < 1 ? 'ثابتة' : 'حركة داخل المشهد';
  const issues = []; if (bright < 38) issues.push('مظلمة'); if (bright > 215 || hi > .3) issues.push('محروقة'); if (sharp < 18) issues.push('غير واضحة'); if (shake > 2.2) issues.push('مهزوزة'); if (motion < .15 && inner.length > 4) issues.push('جامدة');
  return { bright: r2(bright), contrast: r2(contrast), sharp: r2(sharp), motion: r2(motion), shake: r2(shake), move, issues, rgb: [r2(mean(w.map(x => x.r))), r2(mean(w.map(x => x.g))), r2(mean(w.map(x => x.b)))], focus: { x: r2(mean(w.map(x => x.fx))), y: r2(mean(w.map(x => x.fy))) } };
}

// درجة من 100: حدة + إضاءة متوازنة + تباين + حركة مناسبة − اهتزاز
function score(s, refSharp) {
  const sh = Math.min(1, Math.sqrt(s.sharp / Math.max(refSharp, 30))), br = 1 - Math.min(1, Math.abs(s.bright - 118) / 118) ** 1.6, co = Math.min(1, s.contrast / 48), mo = s.motion < .3 ? .35 : s.motion < 14 ? .6 + .4 * Math.min(1, s.motion / 4) : Math.max(.3, 1 - (s.motion - 14) / 30);
  return Math.max(1, Math.round(100 * (.34 * sh + .24 * br + .18 * co + .24 * mo) - Math.min(35, Math.max(0, s.shake - 1) * 11) - (s.issues.includes('محروقة') ? 12 : 0)));
}

async function analyzeVideo(file, info, outDir, prefix, { signal, onTime } = {}) {
  const caps = await ff.capabilities(), dur = info.duration;
  const fps = Math.min(5, Math.max(1, 1500 / Math.max(1, dur)));
  const vf = [info.hdr && caps.zscale ? TONEMAP : null, `fps=${fps.toFixed(3)}`, `scale=${W}:${H}:flags=area`, 'format=rgb24'].filter(Boolean).join(',');
  const { stdout } = await ff.run(['-i', file, '-an', '-vf', vf, '-f', 'rawvideo', 'pipe:1'], { capture: true, signal, onTime });
  const fr = measure(stdout); if (fr.length < 2) throw new Error('الفيديو قصير جداً أو تالف');
  // حدود المشاهد: قفزة في الألوان + الحركة أعلى بكثير من المعتاد
  const med = pctl(fr.slice(1).map(x => x.motion), .5), cuts = [0];
  for (let i = 1; i < fr.length; i++) if (fr[i].hd > .22 && fr[i].motion > Math.max(9, med * 2.5) && (i - cuts[cuts.length - 1]) / fps > .5) cuts.push(i);
  cuts.push(fr.length);
  const seg = [];
  for (let c = 0; c < cuts.length - 1; c++) {
    const a = cuts[c], b = cuts[c + 1], len = (b - a) / fps, parts = Math.max(1, Math.round(len / 3.5)), step = (b - a) / parts;
    for (let k = 0; k < parts; k++) {
      const s = Math.round(a + k * step), e = Math.round(a + (k + 1) * step); if ((e - s) / fps < .6 && seg.length) continue;
      seg.push({ i: seg.length, scene: c, start: r2(Math.min(dur, s / fps + (k === 0 && c ? .15 : 0))), end: r2(Math.min(dur, e / fps - (k === parts - 1 && c < cuts.length - 2 ? .15 : 0))), ...describeWindow(fr, s, e, fps) });
    }
  }
  const ref = pctl(seg.map(s => s.sharp), .85); seg.forEach(s => { s.score = score(s, ref); });
  // كشف اللقطات المتشابهة داخل نفس المقطع (تكرار)
  for (let i = 1; i < seg.length; i++) { const p = seg[i - 1], s = seg[i]; if (p.scene === s.scene && Math.abs(p.bright - s.bright) < 3 && p.motion < 1 && s.motion < 1) s.repeat = true; }
  const keep = seg.length > 60 ? [...seg].sort((a, b) => b.score - a.score).slice(0, 60).sort((a, b) => a.i - b.i) : seg;
  for (const s of keep) {
    if (signal && signal.aborted) throw new ff.Cancelled();
    s.thumb = `${prefix}_s${s.i}.jpg`;
    await ff.run(['-ss', String((s.start + s.end) / 2), '-i', file, '-frames:v', '1', '-vf', [info.hdr && caps.zscale ? TONEMAP : null, "scale='if(gt(iw,ih),512,-2)':'if(gt(iw,ih),-2,512)'"].filter(Boolean).join(','), '-q:v', '4', path.join(outDir, s.thumb)], { signal }).catch(e => { if (e.cancelled) throw e; s.thumb = null; });
  }
  let audio = null;
  if (info.audio) {
    const { stderr } = await ff.run(['-i', file, '-vn', '-af', 'silencedetect=n=-38dB:d=0.35,volumedetect', '-f', 'null', '-'], { signal });
    const g = k => Number((stderr.match(new RegExp(k + ': (-?[\\d.]+)')) || [])[1]);
    const st = [...stderr.matchAll(/silence_start: (-?[\d.]+)/g)].map(m => +m[1]), en = [...stderr.matchAll(/silence_end: ([\d.]+)/g)].map(m => +m[1]);
    const silences = st.map((s, i) => [r2(Math.max(0, s)), r2(en[i] || dur)]);
    audio = { mean_db: g('mean_volume'), peak_db: g('max_volume'), silences, silent_ratio: r2(silences.reduce((t, [a, b]) => t + b - a, 0) / Math.max(dur, .1)) };
  }
  return { segments: keep, scenes: cuts.length - 1, audio, avg: { bright: r2(mean(fr.map(x => x.m))), rgb: ['r', 'g', 'b'].map(k => r2(mean(fr.map(x => x[k])))) }, measured_fps: r2(fps) };
}

async function analyzeImage(file, outDir, prefix, { signal } = {}) {
  const { stdout } = await ff.run(['-i', file, '-frames:v', '1', '-vf', `scale=${W}:${H}:flags=area,format=rgb24`, '-f', 'rawvideo', 'pipe:1'], { capture: true, signal });
  const fr = measure(stdout); const s = { i: 0, scene: 0, start: 0, end: 0, ...describeWindow([...fr, ...fr], 0, 2, 1), move: 'صورة ثابتة', issues: [] };
  s.motion = 1.5; s.score = score(s, s.sharp); s.thumb = `${prefix}_s0.jpg`;
  await ff.run(['-i', file, '-frames:v', '1', '-vf', "scale='if(gt(iw,ih),512,-2)':'if(gt(iw,ih),-2,512)'", '-q:v', '4', path.join(outDir, s.thumb)], { signal });
  return { segments: [s], scenes: 1, audio: null, avg: { bright: s.bright, rgb: s.rgb } };
}

// إيقاع الموسيقى: نحسب قوة البداية (onset) كل 10ms ونلقى أقوى دورة بين 70 و170 نبضة
async function detectBeats(file, { signal } = {}) {
  const sr = 11025, hop = 110;
  const { stdout } = await ff.run(['-i', file, '-vn', '-ac', '1', '-ar', String(sr), '-t', '120', '-f', 's16le', 'pipe:1'], { capture: true, signal });
  const n = Math.floor(stdout.length / 2 / hop), en = new Float32Array(n), on = new Float32Array(n); let lp = 0;
  for (let i = 0; i < n; i++) { let e = 0; for (let k = 0; k < hop; k++) { const x = stdout.readInt16LE((i * hop + k) * 2) / 32768; lp += .12 * (x - lp); e += lp * lp * 2 + x * x * .4; } en[i] = Math.log(1e-6 + e / hop); }
  for (let i = 1; i < n; i++) on[i] = Math.max(0, en[i] - en[i - 1]);
  const m = mean(Array.from(on)); for (let i = 0; i < n; i++) on[i] = Math.max(0, on[i] - m);
  const fs_ = sr / hop; let best = { v: 0, lag: 0 };
  for (let bpm = 70; bpm <= 170; bpm += .5) { const lag = 60 / bpm * fs_; let v = 0; for (let i = 0; i < n - 4 * lag; i++) if (on[i]) for (let k = 1; k <= 4; k++) { const p = i + k * lag, j = Math.floor(p), f = p - j; v += on[i] * (on[j] * (1 - f) + (on[j + 1] || 0) * f); } v *= Math.exp(-.5 * (Math.log2(bpm / 112) / .9) ** 2); if (v > best.v) best = { v, lag, bpm }; }
  if (!best.lag) return null;
  let off = 0, bv = -1; for (let o = 0; o < best.lag; o++) { let v = 0; for (let p = o; p < n; p += best.lag) v += on[Math.round(p)] || 0; if (v > bv) { bv = v; off = o; } }
  return { bpm: r2(best.bpm), offset: r2(off / fs_) };
}

module.exports = { analyzeVideo, analyzeImage, detectBeats, TONEMAP, mean };
