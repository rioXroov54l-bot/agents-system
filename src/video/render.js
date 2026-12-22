// الرندر الفعلي: كل لقطة تنعالج لحالها وتنحفظ (بصمة إعداداتها) ← التعديل يعيد رندر المتغير بس، والانقطاع يكمل من وين وقف.
const path = require('path'), fs = require('fs'), fsp = require('fs/promises'), crypto = require('crypto');
const ff = require('../ff'), P = require('./plan'), M = require('./music'), K = require('./track');
const { TONEMAP } = require('./analyze');
const { buildAss } = require('./text');
const FONTS = path.join(__dirname, '..', '..', 'assets', 'fonts');
const even = x => Math.max(2, Math.round(x / 2) * 2), f = x => (Math.round(x * 1000) / 1000).toString();
const hash = o => crypto.createHash('sha1').update(JSON.stringify(o)).digest('hex').slice(0, 16);
const esc = p => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
const exists = p => fsp.stat(p).then(s => s.size > 0, () => false);
const VER = 7; // نغيّره لو تغيرت طريقة معالجة اللقطة عشان الكاش القديم ما يُستخدم

function dims(aspect, quality) { const [w, h] = P.FORMATS[aspect], k = P.QUALITY[quality] || 1; return [even(w * k), even(h * k)]; }

// مطابقة الألوان: نعادل توازن الأبيض والإضاءة نحو متوسط المشروع بشكل جزئي (عشان ما نخرب أجواء اللقطة)
function matchFilter(asset, seg, target, exposure) {
  const s = seg || (asset.analysis && asset.analysis.avg); if (!s || !s.rgb || !target) return exposure ? `eq=brightness=${f(exposure * .25)}` : '';
  const [r, g, b] = s.rgb.map(x => Math.max(8, x)), [tr, tg, tb] = target.rgb, lum = Math.max(12, s.bright), k = .38, cl = x => Math.max(.86, Math.min(1.16, x));
  const gr = cl(1 + k * ((tr / target.bright) / (r / lum) - 1)), gg = cl(1 + k * ((tg / target.bright) / (g / lum) - 1)), gb = cl(1 + k * ((tb / target.bright) / (b / lum) - 1));
  const gam = Math.max(.8, Math.min(1.3, 1 + .35 * Math.log2(target.bright / lum)));
  return [`colorchannelmixer=rr=${f(gr)}:gg=${f(gg)}:bb=${f(gb)}`, Math.abs(gam - 1) > .02 || exposure ? `eq=gamma=${f(gam)}${exposure ? `:brightness=${f(exposure * .25)}` : ''}` : ''].filter(Boolean).join(',');
}
// السرعة المتغيرة: دالة زمن متصلة من أجزاء
function rampExpr(ramp, L) {
  const R = P.RAMPS[ramp], n = R.length, d = L / n; let acc = 0; const parts = R.map((s, i) => { const e = `${f(acc)}+(T-${f(i * d)})/${f(s)}`; acc += d / s; return e; });
  let e = parts[n - 1]; for (let i = n - 2; i >= 0; i--) e = `if(lt(T,${f((i + 1) * d)}),${parts[i]},${e})`; return `setpts='(${e})/TB'`;
}

