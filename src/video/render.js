// الرندر الفعلي: كل لقطة تنعالج لحالها وتنحفظ (بصمة إعداداتها) ← التعديل يعيد رندر المتغير بس، والانقطاع يكمل من وين وقف.
const path = require('path'), fs = require('fs'), fsp = require('fs/promises'), crypto = require('crypto');
const ff = require('../ff'), P = require('./plan'), M = require('./music');
const { TONEMAP } = require('./analyze');
const { buildAss } = require('./text');
const FONTS = path.join(__dirname, '..', '..', 'assets', 'fonts');
const even = x => Math.max(2, Math.round(x / 2) * 2), f = x => (Math.round(x * 1000) / 1000).toString();
const hash = o => crypto.createHash('sha1').update(JSON.stringify(o)).digest('hex').slice(0, 16);
const esc = p => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
const exists = p => fsp.stat(p).then(s => s.size > 0, () => false);
const VER = 6; // نغيّره لو تغيرت طريقة معالجة اللقطة عشان الكاش القديم ما يُستخدم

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

async function renderClip(c, i, plan, asset, seg, target, dir, W, H, enc, signal) {
  const caps = await ff.capabilities(), tail = c.transition ? c.transition.dur : 0, D = c.dur + tail, info = asset.info || {}, look = P.LOOKS[c.look || plan.look];
  const key = hash({ v: VER, c: { ...c, note: 0, volume: 0, jcut: 0 }, a: asset.path, W, H, fps: plan.fps, look: c.look || plan.look, ls: plan.look_strength, m: plan.match_colors ? target : 0, q: enc.id });
  const out = path.join(dir, `c_${key}.mp4`); if (await exists(out)) return { file: out, cached: true };
  const tmp = out + `.${process.pid}.tmp.mp4`, ov = 1.0, img = asset.kind === 'image', L = (D - c.freeze) * P.avgSpeed(c), vf = [];
  const input = img ? ['-loop', '1', '-framerate', String(plan.fps), '-t', f(D + .1), '-i', asset.file] : ['-ss', f(c.in), '-t', f(L + .25), '-i', asset.file];
  if (info.hdr && caps.zscale) vf.push(TONEMAP);
  if (c.stabilize && !img) {
    if (caps.vidstab) { const trf = path.join(dir, `s_${key}.trf`); await ff.run([...input, '-an', '-vf', `${info.hdr && caps.zscale ? TONEMAP + ',' : ''}vidstabdetect=shakiness=6:accuracy=12:result='${esc(trf)}'`, '-f', 'null', '-'], { signal }); vf.push(`vidstabtransform=input='${esc(trf)}':smoothing=18:optzoom=1:interpol=bicubic`); }
    else if (caps.deshake) vf.push('deshake=rx=32:ry=32:edge=mirror');
  }
  if (c.denoise) vf.push('hqdn3d=3:2.2:5:4');
  if (c.flip) vf.push('hflip');
  if (c.rotate) vf.push(`rotate=${f(c.rotate)}*PI/180:ow='rotw(0)':oh='roth(0)',crop=iw*${f(1 - Math.abs(c.rotate) * .022)}:ih*${f(1 - Math.abs(c.rotate) * .022)}`);
  if (!img) vf.push(c.ramp ? rampExpr(c.ramp, L) : `setpts=(PTS-STARTPTS)/${f(c.speed)}`);
  const eff = (info.fps || 30) * P.avgSpeed(c); if (!img && eff < 18 && caps.minterpolate && enc.id !== 'draft') vf.push(`minterpolate=fps=${plan.fps}:mi_mode=blend`); // حركة بطيئة أنعم
  vf.push(`fps=${plan.fps}`);
  if (c.freeze) vf.push(`tpad=stop_mode=clone:stop_duration=${f(c.freeze + .3)}`); else vf.push('tpad=stop_mode=clone:stop_duration=0.5');
  let graph = vf.join(',');
  // إعادة التأطير: نقص حول مركز الاهتمام؛ أو خلفية مموهة لو المطلوب إظهار المشهد كامل
  if (c.fit === 'blur') graph += `,split[a][b];[a]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=${Math.round(W / 26)}:2,eq=brightness=-0.12:saturation=0.85[bg];[b]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2`;
  else graph += `,scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H}:x='max(0,min(iw-ow,iw*${f(c.focus.x)}-ow/2))':y='max(0,min(ih-oh,ih*${f(c.focus.y)}-oh/2))'`;
  graph += ',setsar=1';
  if (c.zoom) { // حركة كاميرا ناعمة بدقة أقل من البكسل
    const N = Math.max(2, Math.round(D * plan.fps)), z = Math.min(.12, .028 * D + .03), e = `(0.5-0.5*cos(PI*min(on/${N},1)))`; let m, dx = '0';
    if (c.zoom === 'in') m = `${f(z / 2)}*${e}`; else if (c.zoom === 'out') m = `${f(z / 2)}*(1-${e})`; else { m = f(z / 2); dx = `${c.zoom === 'left' ? '-' : ''}${f(z / 2)}*(2*${e}-1)`; }
    const l = `W*(${m}+${dx})`, r = `W*(1-(${m})+${dx})`, t = `H*(${m})`, b = `H*(1-(${m}))`;
    graph += `,perspective=x0='${l}':y0='${t}':x1='${r}':y1='${t}':x2='${l}':y2='${b}':x3='${r}':y3='${b}':sense=source:interpolation=cubic:eval=frame`;
  }
  const mt = plan.match_colors || c.exposure ? matchFilter(asset, seg, plan.match_colors ? target : null, c.exposure) : ''; if (mt) graph += ',' + mt;
  if (look && look.f) graph += plan.look_strength < .99 ? `,split[o][g];[g]${look.f}[gg];[o][gg]blend=all_mode=normal:all_opacity=${f(1 - plan.look_strength)}` : ',' + look.f;
  graph += ',format=yuv420p';
  await ff.run([...input, '-an', '-filter_complex', `[0:v]${graph}[v]`, '-map', '[v]', '-frames:v', String(Math.round(D * plan.fps)), ...enc.mid, '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', tmp], { signal });
  await fsp.rename(tmp, out); return { file: out, cached: false };
}

