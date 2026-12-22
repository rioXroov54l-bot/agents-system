// غلاف FFmpeg: تشغيل مع نسبة تقدم وإلغاء، وفحص الملفات، وكشف قدرات النسخة المركبة
const { spawn, execFile } = require('child_process');
const os = require('os'), crypto = require('crypto'), path = require('path'), fsp = require('fs/promises');
const FF = process.env.FFMPEG_PATH || 'ffmpeg', FP = process.env.FFPROBE_PATH || 'ffprobe';

class Cancelled extends Error { constructor() { super('توقفت العملية'); this.cancelled = true; } }

// لو العملية طلعت، كل FFmpeg تابع لها يوقف معها. بدونها يكمل لحاله ويكتب على ملف بدأه عامل ثاني
const kids = new Map(), TMP = /\.[0-9a-f]{10}\.tmp\.\w+$/;
process.on('exit', () => { for (const [p, o] of kids) { try { p.kill('SIGKILL'); } catch (_) {} if (TMP.test(o)) try { require('fs').unlinkSync(o); } catch (_) {} } });
/** يكتب في ملف مؤقت باسم فريد، وينقله لمكانه بعد ما يكتمل. فمستحيل ملف ناقص أو اثنين يكتبون على نفس الملف */
async function write(out, fn) { const t = `${out}.${crypto.randomBytes(5).toString('hex')}.tmp${path.extname(out)}`; try { const r = await fn(t); await fsp.rename(t, out); return r; } catch (e) { await fsp.unlink(t).catch(() => {}); throw e; } }

// يشغل ffmpeg. onTime(ثواني) للتقدم. signal لإيقافه فوراً. capture=true يرجع stdout كـ Buffer
function run(args, { onTime, signal, capture = false, stdin } = {}) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(new Cancelled());
    const p = spawn(FF, ['-hide_banner', '-nostdin', '-y', ...(onTime ? ['-progress', 'pipe:2', '-nostats'] : ['-nostats']), ...args], { stdio: [stdin ? 'pipe' : 'ignore', capture ? 'pipe' : 'ignore', 'pipe'] });
    try { os.setPriority(p.pid, 10); } catch (_) {} // ما نزاحم السكرتير على المعالج
    let err = ''; const out = [], last = String(args[args.length - 1]); kids.set(p, last);
    const kill = () => { try { p.kill('SIGKILL'); } catch (_) {} };
    if (signal) signal.addEventListener('abort', kill, { once: true });
    if (stdin) { p.stdin.on('error', () => {}); p.stdin.end(stdin); }
    if (capture) p.stdout.on('data', d => out.push(d));
    p.stderr.on('data', d => {
      const s = d.toString(); err += s; if (err.length > 4e5) err = err.slice(-2e5);
      if (onTime) { const m = [...s.matchAll(/out_time_us=(\d+)/g)].pop(); if (m) onTime(Number(m[1]) / 1e6); }
    });
    p.on('error', e => { kids.delete(p); reject(e.code === 'ENOENT' ? new Error('FFmpeg مو مركب في هذي النسخة') : e); });
    p.on('close', code => {
      kids.delete(p); if ((code !== 0 || signal && signal.aborted) && TMP.test(last)) fsp.unlink(last).catch(() => {}); // نص ملف ما له فايدة
      if (signal) signal.removeEventListener('abort', kill);
      if (signal && signal.aborted) return reject(new Cancelled());
      if (code !== 0) {
        const lines = err.split('\n').filter(l => /error|invalid|no such|failed|unable|cannot|not found/i.test(l) && !/^(frame|fps|out_time|progress|speed)/.test(l));
        const e = new Error('FFmpeg: ' + (lines.slice(-4).join(' | ') || err.slice(-400)).slice(0, 700)); e.args = args; return reject(e);
      }
      resolve({ stdout: capture ? Buffer.concat(out) : null, stderr: err });
    });
  });
}

const exec = (bin, args) => new Promise((res, rej) => execFile(bin, args, { maxBuffer: 32e6 }, (e, so, se) => e ? rej(new Error((se || e.message).slice(-400))) : res(so)));

async function probe(file) {
  const j = JSON.parse(await exec(FP, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]));
  const v = (j.streams || []).find(s => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic)), a = (j.streams || []).find(s => s.codec_type === 'audio');
  const rat = r => { const [x, y] = String(r || '0/1').split('/').map(Number); return y ? x / y : 0; };
  let w = v ? v.width : 0, h = v ? v.height : 0;
  const rot = v ? Math.abs(Number(((v.side_data_list || []).find(s => s.rotation !== undefined) || {}).rotation || (v.tags && v.tags.rotate) || 0)) : 0;
  if (rot % 180 === 90) [w, h] = [h, w];
  return { duration: Number(j.format && j.format.duration || (v && v.duration) || 0), w, h, fps: v ? Math.round((rat(v.avg_frame_rate) || rat(v.r_frame_rate)) * 100) / 100 : 0,
    video: v ? v.codec_name : null, audio: a ? a.codec_name : null, size: Number(j.format && j.format.size || 0),
    alpha: !!(v && /^(rgba|bgra|argb|abgr|ya8|ya16|yuva|gbrap|rgba64|pal8)/.test(v.pix_fmt || '')), hdr: !!(v && /^(arib-std-b67|smpte2084)$/.test(v.color_transfer || '')), transfer: v && v.color_transfer, image: !!(v && /^(png|mjpeg|webp|bmp|gif|tiff)$/.test(v.codec_name) && !(Number(v.nb_frames) > 1) && !(Number(j.format.duration) > 1)) };
}

let caps = null;
async function capabilities() {
  if (caps) return caps;
  try {
    const f = await exec(FF, ['-hide_banner', '-filters']), e = await exec(FF, ['-hide_banner', '-encoders']), v = await exec(FF, ['-version']);
    const has = n => new RegExp(`\\s${n}\\s`).test(f);
    caps = { ok: true, version: (v.match(/version (\S+)/) || [])[1], vidstab: has('vidstabdetect') && has('vidstabtransform'), deshake: has('deshake'), zscale: has('zscale'), ass: has('ass'), xfade: has('xfade'), minterpolate: has('minterpolate'), afftdn: has('afftdn'), loudnorm: has('loudnorm'), nvenc: /h264_nvenc/.test(e), x264: /libx264/.test(e) };
    if (caps.nvenc) caps.nvenc = await exec(FF, ['-hide_banner', '-v', 'error', '-f', 'lavfi', '-i', 'color=s=256x256:d=0.1', '-c:v', 'h264_nvenc', '-f', 'null', '-']).then(() => true, () => false);
  } catch (e) { return { ok: false, error: e.message }; } // ما نخزن الفشل
  return caps;
}

module.exports = { write, run, probe, capabilities, Cancelled, FF };
