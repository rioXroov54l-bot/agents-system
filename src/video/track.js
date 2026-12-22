// تتبع عنصر داخل المقطع بمطابقة رقعة بين الإطارات (على المعالج، بدون نموذج): يعطي مسار ناعم تمشي عليه الكاميرا أو يلحقه نص.
const ff = require('../ff');
const FPS = 12, R = 11, SR = 13; // نصف حجم الرقعة ومدى البحث على صورة عرضها 192
const r3 = x => Math.round(x * 1000) / 1000;

async function frames(file, start, dur, info, { signal, pre } = {}) {
  const W = 192, H = Math.max(48, Math.round(192 * (info.h || 9) / (info.w || 16) / 2) * 2), fps = dur > 10 ? 8 : FPS;
  const { stdout } = await ff.run(['-ss', String(r3(Math.max(0, start))), '-t', String(r3(dur)), '-i', file, '-an', '-vf', `${pre ? pre + ',' : ''}fps=${fps},scale=${W}:${H}:flags=area,format=gray`, '-f', 'rawvideo', 'pipe:1'], { capture: true, signal });
  const n = Math.floor(stdout.length / (W * H)), f = []; for (let i = 0; i < n; i++) f.push(stdout.subarray(i * W * H, (i + 1) * W * H)); return { f, W, H, fps };
}
const patch = (a, W, H, cx, cy) => { const o = new Float32Array((2 * R + 1) ** 2); let k = 0, s = 0; for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) { const v = a[Math.max(0, Math.min(H - 1, cy + y)) * W + Math.max(0, Math.min(W - 1, cx + x))]; o[k++] = v; s += v; } const m = s / k; let d = 0; for (let i = 0; i < k; i++) { o[i] -= m; d += o[i] * o[i]; } o.norm = Math.sqrt(d) || 1; return o; };
const ncc = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s / (a.norm * b.norm); };

/** point: مكان العنصر (0-1) عند at ثانية من بداية اللقطة. يرجع { points:[{t,x,y}], conf, moved } أو null لو ضاع */
async function follow(file, start, dur, point, info, { signal, at, pre } = {}) {
  const { f, W, H, fps } = await frames(file, start, dur, info, { signal, pre }), n = f.length; if (n < 3) return null;
  const a0 = Math.max(0, Math.min(n - 1, Math.round((at === undefined ? dur / 2 : at) * fps))); let cx = Math.round(point.x * (W - 1)), cy = Math.round(point.y * (H - 1));
  // أوضح رقعة قريبة من النقطة: سطح أملس ما ينتبع
  { let best = -1, bx = cx, by = cy; for (let y = -10; y <= 10; y += 2) for (let x = -10; x <= 10; x += 2) { const px = cx + x, py = cy + y; if (px < R || py < R || px >= W - R || py >= H - R) continue; const v = patch(f[a0], W, H, px, py).norm / (1 + Math.hypot(x, y) * .045); if (v > best) { best = v; bx = px; by = py; } } if (best < 2 * R * 4) return null; cx = bx; cy = by; }
  const ox = cx / (W - 1) - point.x, oy = cy / (H - 1) - point.y, first = patch(f[a0], W, H, cx, cy), P = new Array(n); P[a0] = { x: cx, y: cy, c: 1 };
  for (const dir of [1, -1]) {
    let x = cx, y = cy, vx = 0, vy = 0, T = first, lost = 0; for (let i = a0 + dir; i >= 0 && i < n; i += dir) {
      let best = -2, bx = x, by = y; const px = Math.round(x + vx * .8), py = Math.round(y + vy * .8), sc = new Map(), val = (qx, qy) => { const k = qy * 1000 + qx; if (sc.has(k)) return sc.get(k); const p = patch(f[i], W, H, qx, qy), v = Math.max(ncc(p, T), ncc(p, first) * .98) - Math.hypot(qx - px, qy - py) * .004; sc.set(k, v); return v; };
      const rr = SR + Math.min(8, lost * 3); for (let dy = -rr; dy <= rr; dy += 2) for (let dx = -rr; dx <= rr; dx += 2) { const v = val(px + dx, py + dy); if (v > best) { best = v; bx = px + dx; by = py + dy; } } for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const v = val(bx + dx, by + dy); if (v > best) { best = v; bx += dx; by += dy; dy = dx = -1; } }
      if (best < .42) { lost++; vx *= .5; vy *= .5; P[i] = { x, y, c: 0 }; if (lost > fps * .8) { for (let j = i; j >= 0 && j < n; j += dir) P[j] = { x, y, c: 0 }; break; } continue; }
      lost = 0; vx = vx * .4 + (bx - x) * .6; vy = vy * .4 + (by - y) * .6; x = Math.max(0, Math.min(W - 1, bx)); y = Math.max(0, Math.min(H - 1, by)); P[i] = { x, y, c: best }; if (best > .72) { const p = patch(f[i], W, H, x, y), t = new Float32Array(p.length); let d = 0; for (let k = 0; k < t.length; k++) { t[k] = T[k] * .82 + p[k] * .18 * T.norm / p.norm; d += t[k] * t[k]; } t.norm = Math.sqrt(d) || 1; T = t; }
    }
  }
  const conf = P.reduce((s, p) => s + p.c, 0) / n; if (conf < .5) return null; const pts = P.map((p, i) => ({ t: i / fps, x: Math.max(0, Math.min(1, p.x / (W - 1) - ox)), y: Math.max(0, Math.min(1, p.y / (H - 1) - oy)) }));
  const sp = k => { const v = pts.map(p => p[k]); return Math.max(...v) - Math.min(...v); }; return { points: pts, conf: r3(conf), moved: r3(Math.max(sp('x'), sp('y'))) };
}
// كاميرا هادية تلحق العنصر: تنعيم بالاتجاهين (بدون تأخير)، وبعدها نقاط قليلة
function smooth(points, { tau = .42, knots = 20 } = {}) {
  if (!points || points.length < 2) return null; const dt = points[1].t - points[0].t, a = 1 - Math.exp(-dt / tau), pass = v => { const o = v.slice(); for (let i = 1; i < o.length; i++) o[i] = o[i - 1] + a * (o[i] - o[i - 1]); for (let i = o.length - 2; i >= 0; i--) o[i] = o[i + 1] + a * (o[i] - o[i + 1]); return o; }, X = pass(points.map(p => p.x)), Y = pass(points.map(p => p.y)), m = Math.min(knots, points.length), out = []; for (let k = 0; k < m; k++) { const i = Math.round(k * (points.length - 1) / (m - 1)); out.push({ t: r3(points[i].t), x: r3(X[i]), y: r3(Y[i]) }); } return out;
}
module.exports = { follow, smooth };