// بطاقة النهاية: آخر مشهد مموه وداكن (أو لون العلامة) — النصوص تنكتب فوقه مع باقي النصوص
async function renderOutro(plan, lastFile, lastDur, dir, W, H, enc, logoAsset, signal) {
  const o = plan.outro, key = hash({ v: VER, o: { ...o, title: 0, subtitle: 0, cta: 0 }, lastFile, W, H, fps: plan.fps, q: enc.id, l: logoAsset && logoAsset.path }), out = path.join(dir, `o_${key}.mp4`); if (await exists(out)) return out;
  const tmp = out + `.${process.pid}.tmp.mp4`, a = [], N = Math.round(o.dur * plan.fps); let g;
  if (o.color) { a.push('-f', 'lavfi', '-i', `color=c=0x${o.color.slice(1)}:s=${W}x${H}:r=${plan.fps}:d=${f(o.dur)}`); g = `[0:v]vignette=PI/5,format=yuv420p[b]`; }
  else { const fr = path.join(dir, `o_${key}.png`); await ff.run(['-ss', f(Math.max(0, lastDur - .15)), '-i', lastFile, '-frames:v', '1', fr], { signal }).catch(() => ff.run(['-i', lastFile, '-frames:v', '1', fr], { signal })); a.push('-loop', '1', '-framerate', String(plan.fps), '-t', f(o.dur + .2), '-i', fr); g = `[0:v]scale=${W}:${H},split[sa][sb];[sa]boxblur=${Math.round(W / 24)}:3,eq=brightness=-0.24:saturation=0.75[bl];[sb]format=rgba,fade=t=out:st=0:d=0.45:alpha=1[sh];[bl][sh]overlay=format=auto,format=yuv420p[b]`; }
  if (logoAsset) { a.push('-loop', '1', '-framerate', String(plan.fps), '-t', f(o.dur + .2), '-i', logoAsset.file); const s = Math.round(Math.min(W, H) * .34); g += `;[1:v]scale=${s}:${s}:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba,fade=t=in:st=0.15:d=0.5:alpha=1[l];[b][l]overlay=(W-w)/2:H*0.37-h/2:shortest=0,format=yuv420p[v]`; } else g += ';[b]null[v]';
  await ff.run([...a, '-filter_complex', g, '-map', '[v]', '-frames:v', String(N), '-an', ...enc.mid, tmp], { signal }); await fsp.rename(tmp, out); return out;
}

