// النصوص والترجمة: نبني ملف ASS بخط عربي حقيقي (تشكيل واتجاه صحيح) وحركات ناعمة، ومناطق آمنة لواجهات تيك توك وإنستغرام
const { avgSpeed } = require('./plan');
const ts = t => { const c = Math.max(0, Math.round(t * 100)); return `${Math.floor(c / 360000)}:${String(Math.floor(c / 6000) % 60).padStart(2, '0')}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`; };
const col = (hex, a = 0) => `&H${a.toString(16).padStart(2, '0').toUpperCase()}${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`.toUpperCase().replace('&H', '&H');
const clean = s => String(s).replace(/[{}\\]/g, '').replace(/\r?\n/g, '\\N');
const AR = /[\u0600-\u06FF]/;
const RLE = s => s.split('\\N').map(l => AR.test(l) ? '\u202B' + l + '\u202C' : l).join('\\N');
function wrap(text, max) { return String(text).split(/\n/).map(line => { const w = line.split(/\s+/); const out = []; let cur = ''; for (const x of w) { if ((cur + ' ' + x).trim().length > max && cur) { out.push(cur); cur = x; } else cur = (cur + ' ' + x).trim(); } if (cur) out.push(cur); if (out.length === 2 && out[1].split(' ').length === 1 && out[0].split(' ').length > 2) { const p = out[0].split(' '); out[1] = p.pop() + ' ' + out[1]; out[0] = p.join(' '); } return out.join('\n'); }).join('\n'); }

