// قياس عرض النص العربي بالضبط من ملف الخط نفسه (مع وصل الحروف)، عشان النص ينقسم ويتوسط ويحجز مكانه بدون تخمين
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '..', '..', 'assets', 'fonts'), cache = {};
function load(file) {
  if (cache[file]) return cache[file]; const b = fs.readFileSync(path.join(DIR, file)), T = {}; for (let i = 0; i < b.readUInt16BE(4); i++) { const o = 12 + i * 16; T[b.toString('latin1', o, o + 4)] = b.readUInt32BE(o + 8); }
  const upm = b.readUInt16BE(T.head + 18), nH = b.readUInt16BE(T.hhea + 34), asc = b.readUInt16BE(T['OS/2'] + 74), desc = b.readUInt16BE(T['OS/2'] + 76), map = new Map(), n = b.readUInt16BE(T.cmap + 2);
  for (let i = 0; i < n; i++) { const s = T.cmap + b.readUInt32BE(T.cmap + 4 + i * 8 + 4), f = b.readUInt16BE(s); if (f === 12) { const g = b.readUInt32BE(s + 12); for (let k = 0; k < g; k++) { const o = s + 16 + k * 12, a = b.readUInt32BE(o), z = b.readUInt32BE(o + 4), gl = b.readUInt32BE(o + 8); for (let c = a; c <= z && c - a < 70000; c++) map.set(c, gl + c - a); } } else if (f === 4) { const sc = b.readUInt16BE(s + 6) / 2; for (let k = 0; k < sc; k++) { const e = b.readUInt16BE(s + 14 + k * 2), a = b.readUInt16BE(s + 16 + sc * 2 + k * 2), d = b.readInt16BE(s + 16 + sc * 4 + k * 2), ro = s + 16 + sc * 6 + k * 2, r = b.readUInt16BE(ro); for (let c = a; c <= e && c < 0xffff; c++) { let g = r ? b.readUInt16BE(ro + r + (c - a) * 2) : c; if (g || !r) g = (g + d) & 0xffff; if (!map.has(c)) map.set(c, g); } } } }
  const adv = g => b.readUInt16BE(T.hmtx + Math.min(g, nH - 1) * 4); return cache[file] = { upm, em: upm / (asc + desc), w: c => map.has(c) ? adv(map.get(c)) : adv(0) };
}
// أشكال الحروف حسب موقعها: [منفصل، نهائي، أولي، وسطي]، واللي بدون أولي ما يوصل باللي بعده
const F = {}; { const two = [0x622, 0x623, 0x624, 0x625, 0x627, 0x629, 0x62F, 0x630, 0x631, 0x632, 0x648, 0x649]; let p = 0xFE80; for (let c = 0x621; c <= 0x64A; c++) { if (c >= 0x63B && c <= 0x640) continue; if (c === 0x621) { F[c] = [p]; p += 1; } else if (two.includes(c)) { F[c] = [p, p + 1]; p += 2; } else { F[c] = [p, p + 1, p + 2, p + 3]; p += 4; } } }
const mark = c => c >= 0x64B && c <= 0x652 || c === 0x670, joins = c => F[c] && F[c].length === 4 || c === 0x640;
/** عرض السطر بالبكسل لحجم خط بمقياس ASS (يشمل ارتفاع السطر) */
function width(text, size, bold = true) {
  const f = load(bold ? 'IBMPlexSansArabic-Bold.ttf' : 'IBMPlexSansArabic-Regular.ttf'), cs = [...String(text)].map(c => c.codePointAt(0)).filter(c => !mark(c)); let s = 0;
  for (let i = 0; i < cs.length; i++) { const c = cs[i], prev = i && joins(cs[i - 1]) && (F[c] && F[c].length > 1 || c === 0x640), next = joins(c) && i < cs.length - 1 && (F[cs[i + 1]] && cs[i + 1] !== 0x621 || cs[i + 1] === 0x640); if (c === 0x644 && [0x622, 0x623, 0x625, 0x627].includes(cs[i + 1])) { const k = { 0x622: 0xFEF5, 0x623: 0xFEF7, 0x625: 0xFEF9, 0x627: 0xFEFB }[cs[i + 1]] + (prev ? 1 : 0); s += f.w(k); i++; continue; } const q = F[c]; s += f.w(q ? q[prev ? next ? 3 : 1 : next ? 2 : 0] || q[0] : c); }
  return s / f.upm * size * f.em;
}
/** يقسم النص لأسطر حسب العرض، ويوازنها، ويصغر الخط لو لزم. يرجع { lines, size } */
function lay(text, size, bold, maxW, maxLines = 3) {
  const words = String(text).split('\n').map(l => l.trim().split(/\s+/).filter(Boolean)).filter(l => l.length), wrap = (sz, W) => words.flatMap(ws => { const out = []; let cur = ''; for (const w of ws) { const t = cur ? cur + ' ' + w : w; if (cur && width(t, sz, bold) > W) { out.push(cur); cur = w; } else cur = t; } out.push(cur); return out; }); let sz = size, L = wrap(sz, maxW);
  for (let i = 0; i < 24 && (L.length > maxLines || L.some(l => width(l, sz, bold) > maxW)); i++) { sz *= .95; L = wrap(sz, maxW); } if (L.length > 1 && L.length <= 3 && words.length === 1) { let lo = maxW * .35, hi = maxW; for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2, t = wrap(sz, m); if (t.length > L.length || t.some(l => width(l, sz, bold) > m)) lo = m; else hi = m; } L = wrap(sz, hi); } return { lines: L, size: Math.round(sz) };
}
module.exports = { width, lay };