async function buildAudio(plan, assets, dir, { music, signal }) {
  const by = new Map(assets.map(a => [Number(a.id), a])), args = [], fc = [], voice = [], other = []; let n = 0, t = 0; const T = plan.duration;
  plan.clips.forEach((c, i) => {
    const a = by.get(c.asset), start = t; t += c.dur; if (!c.volume || !a.info || !a.info.audio) return;
    const sp = P.avgSpeed(c), lead = Math.max(0, Math.min(c.jcut, start, c.in / sp)), tail = c.jcut < 0 ? -c.jcut : 0, len = Math.min(c.dur + lead + tail, T - start + lead); // J-cut: الصوت يسبق الصورة، L-cut: يكمل بعدها
    args.push('-ss', f(c.in - lead * sp), '-t', f(len * sp), '-i', a.file); let s = sp; const tempo = []; while (s > 2) { tempo.push('atempo=2'); s /= 2; } while (s < .5) { tempo.push('atempo=0.5'); s /= .5; } if (Math.abs(s - 1) > .01) tempo.push(`atempo=${f(s)}`);
    fc.push(`[${n}:a]aresample=48000,aformat=channel_layouts=stereo${tempo.length ? ',' + tempo.join(',') : ''}${plan.clean_voice ? ',highpass=f=75,afftdn=nr=11:nf=-32' : ''},volume=${f(c.volume)},afade=t=in:d=0.05,afade=t=out:st=${f(Math.max(0, len - .08))}:d=0.08,adelay=${Math.round((start - lead) * 1000)}:all=1[c${i}]`); voice.push(`[c${i}]`); n++;
  });
  if (plan.voiceover) { const a = by.get(plan.voiceover.asset); args.push('-i', a.file); fc.push(`[${n}:a]aresample=48000,aformat=channel_layouts=stereo,highpass=f=80,afftdn=nr=10:nf=-34,acompressor=threshold=-20dB:ratio=3:attack=8:release=160:makeup=2,volume=${f(plan.voiceover.volume * 1.3)},adelay=${Math.round(plan.voiceover.start * 1000)}:all=1[vo]`); voice.push('[vo]'); n++; }
  if (plan.sfx) { const sf = path.join(dir, 'whoosh.wav'); let k = 0; t = 0; if (plan.clips.some(c => c.transition && /^(whip|zoom|slide|slideup|mask)$/.test(c.transition.type)) && !(await exists(sf))) M.sfx(sf); for (const c of plan.clips) { t += c.dur; if (c.transition && /^(whip|zoom|slide|slideup|mask)$/.test(c.transition.type) && k < 12) { args.push('-i', sf); fc.push(`[${n}:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.26,adelay=${Math.round(Math.max(0, t - .2) * 1000)}:all=1[w${k}]`); other.push(`[w${k}]`); k++; n++; } } }
  let mus = null;
  if (music && plan.music) {
    let file, ss = 0; if (plan.music.asset) { file = by.get(plan.music.asset).file; ss = plan.music.start || 0; } else { file = path.join(dir, `m_${hash({ m: plan.music.mood, b: plan.music.bpm, T: Math.ceil(T) })}.wav`); if (!(await exists(file))) { M.generate(file + '.tmp', { mood: plan.music.mood, bpm: plan.music.bpm, duration: Math.ceil(T) }); await fsp.rename(file + '.tmp', file); } }
    args.push(...(plan.music.asset ? ['-stream_loop', '-1'] : []), '-ss', f(ss), '-t', f(T + .5), '-i', file);
    fc.push(`[${n}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${f(plan.music.volume * .62)},afade=t=in:d=0.25,afade=t=out:st=${f(Math.max(0, T - 1.3))}:d=1.3[mu]`); mus = '[mu]'; n++;
  }
  if (!n) return null;
  if (voice.length > 1) { fc.push(`${voice.join('')}amix=inputs=${voice.length}:normalize=0:dropout_transition=0[vx]`); } else if (voice.length) fc.push(`${voice[0]}anull[vx]`);
  const mix = [...other];
  if (voice.length && mus && plan.music.duck) { fc.push('[vx]asplit[v1][v2]', `[v2]apad=whole_dur=${f(T)}[key]`, `${mus}[key]sidechaincompress=threshold=0.025:ratio=9:attack=25:release=420:makeup=1[md]`); mix.push('[v1]', '[md]'); } else { if (voice.length) mix.push('[vx]'); if (mus) mix.push(mus); }
  fc.push(`${mix.join('')}amix=inputs=${mix.length}:normalize=0:dropout_transition=0,apad=whole_dur=${f(T)},atrim=0:${f(T)},loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a]`);
  const out = path.join(dir, `a_${hash({ v: VER, plan: { ...plan, texts: 0, look: 0 }, music, files: assets.map(a => a.path) })}.m4a`); if (await exists(out)) return out;
  const tmp = out + '.tmp.m4a'; await ff.run([...args, '-filter_complex', fc.join(';'), '-map', '[a]', '-c:a', 'aac', '-b:a', '256k', '-t', f(T), tmp], { signal }); await fsp.rename(tmp, out); return out;
}