function buildAss(plan, W, H, { text = true, captions = true } = {}) {
  const u = Math.min(W, H) / 1080, vertical = H > W, safeTop = Math.round(H * (vertical ? .14 : .09)), safeBot = Math.round(H * (vertical ? .2 : .1)), mx = Math.round(W * .08), ev = [];
  const st = (n, font, size, bold, o = {}) => `Style: ${n},${font},${Math.round(size * u)},${o.color || '&H00FFFFFF'},&H00FFFFFF,${o.outline || '&H64000000'},${o.back || '&H78000000'},${bold ? -1 : 0},0,0,0,100,100,${o.sp || 0},0,${o.bs || 1},${(o.ol ?? 0) * u},${(o.sh ?? 0) * u},5,${mx},${mx},0,-1`;
  const F = 'IBM Plex Sans Arabic', styles = [st('elegant', F, 108, 0, { ol: 0, sh: 0 }), st('bold', F, 146, 1, { ol: 5, sh: 0, outline: '&H00101010' }), st('clean', F, 92, 1, { ol: 0, sh: 0 }), st('lower', F, 70, 1, { bs: 3, ol: 16, outline: '&H50141008' }), st('kinetic', F, 210, 1, { ol: 3, sh: 3 }), st('cta', F, 80, 1, { bs: 3, ol: 20, outline: '&H00FFFFFF', color: '&H00141414' }), st('caption', F, 96, 1, { ol: 6, outline: '&H00121212' }), st('otitle', F, 150, 1, { ol: 0, sh: 2 }), st('osub', F, 72, 0, { ol: 0, sh: 1 })];
  const add = (s, e, style, x, y, tags, t) => ev.push(`Dialogue: 0,${ts(s)},${ts(e)},${style},,0,0,0,,{\\pos(${Math.round(x)},${Math.round(y)})${tags}}${t}`);
  if (text) {
    for (const t of plan.texts) {
      const c = t.color ? `\\1c${col(t.color).replace('&H00', '&H')}&` : '', y = t.pos === 'top' ? safeTop + 60 * u : t.pos === 'center' ? H / 2 : H - safeBot - 60 * u, max = { bold: vertical ? 15 : 30, kinetic: vertical ? 10 : 20, elegant: vertical ? 21 : 42, clean: vertical ? 22 : 44, lower: vertical ? 27 : 50, cta: 26 }[t.style], body = RLE(clean(wrap(t.text, max)));
      if (t.style === 'kinetic') { const ws = t.text.split(/\s+/), d = Math.max(.28, (t.end - t.start) / ws.length); ws.forEach((w, i) => add(t.start + i * d, Math.min(t.end, t.start + (i + 1) * d), 'kinetic', W / 2, y, `${c}\\fscx72\\fscy72\\t(0,130,0.6,\\fscx104\\fscy104)\\t(130,220,\\fscx100\\fscy100)`, RLE(clean(w)))); continue; }
      const anim = { elegant: `\\fad(520,420)\\blur6\\t(0,520,\\blur0.4)\\fscx94\\fscy94\\t(0,${Math.round((t.end - t.start) * 1000)},\\fscx101\\fscy101)`, bold: '\\fad(60,120)\\fscx60\\fscy60\\t(0,150,0.5,\\fscx106\\fscy106)\\t(150,250,\\fscx100\\fscy100)', clean: '\\fad(260,240)\\blur3\\t(0,260,\\blur0.3)', lower: '\\fad(240,220)', cta: '\\fad(200,200)\\fscx85\\fscy85\\t(0,260,0.5,\\fscx100\\fscy100)' }[t.style];
      if (/^(elegant|clean)$/.test(t.style)) ev.push(`Dialogue: 0,${ts(t.start)},${ts(t.end)},${t.style},,0,0,0,,{\\pos(${Math.round(W / 2)},${Math.round(y)})\\1c&H000000&\\3c&H000000&\\bord${Math.round(9 * u)}\\blur${Math.round(20 * u)}\\1a&H50&\\3a&H70&\\fad(420,380)}${body}`); // ظل ناعم يخلي النص مقروء على أي خلفية
      add(t.start, t.end, t.style, W / 2, y, c + anim, body);
    }
    if (plan.outro) { const o = plan.outro, s = plan.duration - o.dur + .25, e = plan.duration, base = o.logo ? H * .56 : H * .45; if (o.title) add(s, e, 'otitle', W / 2, base, '\\fad(450,250)\\blur5\\t(0,450,\\blur0.3)', RLE(clean(wrap(o.title, vertical ? 14 : 28)))); if (o.subtitle) add(s + .25, e, 'osub', W / 2, base + 125 * u, '\\fad(450,250)\\1a&H22&', RLE(clean(wrap(o.subtitle, vertical ? 28 : 52)))); if (o.cta) add(s + .5, e, 'cta', W / 2, base + 265 * u, '\\fad(300,250)', RLE(clean(o.cta))); }
  }
  const lines = captions && plan.captions ? plan.captions.lines || [] : [];
  for (const l of lines) {
    const y = H - safeBot - 40 * u, words = (l.words || []).filter(w => w.text);
    if (plan.captions.style === 'highlight' && words.length > 1) { // الكلمة المنطوقة تتلون لحظتها
      words.forEach((w, i) => { const s = i === 0 ? l.start : w.start, e = i === words.length - 1 ? l.end : words[i + 1].start; if (e - s < .02) return; const t = words.map((x, k) => k === i ? `{\\1c&H4FC8FF&}${clean(x.text)}{\\1c&HFFFFFF&}` : clean(x.text)).join(' '); add(s, e, 'caption', W / 2, y, '', AR.test(l.text) ? '\u202B' + t + '\u202C' : t); });
    } else add(l.start, l.end, 'caption', W / 2, y, '\\fad(80,80)', RLE(clean(wrap(l.text, vertical ? 20 : 40))));
  }
  if (!ev.length) return null;
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nWrapStyle: 2\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n${styles.join('\n')}\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${ev.join('\n')}\n`;
}

// ينقل كلام المقاطع (وقت المصدر) لوقت الفيديو النهائي حسب اللقطات المستخدمة، ويقسمه لأسطر قصيرة
function captionLines(plan, assets) {
  const by = new Map(assets.map(a => [Number(a.id), a])), W = []; let t = 0;
  const words = a => { const sp = (a.analysis && a.analysis.speech) || []; return sp.flatMap(s => s.words && s.words.length ? s.words : (() => { const ws = String(s.text).trim().split(/\s+/).filter(Boolean), d = (s.end - s.start) / Math.max(1, ws.length); return ws.map((x, i) => ({ text: x, start: s.start + i * d, end: s.start + (i + 1) * d })); })()); };
  if (plan.voiceover) words(by.get(plan.voiceover.asset)).forEach(w => W.push({ text: w.text, start: w.start + plan.voiceover.start, end: w.end + plan.voiceover.start }));
  for (const c of plan.clips) { const a = by.get(c.asset), sp = avgSpeed(c); if (c.volume && a) for (const w of words(a)) { const s = (w.start - c.in) / sp, e = (w.end - c.in) / sp; if ((s + e) / 2 >= 0 && (s + e) / 2 < c.dur) W.push({ text: w.text, start: t + Math.max(0, s), end: t + Math.min(c.dur, e) }); } t += c.dur; }
  W.sort((a, b) => a.start - b.start); const lines = []; let cur = null;
  for (const w of W) { if (!cur || w.start - cur.end > .6 || cur.words.length >= 5 || w.end - cur.start > 3 || /[.؟!?،,]$/.test(cur.text)) { cur = { start: w.start, end: w.end, text: w.text, words: [w] }; lines.push(cur); } else { cur.end = w.end; cur.text += ' ' + w.text; cur.words.push(w); } }
  lines.forEach((l, i) => { const n = lines[i + 1]; l.end = Math.min(l.end + .25, n ? n.start : plan.duration); }); return lines;
}
const st = (t, sep) => { const m = Math.max(0, Math.round(t * 1000)); return `${String(Math.floor(m / 3600000)).padStart(2, '0')}:${String(Math.floor(m / 60000) % 60).padStart(2, '0')}:${String(Math.floor(m / 1000) % 60).padStart(2, '0')}${sep}${String(m % 1000).padStart(3, '0')}`; };
const srt = l => l.map((x, i) => `${i + 1}\n${st(x.start, ',')} --> ${st(x.end, ',')}\n${x.text}\n`).join('\n');
const vtt = l => 'WEBVTT\n\n' + l.map(x => `${st(x.start, '.')} --> ${st(x.end, '.')}\n${x.text}\n`).join('\n');
module.exports = { buildAss, captionLines, srt, vtt };
