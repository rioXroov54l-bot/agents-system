// خطة المونتاج (EDL): الوصف الكامل للفيديو كبيانات. الذكاء الاصطناعي يكتبها أو يعدلها، وهنا نتحقق منها ونصلحها قبل الرندر،
// فأي تعديل بالمحادثة = نسخة خطة جديدة، والمقاطع الأصلية ما تنلمس أبداً.
const { MOODS } = require('./music');
const FORMATS = { '9:16': [1080, 1920], '16:9': [1920, 1080], '1:1': [1080, 1080], '4:5': [1080, 1350], '2.39:1': [1920, 804] };
const QUALITY = { draft: .5, '720p': 2 / 3, '1080p': 1, '1440p': 4 / 3, '4K': 2 };
const LOOKS = {
  none: { name: 'بدون', f: '' },
  luxury: { name: 'إعلان فاخر', f: "curves=r='0/0.01 0.25/0.21 0.5/0.51 0.75/0.79 1/0.99':g='0/0.01 0.25/0.205 0.5/0.49 0.75/0.765 1/0.96':b='0/0.03 0.25/0.22 0.5/0.48 0.75/0.745 1/0.93',eq=saturation=0.92:contrast=1.05" },
  warm_film: { name: 'فيلم دافئ', f: "colorbalance=rs=0.04:gs=0.01:bs=-0.03:rm=0.05:bm=-0.05:rh=0.05:bh=-0.07,curves=all='0/0.035 0.25/0.24 0.75/0.78 1/0.97',eq=saturation=1.04" },
  moody: { name: 'سينمائي عميق', f: "colorbalance=rs=-0.05:gs=0.01:bs=0.06:rh=0.05:bh=-0.04,curves=all='0/0 0.25/0.18 0.5/0.46 0.75/0.75 1/0.95',eq=saturation=0.86:contrast=1.06" },
  clean_product: { name: 'منتج نظيف', f: "curves=all='0/0 0.25/0.27 0.5/0.55 0.75/0.81 1/1',eq=saturation=1.05:contrast=1.03" },
  dark_luxury: { name: 'فخامة داكنة', f: "curves=all='0/0 0.25/0.15 0.5/0.41 0.75/0.72 1/0.95',colorbalance=rh=0.05:gh=0.015:bh=-0.06:bs=0.02,eq=saturation=0.88:contrast=1.08" },
  golden: { name: 'الساعة الذهبية', f: "colorbalance=rm=0.08:gm=0.02:bm=-0.08:rh=0.08:gh=0.03:bh=-0.1,eq=saturation=1.12:gamma=1.03" },
  winter: { name: 'أجواء شتوية', f: "colorbalance=rs=-0.04:bs=0.07:rm=-0.03:bm=0.05:rh=0.03:bh=0.01,curves=all='0/0.02 0.25/0.23 0.75/0.77 1/0.98',eq=saturation=0.88" },
  coffee: { name: 'إعلان قهوة', f: "colorbalance=rs=0.05:gs=0.005:bs=-0.05:rm=0.05:gm=0.01:bm=-0.05,curves=all='0/0.005 0.25/0.2 0.5/0.49 0.75/0.79 1/0.97',eq=saturation=1.02:contrast=1.05" },
  automotive: { name: 'سيارات سينمائي', f: "colorbalance=rs=-0.07:gs=0.01:bs=0.08:rh=0.07:gh=0.01:bh=-0.07,curves=all='0/0 0.25/0.18 0.5/0.5 0.75/0.83 1/1',eq=saturation=1.06:contrast=1.08" },
  appetite: { name: 'طعام شهي', f: "colorbalance=rs=0.02:bs=-0.03:rm=0.05:gm=0.012:bm=-0.045:rh=0.03:gh=0.012:bh=-0.04,curves=all='0/0 0.25/0.235 0.5/0.53 0.75/0.81 1/0.99',eq=saturation=1.14:contrast=1.04" },
  estate: { name: 'عقار مضيء', f: "curves=all='0/0.012 0.25/0.285 0.5/0.565 0.75/0.82 1/0.99',colorbalance=rm=0.012:bm=-0.012:bh=0.012,eq=saturation=1.04:contrast=1.02" },
  travel: { name: 'سياحة نابضة', f: "colorbalance=rs=-0.035:gs=0.006:bs=0.045:rm=0.02:bm=-0.015:rh=0.05:gh=0.02:bh=-0.05,curves=all='0/0 0.25/0.225 0.5/0.515 0.75/0.8 1/1',eq=saturation=1.2:contrast=1.04" },
  desert: { name: 'رملي', f: "colorbalance=rs=0.03:gs=0.01:bs=-0.035:rm=0.055:gm=0.02:bm=-0.06:rh=0.06:gh=0.035:bh=-0.055,curves=all='0/0.02 0.25/0.23 0.5/0.505 0.75/0.77 1/0.97',eq=saturation=0.97:contrast=1.05" },
  documentary: { name: 'وثائقي طبيعي', f: "eq=saturation=0.95:contrast=1.02,curves=all='0/0.015 0.5/0.505 1/0.99'" },
  vintage: { name: 'فيلم قديم', f: "curves=r='0/0.09 0.5/0.54 1/0.95':g='0/0.05 0.5/0.5 1/0.92':b='0/0.11 0.5/0.46 1/0.82',eq=saturation=0.78" },
  bw: { name: 'أبيض وأسود', f: "hue=s=0,curves=all='0/0 0.25/0.2 0.5/0.51 0.75/0.82 1/1'" }
};
// الانتقالات: اسمها عندنا ← نوعها في xfade ومدتها الافتراضية
const TRANS = { cut: null, dissolve: ['fade', .5], fadeblack: ['fadeblack', .6], fadewhite: ['fadewhite', .35], whip: ['hblur', .3], zoom: ['zoomin', .35], mask: ['circleopen', .5], slide: ['smoothleft', .35], slideup: ['smoothup', .35], wipe: ['wiperight', .4], radial: ['radial', .5], pixel: ['pixelize', .35] };
const TRANS_AR = { cut: 'قطع مباشر', dissolve: 'تداخل ناعم', fadeblack: 'تلاشي أسود', fadewhite: 'وميض أبيض', whip: 'حركة خاطفة', zoom: 'زوم', mask: 'قناع دائري', slide: 'انزلاق', slideup: 'انزلاق لفوق', wipe: 'مسح', radial: 'دائري', pixel: 'بكسل' };
// سرعة متغيرة: نسب السرعة على أجزاء متساوية من المصدر
const RAMPS = { hero: [2.4, 2, 1.3, .7, .5, .5, .8, 1.5], in: [3, 2.6, 2, 1.5, 1.1, 1, 1, 1], out: [1, 1, 1, 1.1, 1.5, 2, 2.6, 3], pulse: [1, 2, 2.4, 1.2, .6, .6, 1.2, 2] };
const STYLES = {
  luxury: { name: 'إعلان سينمائي فاخر', mood: 'luxury', look: 'luxury', beats: [4, 3, 4, 2], trans: ['cut', 'dissolve', 'cut', 'cut'], text: 'elegant', zoom: true, vignette: .35, grain: 3, logo: 'sweep', feel: 'رقي وثقة' },
  cars: { name: 'إعلان سيارات', mood: 'cinematic', look: 'automotive', beats: [4, 2, 2, 1, 1, 2], trans: ['cut', 'cut', 'whip', 'cut'], text: 'rise', zoom: true, ramp: 'hero', vignette: .4, grain: 2, letterbox: true, logo: 'sweep', feel: 'قوة وهيبة', tip: 'ابدأ بتفصيلة غامضة (شبك، ضوء، شعار) ثم الخارج الواسع ثم الداخلية ثم الحركة. لقطات قصيرة متتابعة عند الذروة.' },
  food: { name: 'مطاعم ومقاهي', mood: 'lofi', look: 'appetite', beats: [3, 2, 2, 4], trans: ['cut', 'cut', 'dissolve'], text: 'clean', zoom: true, ramp: 'hero', vignette: .22, grain: 1, logo: 'rise', feel: 'شهية وقرب', tip: 'أقرب لقطة للأكل أو الصب بالبداية. التحضير ثم اللقطة البطلة ثم المكان والناس. حركة بطيئة للصب والبخار.' },
  estate: { name: 'عقاري', mood: 'corporate', look: 'estate', beats: [4, 4, 3, 4], trans: ['cut', 'dissolve', 'cut'], text: 'rise', zoom: true, vignette: 0, grain: 0, logo: 'rise', feel: 'اتساع وثقة', tip: 'الواجهة الواسعة أول، ثم المدخل، ثم المساحات بترتيب المشي، ثم التفاصيل، ثم الإطلالة. لا تستخدم حركة سريعة.' },
  travel: { name: 'سياحي', mood: 'uplift', look: 'travel', beats: [2, 2, 1, 1, 4], trans: ['cut', 'cut', 'whip', 'cut'], text: 'rise', zoom: true, ramp: 'in', vignette: .12, grain: 1, logo: 'rise', feel: 'انبهار وحماس للسفر', tip: 'ابدأ بأوسع منظر، وبادل بين الواسع والتفاصيل والناس، واختم بلقطة غروب أو إطلالة.' },
  heritage: { name: 'تراثي سعودي', mood: 'arabic', look: 'desert', beats: [4, 2, 2, 4], trans: ['cut', 'dissolve', 'cut'], text: 'elegant', zoom: true, vignette: .3, grain: 3, logo: 'rise', feel: 'أصالة وفخر' },
  fast: { name: 'سريع وحماسي', mood: 'energetic', look: 'automotive', beats: [2, 1, 1, 2, 1, 1], trans: ['cut', 'cut', 'whip', 'cut'], text: 'bold', zoom: true, ramp: 'hero', vignette: .15, grain: 0, feel: 'طاقة وحماس' },
  mystery: { name: 'غامض وتشويقي', mood: 'suspense', look: 'dark_luxury', beats: [3, 2, 3, 2], trans: ['fadeblack', 'cut', 'fadeblack', 'cut'], text: 'reveal', zoom: true, vignette: .55, grain: 5, logo: 'sweep', feel: 'ترقب وفضول' },
  emotional: { name: 'عاطفي', mood: 'emotional', look: 'warm_film', beats: [4, 4, 3], trans: ['dissolve', 'dissolve', 'cut'], text: 'elegant', zoom: true, vignette: .3, grain: 3, feel: 'دفء وقرب' },
  minimal: { name: 'فخامة هادئة Minimal Luxury', mood: 'minimal', look: 'clean_product', beats: [4, 4, 2, 2], trans: ['cut'], text: 'clean', zoom: false, vignette: 0, grain: 0, feel: 'هدوء ووضوح' },
  lifestyle: { name: 'Lifestyle', mood: 'lifestyle', look: 'golden', beats: [2, 2, 3, 2], trans: ['cut', 'cut', 'slide', 'cut'], text: 'clean', zoom: true, vignette: .12, grain: 2, feel: 'انطلاق ومتعة' },
  product: { name: 'منتج فاخر', mood: 'luxury', look: 'dark_luxury', beats: [4, 2, 2, 4], trans: ['cut', 'cut', 'dissolve'], text: 'elegant', zoom: true, ramp: 'in', vignette: .45, grain: 2, logo: 'sweep', feel: 'رغبة وتميز' },
  winter: { name: 'شتوي', mood: 'winter', look: 'winter', beats: [4, 3, 3, 4], trans: ['dissolve', 'cut', 'dissolve'], text: 'elegant', zoom: true, vignette: .35, grain: 4, feel: 'دفء وسط البرد' },
  documentary: { name: 'وثائقي', mood: 'documentary', look: 'documentary', beats: [6, 5, 4], trans: ['cut', 'dissolve'], text: 'clean', zoom: false, keepAudio: true, vignette: .1, grain: 2, feel: 'صدق وواقعية' },
  ugc: { name: 'UGC عفوي', mood: 'lifestyle', look: 'clean_product', beats: [3, 2, 2, 3], trans: ['cut'], text: 'bold', zoom: false, keepAudio: true, vignette: 0, grain: 0, feel: 'عفوية وثقة' },
  trend: { name: 'مناسب للترند', mood: 'energetic', look: 'golden', beats: [1, 1, 2, 1, 1, 2], trans: ['cut', 'zoom', 'cut', 'whip'], text: 'bold', zoom: true, ramp: 'pulse', vignette: 0, grain: 0, feel: 'مفاجأة ومرح' },
  visual: { name: 'بصري بدون كلام', mood: 'winter', look: 'moody', beats: [4, 3, 2, 2], trans: ['cut', 'dissolve'], text: null, zoom: true, vignette: .4, grain: 4, feel: 'انبهار' },
  story: { name: 'قصة قصيرة', mood: 'emotional', look: 'warm_film', beats: [5, 4, 4, 3], trans: ['cut', 'dissolve', 'fadeblack'], text: 'elegant', zoom: true, keepAudio: true, vignette: .25, grain: 3, feel: 'ارتباط وحنين' },
  asmr: { name: 'صوتي ASMR', mood: 'none', look: 'coffee', beats: [5, 4, 4], trans: ['cut'], text: null, zoom: true, keepAudio: true, vignette: .3, grain: 1, feel: 'استرخاء وشهية' }
};
const LAYOUTS = { split2: 'شاشتين', split3: 'ثلاث شاشات', grid4: 'أربع شاشات', pip: 'صورة داخل صورة' };
const TEXTS = { elegant: 'أنيق', clean: 'نظيف', bold: 'عريض قوي', lower: 'شريط سفلي', kinetic: 'كلمة كلمة على الإيقاع', cta: 'زر دعوة', reveal: 'يظهر كلمة ورا كلمة', rise: 'يطلع من تحت خط' };
const LOGO_ANIM = { sweep: 'لمعة ضوء سينمائية', rise: 'يطلع بنعومة', zoom: 'يقرب من بعيد ويثبت', fade: 'ظهور هادئ' };
const num = (v, d, lo, hi) => { v = Number(v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
const r3 = x => Math.round(x * 1000) / 1000;
const pick = (o, k, d) => Object.prototype.hasOwnProperty.call(o, k) ? k : d;
const avgSpeed = c => c.ramp ? RAMPS[c.ramp].length / RAMPS[c.ramp].reduce((s, x) => s + 1 / x, 0) : c.speed;

/** يصلح أي خطة: قيم خارج الحدود، مقاطع مو موجودة، بداية ومدة أطول من المصدر... ويرجع ملاحظات بأي شي تغير */
function normalize(raw, assets) {
  const by = new Map(assets.map(a => [Number(a.id), a])), notes = [], p = raw || {};
  const style = pick(STYLES, p.style, 'luxury');
  const out = { title: String(p.title || STYLES[style].name).slice(0, 120), style, aspect: pick(FORMATS, p.aspect, '9:16'), fps: [24, 25, 30, 50, 60].includes(Number(p.fps)) ? Number(p.fps) : 30, look: pick(LOOKS, p.look, STYLES[style].look), look_strength: num(p.look_strength, 1, 0, 1), match_colors: p.match_colors !== false, vignette: num(p.vignette, STYLES[style].vignette, 0, 1), grain: num(p.grain, STYLES[style].grain, 0, 20), letterbox: !!p.letterbox, clips: [], texts: [], music: null, captions: null, logo: null, voiceover: null, sfx: p.sfx !== false };
  for (const c of Array.isArray(p.clips) ? p.clips.slice(0, 80) : []) {
    const a = by.get(Number(c.asset)); if (!a || !/^(video|image)$/.test(a.kind)) { notes.push(`تجاهلت لقطة من مقطع غير موجود (${c.asset})`); continue; }
    const x = { asset: Number(a.id), in: Math.max(0, Number(c.in) || 0), dur: num(c.dur, 2, .25, 60), speed: num(c.speed, 1, .2, 8), ramp: c.ramp && RAMPS[c.ramp] ? c.ramp : null, focus: { x: num(c.focus && c.focus.x, .5, 0, 1), y: num(c.focus && c.focus.y, .5, 0, 1) }, fit: c.fit === 'blur' ? 'blur' : 'crop', zoom: ['in', 'out', 'left', 'right'].includes(c.zoom) ? c.zoom : null, stabilize: !!c.stabilize, flip: !!c.flip, freeze: num(c.freeze, 0, 0, 5), denoise: !!c.denoise, volume: num(c.volume, 0, 0, 2), jcut: num(c.jcut, 0, -1.5, 1.5), look: c.look ? pick(LOOKS, c.look, null) : null, exposure: num(c.exposure, 0, -1, 1), warmth: num(c.warmth, 0, -1, 1), rotate: num(c.rotate, 0, -15, 15), track: !!c.track, isolate: ['blur', 'dark'].includes(c.isolate) ? c.isolate : null, transition: null, note: c.note ? String(c.note).slice(0, 160) : undefined };
    const t = c.transition || {}, tn = pick(TRANS, typeof t === 'string' ? t : t.type, 'cut');
    if (TRANS[tn]) x.transition = { type: tn, dur: num(t.dur, TRANS[tn][1], .1, 2) };
    if (a.kind === 'video') {
      const D = Number(a.duration) || 0, tail = x.transition ? x.transition.dur : 0; let need = (x.dur + tail - x.freeze) * avgSpeed(x);
      if (need > D - .05) { const max = Math.max(.25, (D - .05) / avgSpeed(x) - tail + x.freeze); notes.push(`قصّرت لقطة من ${x.dur} إلى ${r3(max)} ثانية لأن المقطع أقصر`); x.dur = max; if (x.transition && max < .6) x.transition = null; need = (x.dur + (x.transition ? x.transition.dur : 0) - x.freeze) * avgSpeed(x); }
      if (x.in + need > D) x.in = Math.max(0, D - need - .02);
    } else { x.in = 0; x.speed = 1; x.ramp = null; x.volume = 0; x.stabilize = false; if (!x.zoom) x.zoom = 'in'; }
    // مفاتيح حركة: { t من بداية اللقطة، x، y مركز الكاميرا، z تقريب }
    if (Array.isArray(c.keys) && c.keys.length > 1) { const k = c.keys.map(k => ({ t: r3(num(k.t, 0, 0, x.dur)), x: num(k.x, .5, 0, 1), y: num(k.y, .5, 0, 1), z: num(k.z, 1, 1, 4) })).sort((a, b) => a.t - b.t).slice(0, 12); if (k[k.length - 1].t > k[0].t) { x.keys = k; x.zoom = null; x.track = false; } }
    // شاشة مقسومة أو صورة داخل صورة: هذه اللقطة الأساسية و with اللقطات اللي معها بنفس الوقت
    const ly = c.layout && (typeof c.layout === 'string' ? { type: c.layout, with: c.with } : c.layout); if (ly && LAYOUTS[ly.type]) { const need = { split2: 1, split3: 2, grid4: 3, pip: 1 }[ly.type], w = (Array.isArray(ly.with) ? ly.with : []).map(q => { const b = by.get(Number(q.asset)); if (!b || !/^(video|image)$/.test(b.kind)) return null; const D = Number(b.duration) || 0; return { asset: Number(b.id), in: b.kind === 'image' ? 0 : r3(Math.max(0, Math.min(Number(q.in) || 0, D - Math.min(D, x.dur) - .02))), focus: { x: num(q.focus && q.focus.x, .5, 0, 1), y: num(q.focus && q.focus.y, .5, 0, 1) } }; }).filter(Boolean).slice(0, need); if (w.length === need) { x.layout = { type: ly.type, with: w, pos: ['tl', 'tr', 'bl', 'br'].includes(ly.pos) ? ly.pos : 'tl' }; x.keys = undefined; } else notes.push('الشاشة المقسومة تحتاج لقطات ثانية معها، فخليتها لقطة كاملة'); }
    x.in = r3(x.in); x.dur = r3(x.dur); out.clips.push(x);
  }
  if (!out.clips.length) throw new Error('ما فيه لقطات صالحة في الخطة');
  out.clips.forEach((c, i) => { if (!c.transition) return; const n = out.clips[i + 1]; if (!n) { c.transition = null; return; } c.transition.dur = r3(Math.min(c.transition.dur, c.dur * .6, n.dur * .6)); });
  const total = out.clips.reduce((s, c) => s + c.dur, 0);
  const o = p.outro; if (o && (o.title || o.subtitle || o.cta || o.logo)) out.outro = { dur: num(o.dur, 2.5, 1, 8), title: String(o.title || '').slice(0, 80), subtitle: String(o.subtitle || '').slice(0, 120), cta: String(o.cta || '').slice(0, 60), logo: by.get(Number(o.logo)) ? Number(o.logo) : null, logo_anim: pick(LOGO_ANIM, o.logo_anim, STYLES[style].logo || 'fade'), color: /^#[0-9a-f]{6}$/i.test(o.color || '') ? o.color : null };
  const full = total + (out.outro ? out.outro.dur : 0);
  for (const t of Array.isArray(p.texts) ? p.texts.slice(0, 40) : []) {
    const s = num(t.start, 0, 0, Math.max(0, full - .3)), e = num(t.end, s + 2.5, s + .4, full); const text = String(t.text || '').trim().slice(0, 200); if (!text) continue;
    out.texts.push({ text, start: r3(s), end: r3(e), style: TEXTS[t.style] ? t.style : STYLES[style].text || 'clean', ...(t.follow ? { follow: true } : {}), pos: ['top', 'center', 'bottom'].includes(t.pos) ? t.pos : 'bottom', color: /^#[0-9a-f]{6}$/i.test(t.color || '') ? t.color : null });
  }
  const m = p.music === null || p.music === false ? { mode: 'none' } : p.music || {};
  const ma = by.get(Number(m.asset)); const mood = pick(MOODS, m.mood, MOODS[STYLES[style].mood] ? STYLES[style].mood : null);
  if (m.mode !== 'none') { if (ma && ma.kind === 'audio') out.music = { asset: Number(ma.id), start: num(m.start, 0, 0, 3600), volume: num(m.volume, .8, 0, 2), duck: m.duck !== false }; else if (mood) out.music = { mood, bpm: num(m.bpm, MOODS[mood].bpm, 50, 180), volume: num(m.volume, .7, 0, 2), duck: m.duck !== false }; }
  const lf = m.lift || (Number(m.lift_at) > 0 ? { t: m.lift_at, gain: m.lift_gain } : null); if (out.music && lf && Number(lf.t) > 0 && Number(lf.t) < full - .4) out.music.lift = { t: r3(num(lf.t, 0, 0, full)), gain: num(lf.gain, 1.6, .2, 3) };
  const l = p.logo || {}; if (by.get(Number(l.asset)) && by.get(Number(l.asset)).kind === 'image') out.logo = { asset: Number(l.asset), pos: ['tl', 'tr', 'bl', 'br'].includes(l.pos) ? l.pos : 'tr', size: num(l.size, .16, .05, .5), opacity: num(l.opacity, .9, .1, 1), when: l.when === 'end' ? 'end' : 'all' };
  const vo = p.voiceover || {}, vl = (Array.isArray(vo.lines) ? vo.lines : []).map(l => ({ text: String(l.text || '').trim().slice(0, 300), start: r3(num(l.start, 0, 0, Math.max(0, full - .4))) })).filter(l => l.text).slice(0, 24);
  if (by.get(Number(vo.asset)) && by.get(Number(vo.asset)).kind === 'audio') out.voiceover = { asset: Number(vo.asset), start: num(vo.start, .3, 0, full), volume: num(vo.volume, 1, 0, 2) };
  else if (vl.length) out.voiceover = { lines: vl, voice: String(vo.voice || '').slice(0, 20) || null, lang: vo.lang === 'en' ? 'en' : 'ar', volume: num(vo.volume, 1, 0, 2) };
  if (p.captions) out.captions = { style: ['plain', 'highlight', 'keywords'].includes(p.captions.style) ? p.captions.style : 'highlight', lang: ['ar', 'en', 'both'].includes(p.captions.lang) ? p.captions.lang : 'ar', lines: Array.isArray(p.captions.lines) ? p.captions.lines.slice(0, 300) : null };
  out.duration = r3(full); out.clean_voice = p.clean_voice !== false; if (Number(p.level)) out.level = num(p.level, 0, -14, 3);
  if (p.treatment && typeof p.treatment === 'object') { const tr = {}; for (const k of ['idea', 'script', 'rhythm', 'colors', 'music', 'why']) if (p.treatment[k]) tr[k] = String(p.treatment[k]).slice(0, 700); if (Object.keys(tr).length) out.treatment = tr; }
  return { plan: out, notes };
}

// أفضل نافذة داخل المقاطع: الأعلى جودة مع تنويع المصادر وتجنب التكرار
const isLogo = a => !!(a.info && (a.info.logo || a.info.is_logo)); // الشعار ينحط كشعار، وما ينعرض كأنه لقطة
function rankShots(assets) {
  const L = []; for (const a of assets) if (!isLogo(a)) for (const s of (a.analysis && a.analysis.segments) || []) L.push({ ...s, asset: Number(a.id), kind: a.kind, len: a.kind === 'image' ? 6 : s.end - s.start, adur: Number(a.duration) || 0, q: s.score - (s.repeat ? 25 : 0) + (s.ai_score ? (s.ai_score - 5) * 5 : 0) });
  return L.sort((x, y) => y.q - x.q);
}
/** مخرج تلقائي بدون ذكاء اصطناعي: يوزع اللقطات على الإيقاع ويفتح ويختم بأقوى المشاهد */
function autoPlan(assets, { style = 'luxury', duration = 20, aspect = '9:16', title, texts, outro, music, logo } = {}) {
  const S = STYLES[pick(STYLES, style, 'luxury')], vis = assets.filter(a => /^(video|image)$/.test(a.kind)); const ranked = rankShots(vis); if (!ranked.length) throw new Error('حلل المقاطع أول');
  const M = MOODS[S.mood], beat = 60 / ((music && music.bpm) || (M ? M.bpm : 90)), body = Math.max(1.5, duration - (outro ? outro.dur || 2.5 : 0)); const durs = []; let t = 0;
  for (let i = 0; t < body - .05; i++) { let d = S.beats[i % S.beats.length] * beat; while (d < .4) d *= 2; if (t + d > body - beat * .8) d = body - t; durs.push(d); t += d; }
  const used = new Map(), usedSeg = new Map(), pool = ranked.filter(s => !s.issues.includes('محروقة') || ranked.length < 4); let last = null; const chosen = [];
  for (let i = 0; i < durs.length; i++) {
    const want = i === 0 || i === durs.length - 1; let best = null, bv = -1e9;
    for (const s of pool) { const reps = usedSeg.get(s.asset + ':' + s.i) || 0; const v = s.q - (used.get(s.asset) || 0) * 9 - reps * 45 - (last && last.asset === s.asset ? 14 : 0) - (last && last.move === s.move ? 3 : 0) - (s.adur && s.adur < durs[i] * .9 && s.kind === 'video' ? 60 : 0) + (want ? s.q * .3 : 0) + (i === 0 && s.opener ? 25 : 0) + (i === durs.length - 1 && s.closer ? 25 : 0) + (s.kind === 'image' ? -8 : 0); if (v > bv) { bv = v; best = s; } }
    const reps = usedSeg.get(best.asset + ':' + best.i) || 0; usedSeg.set(best.asset + ':' + best.i, reps + 1); used.set(best.asset, (used.get(best.asset) || 0) + 1); last = best; chosen.push({ s: best, d: durs[i], reps });
  }
  const zooms = ['in', 'out', 'in', 'left', 'in', 'right'];
  const clips = chosen.map(({ s, d, reps }, i) => { const tr = S.trans[i % S.trans.length], ramp = S.ramp && s.kind === 'video' && s.motion > 2 && i % 3 === 1 && d > 1 ? S.ramp : null, room = Math.max(0, s.len - d * (ramp ? 1.1 : 1)); return { asset: s.asset, in: s.start + Math.min(room, room * .5 + reps * d), dur: d, ramp, focus: s.focus, zoom: S.zoom && s.move === 'ثابتة' || s.kind === 'image' ? zooms[i % 6] : null, stabilize: s.shake > 1.2, volume: S.keepAudio ? 1 : 0, denoise: s.bright < 45, track: s.kind === 'video' && s.move === 'حركة داخل المشهد' && s.motion > 3, transition: { type: tr } }; });
  const r = normalize({ title, style, aspect, clips, texts, outro, music, logo, letterbox: S.letterbox && aspect !== '2.39:1' ? false : undefined }, assets); r.plan = onBeat(r.plan, assets); return r;
}
// يحط القطع على نبضة الموسيقى بالضبط بدون ما تتغير المدة الكلية
function snap(plan, beat, offset, assets) {
  if (!(beat > .2 && beat < 2) || plan.clips.length < 2) return plan; const p = JSON.parse(JSON.stringify(plan)), n = p.clips.length, T = []; let t = 0; for (const c of p.clips) { t += c.dur; T.push(t); }
  const g = beat > .62 ? beat / 2 : beat, at = []; for (let i = 0; i < n; i++) { const fixed = i === n - 1 && !p.outro, y = offset + Math.round((T[i] - offset) / g) * g, prev = i ? at[i - 1] : 0; at.push(!fixed && y - prev >= .34 ? y : Math.max(T[i], prev + .34)); }
  if (!p.outro && Math.abs(at[n - 1] - t) > .02) return plan; p.clips.forEach((c, i) => { c.dur = at[i] - (i ? at[i - 1] : 0); }); if (p.outro) { p.outro.dur += t - at[n - 1]; if (p.outro.dur < 1) return plan; }
  let q; try { q = normalize(p, assets).plan; } catch (_) { return plan; } return Math.abs(q.duration - plan.duration) < .06 ? q : plan;
}
const beatOf = (plan, assets) => { const m = plan.music; if (!m) return null; if (!m.asset) return { beat: 60 / m.bpm, offset: 0 }; const a = assets.find(x => Number(x.id) === m.asset), b = a && a.analysis && a.analysis.beats; if (!b) return null; const k = 60 / b.bpm; return { beat: k, offset: (((b.offset - (m.start || 0)) % k) + k) % k }; };
const onBeat = (plan, assets) => { const b = beatOf(plan, assets); return b ? snap(plan, b.beat, b.offset, assets) : plan; };
// الستايل المناسب من اللي ظاهر فعلاً في اللقطات (بدون ذكاء)
const SUIT = [['cars', /سيار|مقود|محرك|كفر|دركسون|شبك|تسارع/], ['food', /قهو|مطعم|كاف|كوب|صب|حليب|برجر|بيتزا|حل[ىو]|كيك|شوكولات|وجب|طبخ|شواء|عصير|ماتشا|خبز/], ['estate', /شق[ةه]|فيلا|غرف|مسبح|واجه|صال[ةه]|مطبخ|عقار|حديق|بلكون|مبنى/], ['travel', /بحر|شاط|جبل|مدين|فندق|طبيع|شلال|غروب|سفر|جزير|أفق/], ['heritage', /تراث|دل[ةه]|خيم|نخيل|إبل|بخور|صحراء|سدو/], ['product', /عطر|ساع[ةه]|علب|زجاج|منتج|تغليف|جوال|حذاء|حقيب|كريم/]];
function suit(assets) { assets = assets.filter(a => !isLogo(a)); const t = assets.flatMap(a => ((a.analysis || {}).segments || []).flatMap(s => [s.desc, s.product, ...(s.tags || [])])).filter(Boolean).join(' '), people = assets.some(a => ((a.analysis || {}).segments || []).some(s => s.people > 0)), talk = assets.some(a => ((a.analysis || {}).speech || []).length > 3); const l = SUIT.map(([k, re]) => [k, (t.match(new RegExp(re.source, 'g')) || []).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).map(x => x[0]); if (talk) l.push('documentary'); if (people) l.push('lifestyle'); for (const k of ['luxury', 'mystery', 'fast', 'minimal', 'emotional', 'trend', 'visual']) if (!l.includes(k)) l.push(k); return l; }
// لقطات تنربط ببعض: نفس اتجاه الحركة وألوان قريبة، من مقاطع مختلفة
function links(assets) { const s = rankShots(assets.filter(a => /^(video|image)$/.test(a.kind))).slice(0, 40), out = []; for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) { const a = s[i], b = s[j]; if (a.asset === b.asset) continue; const d = Math.hypot(...a.rgb.map((x, k) => x - b.rgb[k])), mv = /تحريك/.test(a.move) && a.move === b.move; if (mv || d < 16) out.push({ a, b, why: mv ? `نفس ${a.move}` : 'ألوان وإضاءة متقاربة', v: (mv ? 40 : 0) - d + (a.q + b.q) / 8 }); } return out.sort((x, y) => y.v - x.v).slice(0, 8); }
// أطول نسخة مفيدة: كل اللقطات الجيدة بدون تكرار ولا حشو
function full(plan, assets, max = 120) { const by = new Map(assets.map(a => [Number(a.id), a])); let s = 0; for (const a of assets) { if (a.kind === 'image') { s += 2.5; continue; } if (a.kind === 'video') for (const g of (a.analysis || {}).segments || []) if (!g.repeat && g.score >= 45 && !g.issues.includes('مهزوزة')) s += Math.min(5, g.end - g.start); } const want = Math.min(max, Math.max(plan.duration, s * .9 + (plan.outro ? plan.outro.dur : 0))); return by.size && want > plan.duration + 1 ? fit(plan, Math.round(want), assets) : plan; }
// نسخة أقصر من نفس الخطة: نحافظ على البداية والنهاية ونختار من الوسط
function cutdown(plan, seconds, assets) {
  if (plan.duration <= seconds + .2) return plan;
  const p = JSON.parse(JSON.stringify(plan)); if (p.outro) p.outro.dur = Math.min(p.outro.dur, seconds <= 8 ? 1.4 : 2.2); const body = seconds - (p.outro ? p.outro.dur : 0); const n = p.clips.length;
  const minD = seconds <= 8 ? .7 : 1, count = Math.max(2, Math.min(n, Math.floor(body / Math.max(minD, Math.min(2.2, plan.duration / n))))); const idx = new Set([0, n - 1]); for (let k = 1; idx.size < count && k < count * 3; k++) idx.add(Math.round(k * (n - 1) / (count - 1)) % n); for (let k = 0; idx.size < count && k < n; k++) idx.add(k);
  const old = []; let t = 0; p.clips.forEach((c, i) => { old.push([t, t + c.dur, i]); t += c.dur; });
  const sel = [...idx].sort((a, b) => a - b); const sum = sel.reduce((s, i) => s + p.clips[i].dur, 0), k = body / sum; p.clips = sel.map(i => ({ ...p.clips[i], dur: p.clips[i].dur * k }));
  const map = x => x >= plan.duration - (plan.outro ? plan.outro.dur : 0) ? body : x / Math.max(.1, plan.duration - (plan.outro ? plan.outro.dur : 0)) * body;
  p.texts = p.texts.map(x => ({ ...x, start: map(x.start), end: Math.min(seconds, Math.max(map(x.start) + 1.2, map(x.end))) })).filter((x, i, a) => i === 0 || x.start >= a[i - 1].end - .1 || x.pos !== a[i - 1].pos);
  return normalize({ ...p, music: p.music || null, vignette: p.vignette }, assets).plan;
}
/** يضبط المدة المطلوبة بالضبط: يوزع الفرق على اللقطات حسب المتاح من مصدرها، ولو ما كفى يبطئها شوي أو يضيف لقطات قوية ما انستخدمت */
function fit(plan, seconds, assets) {
  if (!seconds || Math.abs(plan.duration - seconds) <= .12) return plan; const by = new Map(assets.map(a => [Number(a.id), a])), p = JSON.parse(JSON.stringify(plan)); if (p.outro && seconds < 9) p.outro.dur = Math.min(p.outro.dur, Math.max(1.1, seconds * .2));
  const outro = p.outro ? p.outro.dur : 0, want = Math.max(.6, seconds - outro), sum = () => p.clips.reduce((s, c) => s + c.dur, 0), was = plan.duration - (plan.outro ? plan.outro.dur : 0);
  if (sum() > want) { if (want / p.clips.length < .75 && p.clips.length > 3) return fit0(cutdown(plan, seconds, assets), seconds, assets); const k = want / sum(); p.clips.forEach(c => { c.dur *= k; }); }
  else {
    const max = c => { const a = by.get(c.asset); return a.kind === 'image' ? 7 : (Number(a.duration) - .08) / avgSpeed(c) - (c.transition ? c.transition.dur : 0) + (c.freeze || 0); }, grow = () => { for (let i = 0; i < 6 && want - sum() > .02; i++) { const l = p.clips.map(c => [c, Math.max(0, max(c) - c.dur)]).filter(x => x[1] > .02); if (!l.length) return; const gap = want - sum(), base = l.reduce((s, x) => s + x[0].dur, 0); for (const [c, r] of l) c.dur += Math.min(r, gap * c.dur / base); } };
    grow(); if (want - sum() > .05) { const used = new Set(p.clips.map(c => c.asset + ':' + Math.round(c.in))), extra = rankShots(assets.filter(a => /^(video|image)$/.test(a.kind))).filter(s => !used.has(s.asset + ':' + Math.round(s.start)) && !p.clips.some(c => c.asset === s.asset && c.in < s.end - .3 && c.in + c.dur > s.start + .3)); while (want - sum() > .05 && extra.length && p.clips.length < 80) { const s = extra.shift(), d = Math.min(want - sum(), Math.max(1.2, Math.min(3, s.len))); p.clips.splice(Math.max(1, p.clips.length - 1), 0, { asset: s.asset, in: s.start, dur: d, speed: 1, focus: s.focus, zoom: s.kind === 'image' ? 'in' : null, volume: 0, transition: null, note: 'لقطة إضافية للمدة' }); } }
    if (want - sum() > .05) { for (const c of p.clips) if (by.get(c.asset).kind === 'video' && !c.ramp && !c.volume) c.speed = Math.max(.6, c.speed * Math.max(.6, sum() / want)); grow(); }
  }
  const k = want / Math.max(.1, was); p.texts.forEach(t => { const end = t.start >= was - .05; if (end) { const d = t.end - t.start; t.start = want + (t.start - was); t.end = Math.min(seconds, t.start + d); } else { t.start *= k; t.end = Math.min(want + (t.end > was ? outro : 0), Math.max(t.start + 1, t.end * k)); } }); return normalize(p, assets).plan;
}
const fit0 = (plan, seconds, assets) => { const d = seconds - plan.duration; if (Math.abs(d) <= .12) return plan; const p = JSON.parse(JSON.stringify(plan)), body = p.clips.reduce((s, c) => s + c.dur, 0), k = (body + d) / body; p.clips.forEach(c => { c.dur *= k; }); return normalize(p, assets).plan; };
module.exports = { isLogo, LAYOUTS, TEXTS, LOGO_ANIM, snap, onBeat, beatOf, suit, links, full, fit, FORMATS, QUALITY, LOOKS, TRANS, TRANS_AR, RAMPS, STYLES, normalize, autoPlan, cutdown, avgSpeed, rankShots };