/** يرندر الخطة لملف نهائي. opts: quality, music, text, captions, onProgress */
async function render(plan, assets, dir, outFile, { quality = '1080p', music = true, text = true, captions = true, signal, onProgress = () => {} } = {}) {
  await fsp.mkdir(dir, { recursive: true }); const caps = await ff.capabilities(); if (!caps.ok) throw new Error(caps.error);
  const [W, H] = dims(plan.aspect, quality), by = new Map(assets.map(a => [Number(a.id), a])), draft = quality === 'draft';
  const enc = { id: draft ? 'draft' : 'full', mid: ['-c:v', 'libx264', '-preset', draft ? 'ultrafast' : 'veryfast', '-crf', draft ? '20' : '13', '-pix_fmt', 'yuv420p', '-video_track_timescale', '90000'] };
  const segOf = c => { const a = by.get(c.asset); return ((a.analysis && a.analysis.segments) || []).find(s => c.in >= s.start - .01 && c.in < s.end) || null; };
  const ss = plan.clips.map(c => segOf(c) || (by.get(c.asset).analysis || {}).avg).filter(Boolean), avg = g => ss.reduce((s, x) => s + g(x), 0) / ss.length; // هدف مطابقة الألوان = متوسط اللقطات المستخدمة
  const target = ss.length ? { bright: Math.max(70, Math.min(140, avg(x => x.bright))), rgb: [0, 1, 2].map(i => avg(x => x.rgb[i]) * Math.max(70, Math.min(140, avg(x => x.bright))) / avg(x => x.bright)) } : null;
  const files = []; let cached = 0; const n = plan.clips.length;
  for (let i = 0; i < n; i++) { const c = plan.clips[i], a = by.get(c.asset); if (!a) throw new Error('مقطع ناقص #' + c.asset); onProgress(i / n * 62, `لقطة ${i + 1} من ${n}`); const r = await renderClip(c, i, plan, a, segOf(c), target, dir, W, H, enc, signal).catch(e => { if (e.cancelled) throw e; throw new Error(`لقطة ${i + 1}: ${e.message}`); }); files.push(r.file); if (r.cached) cached++; }
  if (plan.outro) { onProgress(63, 'بطاقة النهاية'); const l = plan.clips[n - 1]; files.push(await renderOutro(plan, files[n - 1], l.dur, dir, W, H, enc, plan.outro.logo ? by.get(plan.outro.logo) : null, signal)); }
  onProgress(66, 'هندسة الصوت'); const audio = await buildAudio(plan, assets, dir, { music, signal });
  // التجميع: القطع المباشر بـ concat والانتقالات بـ xfade
  onProgress(72, 'التجميع والألوان النهائية'); const args = files.flatMap(x => ['-i', x]), fc = [], durs = plan.clips.map(c => c.dur).concat(plan.outro ? [plan.outro.dur] : []);
  files.forEach((_, i) => fc.push(`[${i}:v]settb=AVTB,fps=${plan.fps},setpts=PTS-STARTPTS[v${i}]`)); let cur = '[v0]', acc = durs[0], run = ['[v0]'];
  for (let i = 1; i < files.length; i++) { const tr = plan.clips[i - 1] && plan.clips[i - 1].transition; if (tr && i <= n - 1 + (plan.outro ? 1 : 0)) { if (run.length > 1) { fc.push(`${run.join('')}concat=n=${run.length}:v=1:a=0,settb=AVTB,fps=${plan.fps}[k${i}]`); run = [`[k${i}]`]; } fc.push(`${run[0]}[v${i}]xfade=transition=${P.TRANS[tr.type][0]}:duration=${f(tr.dur)}:offset=${f(acc)},settb=AVTB,fps=${plan.fps}[x${i}]`); run = [`[x${i}]`]; } else run.push(`[v${i}]`); acc += durs[i]; }
  if (run.length > 1) { fc.push(`${run.join('')}concat=n=${run.length}:v=1:a=0[kk]`); cur = '[kk]'; } else cur = run[0];
  const post = []; if (!draft) post.push('unsharp=5:5:0.35:5:5:0'); if (plan.vignette) post.push(`vignette=a=${f(plan.vignette * .85)}:mode=forward`); if (plan.grain && !draft) post.push(`noise=alls=${Math.round(plan.grain)}:allf=t`);
  if (plan.letterbox) { const bh = Math.max(0, Math.round((H - (W > H ? W / 2.39 : H * .78)) / 2)); if (bh > 0) post.push(`drawbox=0:0:iw:${bh}:black:fill`, `drawbox=0:ih-${bh}:iw:${bh}:black:fill`); }
  fc.push(`${cur}${post.length ? post.join(',') : 'null'}[p]`); let v = '[p]', ni = files.length;
  if (plan.logo) { const l = by.get(plan.logo.asset); args.push('-i', l.file); const s = Math.round(W * plan.logo.size), mg = Math.round(W * .05), top = Math.round(H * (H > W ? .075 : .05)), x = /l$/.test(plan.logo.pos) ? mg : `W-w-${mg}`, y = /^t/.test(plan.logo.pos) ? top : `H-h-${top}`; const bodyEnd = plan.duration - (plan.outro ? plan.outro.dur : 0); fc.push(`[${ni}:v]scale=${s}:-1:flags=lanczos,format=rgba,colorchannelmixer=aa=${f(plan.logo.opacity)}[lg];${v}[lg]overlay=${x}:${y}:enable='between(t,${plan.logo.when === 'end' ? f(Math.max(0, bodyEnd - 3)) : 0},${f(bodyEnd)})'[lo]`); v = '[lo]'; ni++; }
  if ((text || captions) && caps.ass) { const ass = buildAss(plan, W, H, { text, captions }); if (ass) { const af = path.join(dir, `t_${hash(ass)}.ass`); await fsp.writeFile(af, ass); fc.push(`${v}ass='${esc(af)}':fontsdir='${esc(FONTS)}'[tx]`); v = '[tx]'; } }
  fc.push(`${v}fade=t=in:d=0.25,fade=t=out:st=${f(Math.max(0, plan.duration - .45))}:d=0.45,format=yuv420p[vout]`);
  if (audio) args.push('-i', audio); const tmp = outFile + '.tmp.mp4';
  const rate = Math.round(Math.max(2500, W * H / (1080 * 1920) * 14000 * (plan.fps > 30 ? 1.4 : 1))); // جودة عالية بحجم يناسب المنصات
  const vc = caps.nvenc && !draft ? ['-c:v', 'h264_nvenc', '-preset', 'p6', '-cq', '19', '-b:v', '0', '-maxrate', rate + 'k', '-bufsize', rate * 2 + 'k'] : ['-c:v', 'libx264', '-preset', draft ? 'veryfast' : 'medium', '-crf', draft ? '25' : '18', '-maxrate', rate + 'k', '-bufsize', rate * 2 + 'k', '-profile:v', 'high'];
  await ff.run([...args, '-filter_complex', fc.join(';'), '-map', '[vout]', ...(audio ? ['-map', `${ni}:a`, '-c:a', 'copy'] : []), ...vc, '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-t', f(plan.duration), '-movflags', '+faststart', '-metadata', `title=${plan.title}`, tmp], { signal, onTime: s => onProgress(72 + Math.min(1, s / plan.duration) * 27, 'الرندر النهائي') });
  await fsp.rename(tmp, outFile); return { w: W, h: H, duration: plan.duration, cached, clips: n };
}
// صورة غلاف من أفضل لحظة
async function cover(videoFile, at, out, signal) { await ff.run(['-ss', f(at), '-i', videoFile, '-frames:v', '1', '-q:v', '2', out], { signal }); }
module.exports = { render, cover, dims, FONTS };
