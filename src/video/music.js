// موسيقى خلفية أصلية نولّدها بنفسنا (بدون حقوق لأحد): طبقات نغمة + باص + إيقاع حسب المزاج، ومؤثرات انتقال.
// هي خلفية نظيفة تمشي على إيقاع القطع؛ لو المالك عنده موسيقى مرخصة يرفعها وتُستخدم بدالها.
const fs = require('fs');
const SR = 44100;
const MOODS = {
  luxury:   { bpm: 84,  root: 45, prog: [[0, 3, 7, 10], [-4, 0, 3, 7], [-7, -4, 0, 5], [-2, 2, 5, 10]], pad: .5, bass: .5, kick: .55, hat: .14, clap: .12, arp: .16, four: false },
  energetic:{ bpm: 124, root: 45, prog: [[0, 3, 7], [-4, 0, 3], [3, 7, 10], [-2, 2, 5]], pad: .28, bass: .6, kick: .9, hat: .32, clap: .4, arp: .3, four: true },
  suspense: { bpm: 72,  root: 38, prog: [[0, 3, 6], [0, 3, 7], [1, 5, 8], [0, 3, 6]], pad: .6, bass: .7, kick: .5, hat: .05, clap: 0, arp: .12, four: false },
  emotional:{ bpm: 76,  root: 48, prog: [[0, 4, 7, 11], [-3, 0, 4, 7], [-7, -3, 0, 4], [-5, -1, 2, 7]], pad: .55, bass: .35, kick: .18, hat: .03, clap: 0, arp: .34, four: false },
  minimal:  { bpm: 96,  root: 48, prog: [[0, 7, 12], [0, 7, 12], [-4, 3, 8], [-4, 3, 8]], pad: .25, bass: .35, kick: .5, hat: .16, clap: .16, arp: .22, four: true },
  lifestyle:{ bpm: 104, root: 48, prog: [[0, 4, 7, 9], [-3, 0, 4, 7], [-7, -3, 0, 2], [-5, -1, 2, 5]], pad: .35, bass: .45, kick: .6, hat: .24, clap: .28, arp: .28, four: true },
  winter:   { bpm: 80,  root: 50, prog: [[0, 3, 7, 14], [-4, 0, 3, 8], [-9, -5, -2, 3], [-2, 2, 5, 9]], pad: .55, bass: .32, kick: .25, hat: .08, clap: 0, arp: .36, four: false },
  documentary:{ bpm: 88, root: 43, prog: [[0, 3, 7], [-2, 2, 5], [-4, 0, 3], [-5, -1, 2]], pad: .5, bass: .4, kick: .3, hat: .1, clap: .05, arp: .24, four: false }
};
const hz = m => 440 * 2 ** ((m - 69) / 12);
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 4294967296) * 2 - 1; }; }
function wav(L, R, file) {
  let pk = 0; for (let i = 0; i < L.length; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i])); const g = pk ? .84 / pk : 1, b = Buffer.alloc(44 + L.length * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + L.length * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(L.length * 4, 40);
  for (let i = 0; i < L.length; i++) { b.writeInt16LE(Math.max(-1, Math.min(1, Math.tanh(L[i] * g * 1.15))) * 32000 | 0, 44 + i * 4); b.writeInt16LE(Math.max(-1, Math.min(1, Math.tanh(R[i] * g * 1.15))) * 32000 | 0, 46 + i * 4); }
  fs.writeFileSync(file, b);
}
function generate(file, { mood = 'luxury', duration = 20, bpm } = {}) {
  const M = MOODS[mood] || MOODS.luxury, B = bpm || M.bpm, n = Math.ceil((duration + 1.5) * SR), L = new Float32Array(n), R = new Float32Array(n), beat = 60 / B, bar = beat * 4, rnd = rng(7 + mood.length * 131);
  const bars = Math.ceil(n / SR / bar), drop = Math.min(2, Math.max(1, Math.floor(bars * .18))); // دخول هادئ ثم يفتح الإيقاع
  const put = (t, len, fn) => { const a = Math.max(0, t * SR | 0), e = Math.min(n, a + len * SR | 0); for (let i = a; i < e; i++) { const [l, r] = fn((i - a) / SR, len); L[i] += l; R[i] += r; } };
  for (let b = 0; b < bars; b++) {
    const t0 = b * bar, ch = M.prog[b % M.prog.length], full = b >= drop || bars <= 3;
    for (const [k, note] of ch.entries()) { const f = hz(M.root + 12 + note), pan = .5 + (k / Math.max(1, ch.length - 1) - .5) * .6; put(t0, bar * 1.12, (t, len) => { const env = Math.min(1, t / .7) * Math.min(1, (len - t) / .8), c = 1 + .3 * Math.sin(t * .9 + b); let s = 0; for (const [h, a, d] of [[1, 1, 1], [1, .7, 1.004], [2, .28 * c, .998], [3, .12 * c, 1.002]]) s += a * Math.sin(6.28318 * f * h * d * t); s *= env * M.pad * .1; return [s * (1 - pan), s * pan]; }); }
    const bf = hz(M.root + ch[0] - (ch[0] > 5 ? 12 : 0));
    for (const st of full ? (M.four ? [0, 1.5, 2, 3.5] : [0, 2.5]) : [0]) put(t0 + st * beat, beat * 1.3, (t, len) => { const s = (Math.sin(6.28318 * bf * t) + .35 * Math.sin(6.28318 * bf * 2 * t)) * Math.min(1, t / .01) * Math.exp(-t * 2.2) * Math.min(1, (len - t) / .05) * M.bass * .42; return [s, s]; });
    for (let s16 = 0; s16 < 8; s16++) if (full || s16 % 2 === 0) { const f = hz(M.root + 24 + ch[(s16 * 3 + b) % ch.length] + (s16 % 5 === 4 ? 12 : 0)), p = s16 % 2 ? .3 : .7; put(t0 + s16 * beat / 2, 1.1, t => { const s = Math.sin(6.28318 * f * t + 1.4 * Math.exp(-t * 9) * Math.sin(6.28318 * f * 2 * t)) * Math.min(1, t / .004) * Math.exp(-t * 4.2) * M.arp * .24; return [s * p, s * (1 - p)]; }); }
    if (!full) continue;
    for (const k of M.four ? [0, 1, 2, 3] : [0, 2]) put(t0 + k * beat, .42, t => { const s = Math.sin(6.28318 * (46 * t + 9 * (1 - Math.exp(-t * 26)))) * Math.exp(-t * 8.5) * M.kick * .85; return [s, s]; });
    if (M.clap) for (const k of [1, 3]) { let l = 0; put(t0 + k * beat, .2, t => { const w = rnd(); l += .45 * (w - l); const s = (w - l) * Math.exp(-t * 26) * M.clap * .5; return [s * .9, s]; }); }
    if (M.hat) for (let k = 0; k < 8; k++) { let l = 0; put(t0 + (k + (M.four ? 0 : .5)) * beat / 2, .07, t => { const w = rnd(); l += .8 * (w - l); const s = (w - l) * Math.exp(-t * 70) * M.hat * (k % 2 ? 1 : .55); return [s, s * .85]; }); }
  }
  const D = beat * .75 * SR | 0; for (let i = D; i < n; i++) { const l = L[i - D], r = R[i - D]; L[i] += r * .2; R[i] += l * .2; }
  wav(L, R, file); return { bpm: B, offset: 0, mood };
}
// مؤثر انتقال (whoosh) وضربة خفيفة للنهاية
function sfx(file, type = 'whoosh') {
  const len = type === 'impact' ? 1.6 : .7, n = len * SR | 0, L = new Float32Array(n), R = new Float32Array(n), rnd = rng(99); let a = 0, b = 0;
  for (let i = 0; i < n; i++) { const t = i / SR, u = t / len; if (type === 'impact') { const s = Math.sin(6.28318 * (38 * t + 7 * (1 - Math.exp(-t * 18)))) * Math.exp(-t * 3.4) + rnd() * .12 * Math.exp(-t * 14); L[i] = R[i] = s; continue; } const w = rnd(), k = .02 + .35 * Math.sin(Math.PI * u) ** 2; a += k * (w - a); b += k * .35 * (a - b); const s = (a - b) * Math.sin(Math.PI * u) ** 1.6; L[i] = s * (1 - u * .7); R[i] = s * (.3 + u * .7); }
  wav(L, R, file);
}
module.exports = { generate, sfx, MOODS };