// دالة زمنية بين نقاط (رقم الإطار ÷ fps)، ease = نعومة بين كل نقطتين
function curve(k, key, fps, ease) { const T = `(on/${fps})`; let e = f(k[k.length - 1][key]); for (let i = k.length - 2; i >= 0; i--) { const a = k[i], b = k[i + 1], d = Math.max(.001, b.t - a.t), u = `((${T}-${f(a.t)})/${f(d)})`, v = b[key] - a[key]; e = `if(lt(${T},${f(b.t)}),${Math.abs(v) < 1e-4 ? f(a[key]) : `${(Math.round(a[key] * 1e4) / 1e4)}+(${Math.round(v * 1e4) / 1e4})*${ease ? `${u}*${u}*(3-2*${u})` : u}`},${e})`; } return k[0].t > .001 ? `if(lt(${T},${f(k[0].t)}),${f(k[0][key])},${e})` : e; }
// وقت المصدر ← وقت الفيديو (مع السرعة المتغيرة)
function outTime(c, L) { if (!c.ramp) return t => t / c.speed; const R = P.RAMPS[c.ramp], d = L / R.length; return t => { let a = 0; for (let i = 0; i < R.length; i++) { const q = Math.min(d, t - i * d); if (q <= 0) break; a += q / R[i]; } return a; }; }
// مسار الكاميرا: مفاتيح حركة كتبها المخرج، أو تتبع فعلي للعنصر
// اسم مؤقت فريد: المقطع ينكتب فيه وينتقل لمكانه بعد ما يكتمل
const tmpOf = (out, ext) => `${out}.${crypto.randomBytes(5).toString('hex')}.tmp${ext || path.extname(out)}`;
async function pathOf(c, asset, seg, L, D, info, caps, signal) {
  if (c.keys) return { k: c.keys.map(q => ({ t: q.t, x: q.x, y: q.y, z: q.z })), ease: true }; if (!c.track || asset.kind === 'image') return null;
  let pt = c.focus, at = seg ? Math.max(0, Math.min(L, (seg.start + seg.end) / 2 - c.in)) : L / 2; const pre = info.hdr && caps.zscale ? TONEMAP : ''; let r = await K.follow(asset.file, c.in, L, pt, info, { signal, at, pre }).catch(e => { if (e.cancelled) throw e; return null; });
  if (!r || !seg || !seg.desc) { const V = require('../vision'), fo = await V.mask(asset.file, { at: c.in + at }).then(V.focus, () => null); if (fo) { const q = await K.follow(asset.file, c.in, L, fo, info, { signal, at, pre }).catch(() => null); if (q && (!r || q.conf > r.conf - .05)) r = q; pt = fo; } }
  if (!r) return { still: pt }; if (r.moved < .05) { const m = r.points.length; return { still: { x: r.points.reduce((s, p) => s + p.x, 0) / m, y: r.points.reduce((s, p) => s + p.y, 0) / m } }; } const map = outTime(c, L); return { k: K.smooth(r.points).map(p => ({ t: map(p.t), x: p.x, y: p.y, z: 1 })), ease: false, conf: r.conf, moved: r.moved };
}
async function renderClip(c, i, plan, asset, seg, target, dir, W, H, enc, signal, meta = {}) {
  const caps = await ff.capabilities(), tail = c.transition ? c.transition.dur : 0, D = c.dur + tail, info = asset.info || {}, look = P.LOOKS[c.look || plan.look], final = enc.id !== 'draft';
  const key = hash({ v: VER, c: { ...c, note: 0, volume: 0, jcut: 0, layout: 0 }, a: asset.path, W, H, fps: plan.fps, look: c.look || plan.look, ls: plan.look_strength, m: plan.match_colors ? target : 0, q: enc.id });
  const out = path.join(dir, `c_${key}.mp4`); if (await exists(out)) return { file: out, cached: true, meta: await fsp.readFile(out + '.json', 'utf8').then(JSON.parse, () => ({})) };
  const tmp = tmpOf(out), img = asset.kind === 'image', L = (D - c.freeze) * P.avgSpeed(c), pre = [], hdr = info.hdr && caps.zscale, iw = info.w || W, ih = info.h || H;
  const input = img ? ['-loop', '1', '-framerate', String(plan.fps), '-t', f(D + .1), '-i', asset.file] : ['-ss', f(c.in), '-t', f(L + .25), '-i', asset.file], extra = [];
  if (hdr) pre.push(TONEMAP);
  if (c.stabilize && !img) {
    if (caps.vidstab) { const trf = path.join(dir, `s_${key}.trf`); await ff.run([...input, '-an', '-vf', `${hdr ? TONEMAP + ',' : ''}vidstabdetect=shakiness=6:accuracy=12:result='${esc(trf)}'`, '-f', 'null', '-'], { signal }); pre.push(`vidstabtransform=input='${esc(trf)}':smoothing=18:optzoom=1:interpol=bicubic`); }
    else if (caps.deshake) pre.push('deshake=rx=32:ry=32:edge=mirror');
  }
  if (c.denoise) pre.push('hqdn3d=3:2.2:5:4');
  if (c.flip) pre.push('hflip');
  if (c.rotate) pre.push(`rotate=${f(c.rotate)}*PI/180:ow='rotw(0)':oh='roth(0)',crop=iw*${f(1 - Math.abs(c.rotate) * .022)}:ih*${f(1 - Math.abs(c.rotate) * .022)}`);
  // الزمن: سرعة ثابتة أو متغيرة، ضبابية حركة للسريع، وتدفق بصري للبطيء (يولّد الإطارات الناقصة من حركة المشهد)
  const time = [], R = c.ramp ? P.RAMPS[c.ramp] : [c.speed], src = info.fps || 30, slow = !img && src * Math.min(...R) < plan.fps * .72, fast = Math.max(...R) >= 1.6, calm = !seg || (seg.motion < 10 && seg.shake < 1.8);
  if (!img) {
    if (fast && final) { const k = Math.max(2, Math.min(6, Math.round(Math.max(...R) * src / plan.fps))), d = L / R.length, on = R.map((s, q) => s >= 1.5 ? [q * d, (q + 1) * d] : null).filter(Boolean); time.push(`setpts=PTS-STARTPTS,tmix=frames=${k}${c.ramp ? `:enable='${on.map(([a, b]) => `between(t,${f(a)},${f(b)})`).join('+')}'` : ''}`); }
    time.push(c.ramp ? rampExpr(c.ramp, L) : `setpts=(PTS-STARTPTS)/${f(c.speed)}`); if (slow && caps.minterpolate && final) time.push(calm ? `minterpolate=fps=${plan.fps}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1:scd=none` : `minterpolate=fps=${plan.fps}:mi_mode=blend`);
  }
  time.push(`fps=${plan.fps}`, `tpad=stop_mode=clone:stop_duration=${f(c.freeze ? c.freeze + .3 : meta.cell ? D : .5)}`);
  let graph;
  if (c.fit === 'blur') { // المشهد كامل على خلفية مموهة منه
    graph = [...pre, ...time].join(',') + `,split[a][b];[a]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=${Math.round(W / 26)}:2,eq=brightness=-0.12:saturation=0.85[bg];[b]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1`; if (c.zoom) graph += ',' + zoomF(c.zoom, D, plan.fps);
  } else {
    const pa = await pathOf(c, asset, seg, L, D, info, caps, signal), cover = Math.max(W / iw, H / ih), zmax = pa && pa.k ? Math.max(...pa.k.map(q => q.z || 1)) : 1, sc = Math.max(cover, Math.min(Math.max(cover, 1), cover * zmax)), fw = even(iw * sc), fh = even(ih * sc), ww = W * sc / cover, wh = H * sc / cover;
    if (pa && pa.k && !c.rotate) { // الكاميرا تتحرك: نقص الجزء اللي تمر عليه بس، وبعدها نتحرك داخله بدقة أقل من البكسل
      let k = pa.k; if (!c.keys && c.zoom && c.zoom !== 'left' && c.zoom !== 'right') { const T0 = k[0].t, T1 = k[k.length - 1].t; k = k.map(q => { const u = (q.t - T0) / Math.max(.1, T1 - T0); return { ...q, z: 1 + .07 * (c.zoom === 'in' ? u : 1 - u) }; }); }
      const q = k.map(p => { const hw = ww / p.z / 2, hh = wh / p.z / 2; return { t: p.t, hw, hh, cx: Math.max(hw, Math.min(fw - hw, p.x * fw)), cy: Math.max(hh, Math.min(fh - hh, p.y * fh)) }; }), bx = Math.max(0, Math.floor(Math.min(...q.map(p => p.cx - p.hw)) / 2) * 2 - 2), by = Math.max(0, Math.floor(Math.min(...q.map(p => p.cy - p.hh)) / 2) * 2 - 2), bw = Math.min(fw - bx, even(Math.max(...q.map(p => p.cx + p.hw)) - bx + 4)), bh = Math.min(fh - by, even(Math.max(...q.map(p => p.cy + p.hh)) - by + 4));
      const g = q.map(p => ({ t: p.t, l: p.cx - p.hw - bx, r: p.cx + p.hw - bx, u: p.cy - p.hh - by, d: p.cy + p.hh - by })), E = n => curve(g, n, plan.fps, pa.ease); graph = [...pre, `scale=${fw}:${fh}:flags=lanczos,crop=${bw}:${bh}:${bx}:${by}`, ...time, 'setsar=1', `perspective=x0='${E('l')}':y0='${E('u')}':x1='${E('r')}':y1='${E('u')}':x2='${E('l')}':y2='${E('d')}':x3='${E('r')}':y3='${E('d')}':sense=source:interpolation=cubic:eval=frame`, `scale=${W}:${H}:flags=lanczos,setsar=1`].join(',');
      meta.path = q.map(p => ({ t: p.t, cx: p.cx, cy: p.cy, hw: p.hw, hh: p.hh, fw, fh }));
    } else {
      const fo = pa && pa.still ? pa.still : c.focus; graph = [...pre, `scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H}:x='max(0,min(iw-ow,iw*${f(fo.x)}-ow/2))':y='max(0,min(ih-oh,ih*${f(fo.y)}-oh/2))'`, ...time, 'setsar=1'].join(',');
      if (c.isolate && !img && !c.stabilize && !c.rotate && !c.flip) { // عزل العنصر: الخلفية تتموه أو تغمق وراه
        const m = await maskTrack(asset, c.in, L, dir, key, signal); if (m) { extra.push('-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${m.size}x${m.size}`, '-framerate', f(m.fps), '-i', m.file); graph += `,format=yuv420p,split[f0][b0];[1:v]scale=${fw}:${fh}:flags=bicubic,crop=${W}:${H}:x='max(0,min(iw-ow,iw*${f(fo.x)}-ow/2))':y='max(0,min(ih-oh,ih*${f(fo.y)}-oh/2))',${c.ramp ? rampExpr(c.ramp, L) : `setpts=(PTS-STARTPTS)/${f(c.speed)}`},framerate=fps=${plan.fps},tmix=frames=5,tpad=stop_mode=clone:stop_duration=2,curves=all='0/0 0.25/0 0.65/1 1/1',gblur=sigma=${Math.round(W / 150)},format=gray[mk];[b0]${c.isolate === 'dark' ? `gblur=sigma=${Math.round(W / 110)},eq=brightness=-0.22:saturation=0.55` : `gblur=sigma=${Math.round(W / 48)}:steps=2,eq=brightness=-0.04`}[b1];[f0][mk]alphamerge[f1];[b1][f1]overlay=shortest=0:format=auto,setsar=1`; meta.isolated = true; } }
      if (c.zoom) graph += ',' + zoomF(c.zoom, D, plan.fps); meta.path = [{ t: 0, cx: Math.max(ww / 2, Math.min(fw - ww / 2, fo.x * fw)), cy: Math.max(wh / 2, Math.min(fh - wh / 2, fo.y * fh)), hw: ww / 2, hh: wh / 2, fw, fh }];
    }
  }
  const mt = plan.match_colors || c.exposure ? matchFilter(asset, seg, plan.match_colors ? target : null, c.exposure) : ''; if (mt) graph += ',' + mt;
  if (c.warmth) graph += `,colortemperature=temperature=${Math.round(6500 - c.warmth * (c.warmth > 0 ? 1700 : 2600))}:pl=0.7`;
  if (look && look.f) graph += plan.look_strength < .99 ? `,split[o][g];[g]${look.f}[gg];[o][gg]blend=all_mode=normal:all_opacity=${f(1 - plan.look_strength)}` : ',' + look.f;
  graph += ',format=yuv420p';
  await ff.run([...input, ...extra, '-an', '-filter_complex', `[0:v]${graph}[v]`, '-map', '[v]', '-frames:v', String(Math.round(D * plan.fps)), ...enc.mid, '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', tmp], { signal });
  if (meta.path) await fsp.writeFile(out + '.json', JSON.stringify({ path: meta.path, isolated: meta.isolated })); await fsp.rename(tmp, out); return { file: out, cached: false, meta };
}
// حركة كاميرا ناعمة بدقة أقل من البكسل
function zoomF(zoom, D, fps) { const N = Math.max(2, Math.round(D * fps)), z = Math.min(.12, .028 * D + .03), e = `(0.5-0.5*cos(PI*min(on/${N},1)))`; let m, dx = '0'; if (zoom === 'in') m = `${f(z / 2)}*${e}`; else if (zoom === 'out') m = `${f(z / 2)}*(1-${e})`; else { m = f(z / 2); dx = `${zoom === 'left' ? '-' : ''}${f(z / 2)}*(2*${e}-1)`; } const l = `W*(${m}+${dx})`, r = `W*(1-(${m})+${dx})`, t = `H*(${m})`, b = `H*(1-(${m}))`; return `perspective=x0='${l}':y0='${t}':x1='${r}':y1='${t}':x2='${l}':y2='${b}':x3='${r}':y3='${b}':sense=source:interpolation=cubic:eval=frame`; }
// أقنعة العنصر على طول اللقطة (3 بالثانية) من الرؤية المحلية. ترجع null لو ما فيه عنصر واضح
async function maskTrack(asset, start, L, dir, key, signal) { const V = require('../vision'), n = Math.max(2, Math.min(18, Math.ceil(L * 3) + 1)), file = path.join(dir, `m_${key}.gray`), parts = []; let good = 0, size = 320; for (let i = 0; i < n; i++) { if (signal && signal.aborted) throw new ff.Cancelled(); const m = await V.mask(asset.file, { at: Math.max(0, start + Math.min(L - .05, L * i / (n - 1))) }).catch(() => null); if (!m) return null; size = m.size; if (V.focus(m)) good++; parts.push(Buffer.from(m.data)); } if (good < n * .7) return null; await fsp.writeFile(file, Buffer.concat(parts)); return { file, size, fps: (n - 1) / L }; }

// زاوية مدورة بحواف ناعمة + ظلها (صور رمادية نبنيها بأنفسنا)
async function cardMask(w, h, r, file) { if (await exists(file)) return file; const b = Buffer.alloc(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const dx = Math.max(r - x - .5, x + .5 - (w - r), 0), dy = Math.max(r - y - .5, y + .5 - (h - r), 0); b[y * w + x] = Math.max(0, Math.min(255, (r - Math.hypot(dx, dy) + .5) * 255)); } await fsp.writeFile(file, Buffer.concat([Buffer.from(`P5\n${w} ${h}\n255\n`), b])); return file; }
/** شاشة مقسومة أو صورة داخل صورة: كل خانة لقطة كاملة المعالجة، وتدخل بحركة هادية */
async function renderLayout(c, i, plan, by, segOf, target, dir, W, H, enc, signal) {
  const type = c.layout.type, D = c.dur + (c.transition ? c.transition.dur : 0), v = H >= W, gap = even(Math.min(W, H) * .01), cells = []; const put = (x, y, w, h) => cells.push({ x: Math.round(x / 2) * 2, y: Math.round(y / 2) * 2, w: even(w), h: even(h) });
  if (type === 'pip') { put(0, 0, W, H); const w = v ? W * .4 : W * .27, h = v ? w * 1.25 : w * .72, mx = W * .05, my = H * (v ? .1 : .06), p = c.layout.pos; put(/l$/.test(p) ? mx : W - mx - w, /^t/.test(p) ? my : H - my * (v ? 2.1 : 1) - h, w, h); }
  else if (type === 'grid4') for (let k = 0; k < 4; k++) put((k % 2) * (W + gap) / 2, (k >> 1) * (H + gap) / 2, (W - gap) / 2, (H - gap) / 2); else { const n = type === 'split3' ? 3 : 2; for (let k = 0; k < n; k++) v ? put(0, k * (H + gap) / n, W, (H - gap * (n - 1)) / n) : put(k * (W + gap) / n, 0, (W - gap * (n - 1)) / n, H); }
  const base = { speed: 1, ramp: null, fit: 'crop', stabilize: false, flip: false, freeze: 0, denoise: false, volume: 0, jcut: 0, look: c.look, exposure: 0, warmth: c.warmth, rotate: 0, track: false, isolate: null }, subs = [{ ...c, layout: undefined }, ...c.layout.with.map((q, k) => ({ ...base, ...q, dur: c.dur, transition: c.transition, zoom: k % 2 ? 'out' : 'in' }))], files = []; for (const [k, s] of subs.entries()) files.push((await renderClip(s, i, plan, by.get(s.asset), segOf(s), target, dir, cells[k].w, cells[k].h, enc, signal, { cell: true })).file);
  const quick = /^(fast|trend|cars|travel)$/.test(plan.style), key = hash({ v: VER, files, cells, D, fps: plan.fps, quick, q: enc.id, W, H }), out = path.join(dir, `l_${key}.mp4`); if (await exists(out)) return { file: out, cached: true }; const tmp = tmpOf(out), a = files.flatMap(x => ['-i', x]), g = [`color=c=black:s=${W}x${H}:r=${plan.fps}:d=${f(D)},format=yuv420p[z0]`]; let ni = files.length;
  for (const [k, cl] of cells.entries()) {
    const st = k * (quick ? .07 : .14), e = `pow(1-min(max(t-${f(st)},0)/${quick ? .38 : .7},1),3)`, side = k % 2 ? -1 : 1; if (type === 'pip' && !k) { g.push(`[0:v]setpts=PTS-STARTPTS[c0]`, `[z0][c0]overlay=0:0[z1]`); continue; }
    if (type === 'pip') { const r = Math.round(cl.w * .09), mf = await cardMask(cl.w, cl.h, r, path.join(dir, `r_${cl.w}x${cl.h}.pgm`)), sh = Math.round(cl.w * .12); a.push('-loop', '1', '-framerate', String(plan.fps), '-t', f(D + .2), '-i', mf); g.push(`[${ni}:v]format=gray,split[ma][mb]`, `[1:v]setpts=PTS-STARTPTS,format=yuv420p[p1]`, `[p1][ma]alphamerge,fade=t=in:st=0.25:d=0.4:alpha=1[pc]`, `[mb]pad=${cl.w + sh * 2}:${cl.h + sh * 2}:${sh}:${sh}:black,gblur=sigma=${Math.round(sh / 2.4)},lut=y=val*0.55[ms]`, `color=c=black:s=${cl.w + sh * 2}x${cl.h + sh * 2}:r=${plan.fps}:d=${f(D)},format=yuv420p[bk]`, `[bk][ms]alphamerge,fade=t=in:st=0.25:d=0.4:alpha=1[sd]`, `[z1][sd]overlay=${cl.x - sh}:${cl.y - sh + Math.round(sh * .35)}:shortest=0[zs]`, `[zs][pc]overlay=x=${cl.x}:y='${cl.y}+${Math.round(H * .03)}*pow(1-min(max(t-0.25,0)/0.7,1),3)'[z2]`); ni++; continue; }
    g.push(`[${k}:v]setpts=PTS-STARTPTS${quick ? '' : `,format=yuva420p,fade=t=in:st=${f(st)}:d=0.35:alpha=1`}[c${k}]`, `[z${k}][c${k}]overlay=x='${v ? `${cl.x}+${side}*${quick ? W : Math.round(W * .07)}*${e}` : cl.x}':y='${v ? cl.y : `${cl.y}+${side}*${quick ? H : Math.round(H * .07)}*${e}`}':eof_action=repeat[z${k + 1}]`);
  }
  await ff.run([...a, '-filter_complex', g.join(';'), '-map', `[z${cells.length}]`, '-an', '-frames:v', String(Math.round(D * plan.fps)), ...enc.mid, tmp], { signal }); await fsp.rename(tmp, out); return { file: out, cached: false };
}

// بطاقة النهاية: آخر مشهد مموه وداكن (أو لون العلامة) — النصوص تنكتب فوقه مع باقي النصوص، والشعار يدخل بحركته
async function renderOutro(plan, lastFile, lastDur, dir, W, H, enc, logoAsset, signal) {
  const o = plan.outro, key = hash({ v: VER, o: { ...o, title: 0, subtitle: 0, cta: 0 }, lastFile, W, H, fps: plan.fps, q: enc.id, l: logoAsset && logoAsset.path }), out = path.join(dir, `o_${key}.mp4`); if (await exists(out)) return out;
  const tmp = tmpOf(out), a = [], N = Math.round(o.dur * plan.fps); let g;
  if (o.color) { a.push('-f', 'lavfi', '-i', `color=c=0x${o.color.slice(1)}:s=${W}x${H}:r=${plan.fps}:d=${f(o.dur)}`); g = `[0:v]vignette=PI/5,format=yuv420p[b]`; }
  else { const fr = path.join(dir, `o_${key}.png`); await ff.run(['-ss', f(Math.max(0, lastDur - .15)), '-i', lastFile, '-frames:v', '1', fr], { signal }).catch(() => ff.run(['-i', lastFile, '-frames:v', '1', fr], { signal })); a.push('-loop', '1', '-framerate', String(plan.fps), '-t', f(o.dur + .2), '-i', fr); g = `[0:v]scale=${W}:${H},split[sa][sb];[sa]boxblur=${Math.round(W / 24)}:3,eq=brightness=-0.33:saturation=0.7,vignette=PI/4.4[bl];[sb]format=rgba,fade=t=out:st=0:d=0.45:alpha=1[sh];[bl][sh]overlay=format=auto,format=yuv420p[b]`; }
  if (logoAsset) {
    a.push('-loop', '1', '-framerate', String(plan.fps), '-t', f(o.dur + .2), '-i', logoAsset.file); const s = even(Math.min(W, H) * .34), an = o.logo_anim || 'fade', q = (st, d) => `min(max(t-${st},0)/${d},1)`; let L = `[1:v]scale=${s}:${s}:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba`, y = 'H*0.37-h/2';
    if (an === 'sweep') L += `,split[l0][l1];[l1]geq=r=255:g=255:b=255:a='alpha(X,Y)*0.85*exp(-pow((X+Y*0.45-(T-0.55)*W*1.9)/(W*0.13),2))'[sw];[l0][sw]overlay=format=auto,scale=w='iw*(0.93+0.07*(1-pow(1-${q(.1, 1.3)},3)))':h=-1:eval=frame:flags=bicubic,fade=t=in:st=0.1:d=0.55:alpha=1[l]`;
    else if (an === 'zoom') L += `,split[l0][l1];[l1]gblur=sigma=${Math.round(s / 26)},fade=t=out:st=0.35:d=0.4:alpha=1[lb];[l0]fade=t=in:st=0.3:d=0.4:alpha=1[ls];[lb][ls]overlay=format=auto,scale=w='iw*(1.32-0.32*(1-pow(1-${q(.05, .95)},3)))':h=-1:eval=frame:flags=bicubic,fade=t=in:st=0.05:d=0.35:alpha=1[l]`;
    else { L += `,fade=t=in:st=0.15:d=${an === 'rise' ? .65 : .5}:alpha=1[l]`; if (an === 'rise') y += `+${Math.round(H * .035)}*pow(1-${q(.15, .95)},3)`; }
    g += `;${L};[b][l]overlay=x='(W-w)/2':y='${y}':shortest=0:eval=frame,format=yuv420p[v]`;
  } else g += ';[b]null[v]';
  await ff.run([...a, '-filter_complex', g, '-map', '[v]', '-frames:v', String(N), '-an', ...enc.mid, tmp], { signal }); await fsp.rename(tmp, out); return out;
}

// تعليق صوتي من نص: كل سطر ملف لحاله (كاش)، والوقت ينزاح لو السطر اللي قبله طوّل
async function voiceLines(plan, dir, signal) {
  const vo = plan.voiceover; if (!vo || !vo.lines) return []; const LV = require('../localvoice'), out = []; let free = 0; await fsp.mkdir(dir, { recursive: true }); for (const l of vo.lines) { if (signal && signal.aborted) throw new ff.Cancelled(); const file = path.join(dir, `vo_${hash({ t: l.text, v: vo.voice, g: vo.lang })}.mp3`); if (!(await exists(file))) { const b = await LV.say(l.text, { ...LV.voice(vo.voice, vo.lang), hq: true }); const ft = tmpOf(file); await fsp.writeFile(ft, b); await fsp.rename(ft, file); } const d = (await ff.probe(file)).duration, start = Math.max(l.start, free ? free + .12 : 0); free = start + d; out.push({ file, start, dur: d, text: l.text }); } return out;
}
async function buildAudio(plan, assets, dir, { music, signal, lines = [] }) {
  const by = new Map(assets.map(a => [Number(a.id), a])), args = [], fc = [], voice = [], other = []; let n = 0, t = 0; const T = plan.duration, ST = 'aresample=48000,aformat=channel_layouts=stereo', outAt = plan.outro ? T - plan.outro.dur : null;
  plan.clips.forEach((c, i) => {
    const a = by.get(c.asset), start = t; t += c.dur; if (!c.volume || !a.info || !a.info.audio) return;
    const sp = P.avgSpeed(c), lead = Math.max(0, Math.min(c.jcut, start, c.in / sp)), tail = c.jcut < 0 ? -c.jcut : 0, len = Math.min(c.dur + lead + tail, T - start + lead); // J-cut: الصوت يسبق الصورة، L-cut: يكمل بعدها
    const m = ((a.analysis || {}).audio || {}).mean_db, talk = ((a.analysis || {}).speech || []).length > 0, lvl = Number.isFinite(m) && m > -60 ? Math.max(-9, Math.min(14, (talk ? -20 : -25) - m)) : 0; // كل المقاطع على مستوى واحد
    args.push('-ss', f(c.in - lead * sp), '-t', f(len * sp), '-i', a.file); let s = sp; const tempo = []; while (s > 2) { tempo.push('atempo=2'); s /= 2; } while (s < .5) { tempo.push('atempo=0.5'); s /= .5; } if (Math.abs(s - 1) > .01) tempo.push(`atempo=${f(s)}`);
    // تنظيف: ضوضاء وطنين، تخفيف الصدى ببوابة هادية، وإبراز الكلام
    const cl = plan.clean_voice ? `,highpass=f=75,afftdn=nr=${talk ? 14 : 9}:nf=-32${talk ? ',agate=threshold=0.018:ratio=1.8:range=0.18:attack=6:release=190:knee=4,equalizer=f=260:t=q:w=1.1:g=-2.2,equalizer=f=3100:t=q:w=1.1:g=2.4,deesser=i=0.25' : ''}` : '';
    fc.push(`[${n}:a]${ST}${tempo.length ? ',' + tempo.join(',') : ''}${cl},volume=${f(c.volume)},volume=${f(lvl)}dB${talk ? ',acompressor=threshold=-22dB:ratio=2.6:attack=8:release=170:makeup=1.4' : ''},afade=t=in:d=0.06:curve=hsin,afade=t=out:st=${f(Math.max(0, len - .1))}:d=0.1:curve=hsin,adelay=${Math.round((start - lead) * 1000)}:all=1[c${i}]`); voice.push(`[c${i}]`); n++;
  });
  const VF = 'highpass=f=80,equalizer=f=240:t=q:w=1:g=-1.5,equalizer=f=3400:t=q:w=1.1:g=2,acompressor=threshold=-20dB:ratio=3:attack=8:release=160:makeup=2';
  if (plan.voiceover && plan.voiceover.asset) { const a = by.get(plan.voiceover.asset); args.push('-i', a.file); fc.push(`[${n}:a]${ST},highpass=f=80,afftdn=nr=10:nf=-34,${VF},volume=${f(plan.voiceover.volume * 1.3)},adelay=${Math.round(plan.voiceover.start * 1000)}:all=1[vo]`); voice.push('[vo]'); n++; }
  lines.forEach((l, k) => { args.push('-i', l.file); fc.push(`[${n}:a]${ST},${VF},volume=${f((plan.voiceover.volume || 1) * 1.35)},adelay=${Math.round(l.start * 1000)}:all=1[vl${k}]`); voice.push(`[vl${k}]`); n++; });
  const fx = async (type, at, vol) => { const sf = path.join(dir, `fx2_${type}.wav`); if (!(await exists(sf))) { const st = tmpOf(sf); M.sfx(st, type); await fsp.rename(st, sf); } args.push('-i', sf); fc.push(`[${n}:a]${ST},volume=${vol},adelay=${Math.round(Math.max(0, at) * 1000)}:all=1[w${n}]`); other.push(`[w${n}]`); n++; };
  if (plan.sfx) { let k = 0; t = 0; for (const c of plan.clips) { t += c.dur; if (c.transition && /^(whip|zoom|slide|slideup|mask)$/.test(c.transition.type) && k++ < 8) await fx('whoosh', t - .2, .24); } if (plan.outro && plan.outro.logo && plan.outro.logo_anim === 'sweep') await fx('shine', outAt + .5, .16); if (plan.outro && !(music && plan.music && plan.music.mood) && !/^(asmr|documentary|ugc|minimal)$/.test(plan.style)) await fx('impact', outAt, .3); }
  let mus = null;
  if (music && plan.music) {
    let file, ss = 0; if (plan.music.asset) { file = by.get(plan.music.asset).file; ss = plan.music.start || 0; } else { // تنفتح على قطع حقيقي وتختم على بطاقة النهاية
      let s = 0, drop = null, bd = 1e9; for (const c of plan.clips.slice(0, -1)) { s += c.dur; const d = Math.abs(s - Math.min(7, T * .2)); if (d < bd) { bd = d; drop = s; } } const spec = { v: 2, m: plan.music.mood, b: plan.music.bpm, T: Math.round(T * 100) / 100, drop: Math.round((drop || 0) * 100) / 100, o: outAt === null ? null : Math.round(outAt * 100) / 100 }; file = path.join(dir, `m_${hash(spec)}.wav`); if (!(await exists(file))) { const ft = tmpOf(file); M.generate(ft, { mood: spec.m, bpm: spec.b, duration: spec.T, drop: spec.drop || undefined, outroAt: spec.o || undefined }); await fsp.rename(ft, file); } }
    args.push(...(plan.music.asset ? ['-stream_loop', '-1'] : []), '-ss', f(ss), '-t', f(T + .5), '-i', file);
    fc.push(`[${n}:a]${ST},volume=${f(plan.music.volume * .62)}${plan.music.lift ? `,volume='1+${f(plan.music.lift.gain - 1)}*clip((t-${f(plan.music.lift.t)})/0.9,0,1)':eval=frame` : ''},afade=t=in:d=${plan.music.asset ? .35 : .06},afade=t=out:st=${f(Math.max(0, T - (plan.music.asset ? 1.6 : .9)))}:d=${plan.music.asset ? 1.6 : .9}:curve=qsin[mu]`); mus = '[mu]'; n++;
  }
  if (!n) return null;
  if (voice.length > 1) { fc.push(`${voice.join('')}amix=inputs=${voice.length}:normalize=0:dropout_transition=0[vx]`); } else if (voice.length) fc.push(`${voice[0]}anull[vx]`);
  const mix = [...other];
  if (voice.length && mus && plan.music.duck) { fc.push('[vx]asplit[v1][v2]', `[v2]apad=whole_dur=${f(T)}[key]`, `${mus}[key]sidechaincompress=threshold=0.025:ratio=9:attack=25:release=420:makeup=1[md]`); mix.push('[v1]', '[md]'); } else { if (voice.length) mix.push('[vx]'); if (mus) mix.push(mus); }
  fc.push(`${mix.join('')}amix=inputs=${mix.length}:normalize=0:dropout_transition=0,apad=whole_dur=${f(T)},atrim=0:${f(T)}[a]`);
  const out = path.join(dir, `a_${hash({ v: VER, plan: { ...plan, texts: 0, look: 0 }, music, lines, files: assets.map(a => a.path) })}.m4a`); if (await exists(out)) return out;
  // مستوى الصوت على مرحلتين: نقيس ثم نضبط بالضبط (‎-14 LUFS) بدون ما يتذبذب
  const raw = tmpOf(out, '.wav'), tmp = tmpOf(out); await ff.run([...args, '-filter_complex', fc.join(';'), '-map', '[a]', '-c:a', 'pcm_f32le', '-t', f(T), raw], { signal });
  try { const LN = 'loudnorm=I=-14:TP=-1.5:LRA=11', { stderr } = await ff.run(['-i', raw, '-af', LN + ':print_format=json', '-f', 'null', '-'], { signal }), m = JSON.parse((stderr.match(/\{\s*"input_i"[\s\S]*?\}/) || ['{}'])[0]), I = Number(m.input_i); if (!(I > -60)) { await ff.run(['-i', raw, '-c:a', 'aac', '-b:a', '192k', tmp], { signal }); } else { const gain = Math.min(-14 + (plan.level || 0) - I, 24), need = Number(m.input_tp) + gain > -1.5; await ff.run(['-i', raw, '-af', `${need ? `volume=${f(gain)}dB,alimiter=limit=0.82:attack=4:release=90:level=disabled` : `volume=${f(gain)}dB`},aresample=48000`, '-c:a', 'aac', '-b:a', '256k', '-t', f(T), tmp], { signal }); } } finally { await fsp.unlink(raw).catch(() => {}); }
  await fsp.rename(tmp, out); return out;
}

/** يرندر الخطة لملف نهائي. opts: quality, music, text, captions, onProgress */
async function render(plan, assets, dir, outFile, opt = {}) {
  const { quality = '1080p', music = true, text = true, captions = true, signal, onProgress = () => {} } = opt; if (opt.fps) plan = { ...plan, fps: Number(opt.fps) };
  await fsp.mkdir(dir, { recursive: true }); const caps = await ff.capabilities(); if (!caps.ok) throw new Error(caps.error);
  const [W, H] = dims(plan.aspect, quality), by = new Map(assets.map(a => [Number(a.id), a])), draft = quality === 'draft';
  const enc = { id: draft ? 'draft' : 'full', mid: ['-c:v', 'libx264', '-preset', draft ? 'ultrafast' : 'veryfast', '-crf', draft ? '20' : '13', '-pix_fmt', 'yuv420p', '-video_track_timescale', '90000'] };
  const segOf = c => { const a = by.get(c.asset); return ((a.analysis && a.analysis.segments) || []).find(s => c.in >= s.start - .01 && c.in < s.end) || null; };
  const ss = plan.clips.map(c => segOf(c) || (by.get(c.asset).analysis || {}).avg).filter(Boolean), avg = g => ss.reduce((s, x) => s + g(x), 0) / ss.length; // هدف مطابقة الألوان = متوسط اللقطات المستخدمة
  const target = ss.length ? { bright: Math.max(70, Math.min(140, avg(x => x.bright))), rgb: [0, 1, 2].map(i => { const b = Math.max(70, Math.min(140, avg(x => x.bright))); return b + (avg(x => x.rgb[i]) * b / avg(x => x.bright) - b) * .68; }) } : null; // نقرب الهدف من الأبيض المتعادل شوي (توازن الأبيض)
  const files = [], paths = []; let cached = 0; const n = plan.clips.length;
  for (let i = 0; i < n; i++) { const c = plan.clips[i], a = by.get(c.asset); if (!a) throw new Error('مقطع ناقص #' + c.asset); onProgress(i / n * 62, `لقطة ${i + 1} من ${n}`); const r = await (c.layout ? renderLayout(c, i, plan, by, segOf, target, dir, W, H, enc, signal) : renderClip(c, i, plan, a, segOf(c), target, dir, W, H, enc, signal)).catch(e => { if (e.cancelled) throw e; throw new Error(`لقطة ${i + 1}: ${e.message}`); }); files.push(r.file); paths.push((r.meta || {}).path || null); if (r.cached) cached++; }
  if (plan.outro) { onProgress(63, 'بطاقة النهاية'); const l = plan.clips[n - 1]; files.push(await renderOutro(plan, files[n - 1], l.dur, dir, W, H, enc, plan.outro.logo ? by.get(plan.outro.logo) : null, signal)); }
  onProgress(66, 'هندسة الصوت'); let lines = [], voiceNote = null; if (plan.voiceover && plan.voiceover.lines) { onProgress(65, 'التعليق الصوتي'); try { lines = await voiceLines(plan, dir, signal); } catch (e) { if (e.cancelled) throw e; voiceNote = 'التعليق الصوتي ما انضاف: ' + e.message; } } const audio = await buildAudio(plan, assets, dir, { music, signal, lines });
  // التجميع: القطع المباشر بـ concat والانتقالات بـ xfade
  onProgress(72, 'التجميع والألوان النهائية'); const args = files.flatMap(x => ['-i', x]), fc = [], durs = plan.clips.map(c => c.dur).concat(plan.outro ? [plan.outro.dur] : []);
  files.forEach((_, i) => fc.push(`[${i}:v]settb=AVTB,fps=${plan.fps},setpts=PTS-STARTPTS[v${i}]`)); let cur = '[v0]', acc = durs[0], run = ['[v0]'];
  for (let i = 1; i < files.length; i++) { const tr = plan.clips[i - 1] && plan.clips[i - 1].transition; if (tr && i <= n - 1 + (plan.outro ? 1 : 0)) { if (run.length > 1) { fc.push(`${run.join('')}concat=n=${run.length}:v=1:a=0,settb=AVTB,fps=${plan.fps}[k${i}]`); run = [`[k${i}]`]; } fc.push(`${run[0]}[v${i}]xfade=transition=${P.TRANS[tr.type][0]}:duration=${f(tr.dur)}:offset=${f(acc)},settb=AVTB,fps=${plan.fps}[x${i}]`); run = [`[x${i}]`]; } else run.push(`[v${i}]`); acc += durs[i]; }
  if (run.length > 1) { fc.push(`${run.join('')}concat=n=${run.length}:v=1:a=0[kk]`); cur = '[kk]'; } else cur = run[0];
  const post = []; if (!draft) post.push('unsharp=5:5:0.35:5:5:0'); if (plan.vignette) post.push(`vignette=a=${f(plan.vignette * .85)}:mode=forward`); if (plan.grain && !draft) post.push(`noise=alls=${Math.round(plan.grain)}:allf=t`);
  if (plan.letterbox) { const bh = Math.max(0, Math.round((H - (W > H ? W / 2.39 : H * .78)) / 2)); if (bh > 0) post.push(`drawbox=0:0:iw:${bh}:black:fill`, `drawbox=0:ih-${bh}:iw:${bh}:black:fill`); }
  fc.push(`${cur}${post.length ? post.join(',') : 'null'}[p]`); let v = '[p]', ni = files.length;
  if (plan.logo) { const l = by.get(plan.logo.asset); args.push('-i', l.file); const s = Math.round(W * plan.logo.size), mg = Math.round(W * .05), top = Math.round(H * (H > W ? .075 : .05)), x = /l$/.test(plan.logo.pos) ? mg : `W-w-${mg}`, y = /^t/.test(plan.logo.pos) ? top : `H-h-${top}`; const bodyEnd = plan.duration - (plan.outro ? plan.outro.dur : 0); fc.push(`[${ni}:v]scale=${s}:-1:flags=lanczos,format=rgba,colorchannelmixer=aa=${f(plan.logo.opacity)}[lg];${v}[lg]overlay=${x}:${y}:enable='between(t,${plan.logo.when === 'end' ? f(Math.max(0, bodyEnd - 3)) : 0},${f(bodyEnd)})'[lo]`); v = '[lo]'; ni++; }
  if ((text || captions) && caps.ass) { const follow = text ? await followTexts(plan, by, segOf, paths, W, H, signal) : null, cap = plan.captions && lines.length && !(plan.captions.lines || []).length ? { ...plan, captions: { ...plan.captions, lines: scriptLines(lines) } } : plan, ass = buildAss(cap, W, H, { text, captions, follow }); if (ass) { const af = path.join(dir, `t_${hash(ass)}.ass`); await fsp.writeFile(af, ass); fc.push(`${v}ass='${esc(af)}':fontsdir='${esc(FONTS)}'[tx]`); v = '[tx]'; } }
  fc.push(`${v}fade=t=in:d=0.25,fade=t=out:st=${f(Math.max(0, plan.duration - .45))}:d=0.45,format=yuv420p[vout]`);
  if (audio) args.push('-i', audio); const tmp = tmpOf(outFile);
  const rate = Math.round(Math.max(2500, W * H / (1080 * 1920) * 14000 * (plan.fps > 30 ? 1.4 : 1))); // جودة عالية بحجم يناسب المنصات
  const vc = caps.nvenc && !draft ? ['-c:v', 'h264_nvenc', '-preset', 'p6', '-cq', '19', '-b:v', '0', '-maxrate', rate + 'k', '-bufsize', rate * 2 + 'k'] : ['-c:v', 'libx264', '-preset', draft ? 'veryfast' : 'medium', '-crf', draft ? '25' : '18', '-maxrate', rate + 'k', '-bufsize', rate * 2 + 'k', '-profile:v', 'high'];
  await ff.run([...args, '-filter_complex', fc.join(';'), '-map', '[vout]', ...(audio ? ['-map', `${ni}:a`, '-c:a', 'copy'] : []), ...vc, '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-t', f(plan.duration), '-movflags', '+faststart', '-metadata', `title=${plan.title}`, tmp], { signal, onTime: s => onProgress(72 + Math.min(1, s / plan.duration) * 27, 'الرندر النهائي') });
  await fsp.rename(tmp, outFile); return { w: W, h: H, duration: plan.duration, cached, clips: n, voice: lines.length, voiceNote };
}
// نص يلحق عنصر: نحول مكان العنصر من المقطع لمكانه على الشاشة
async function followTexts(plan, by, segOf, paths, W, H, signal) {
  const out = new Map(); for (const [i, x] of plan.texts.entries()) { if (!x.follow) continue; let t = 0, k = -1; for (const [q, c] of plan.clips.entries()) { if (x.start < t + c.dur - .05) { k = q; break; } t += c.dur; } if (k < 0) continue; const c = plan.clips[k], a = by.get(c.asset), w = paths[k]; if (!w || c.layout || a.kind !== 'video') continue; const L = c.dur * P.avgSpeed(c), sg = segOf(c), r = await K.follow(a.file, c.in, L, c.focus, a.info, { signal, at: sg ? Math.max(0, Math.min(L, (sg.start + sg.end) / 2 - c.in)) : L / 2 }).catch(() => null); if (!r) continue;
    const s = K.smooth(r.points, { tau: .12, knots: Math.max(6, Math.round(c.dur * 8)) }), map = outTime(c, L), at = tt => { let j = 0; while (j < w.length - 1 && w[j + 1].t <= tt) j++; const p = w[j], n = w[j + 1]; if (!n) return p; const u = Math.max(0, Math.min(1, (tt - p.t) / Math.max(.01, n.t - p.t))); return { cx: p.cx + (n.cx - p.cx) * u, cy: p.cy + (n.cy - p.cy) * u, hw: p.hw + (n.hw - p.hw) * u, hh: p.hh + (n.hh - p.hh) * u, fw: p.fw, fh: p.fh }; };
    x.end = Math.min(x.end, t + c.dur); out.set(i, s.map(p => { const tt = map(p.t), z = at(tt); return { t: t + tt, x: W / 2 + (p.x * z.fw - z.cx) / z.hw * W / 2, y: H / 2 + (p.y * z.fh - z.cy) / z.hh * H / 2 }; })); } return out;
}
// ترجمة من نص التعليق نفسه: الكلمات تتوزع على مدة السطر حسب طولها
function scriptLines(lines) { const out = []; for (const l of lines) { const w = l.text.split(/\s+/).filter(Boolean), sum = w.reduce((s, x) => s + x.length + 1.5, 0), d = Math.max(.3, l.dur - .15); let t = l.start + .05, cur = null; for (const x of w) { const q = d * (x.length + 1.5) / sum, o = { text: x, start: t, end: t + q }; if (!cur || cur.words.length >= 5 || /[.؟!?،,:]$/.test(cur.text)) { cur = { start: t, end: t + q, text: x, words: [o] }; out.push(cur); } else { cur.end = t + q; cur.text += ' ' + x; cur.words.push(o); } t += q; } } return out; }
// صورة غلاف من أفضل لحظة
async function cover(videoFile, at, out, signal) { await ff.run(['-ss', f(at), '-i', videoFile, '-frames:v', '1', '-q:v', '2', out], { signal }); }
module.exports = { render, cover, dims, FONTS, scriptLines, voiceLines };
