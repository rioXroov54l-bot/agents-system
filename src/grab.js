// تحميل المقاطع من الروابط: المالك يرسل رابط (تيك توك، سناب، إنستقرام، إكس، يوتيوب، أو أي صفحة فيها مقطع) ويوصله المقطع نفسه، وينحفظ في مكتبته.
// الأداة yt-dlp مثبتة بنسخة محددة داخل الصورة، ونشغلها بدون shell وبدون ملفات إعداد وبدون كوكيز.
// الحدود: روابط عامة بس. المقاطع الخاصة أو المدفوعة أو المحمية (DRM) ما تنزل، وما نحاول نلف عليها. الملف لاستخدام المالك، وحقوقه لصاحبه.
const fs = require('fs'), fsp = require('fs/promises'), os = require('os'), path = require('path'), crypto = require('crypto'), { spawn } = require('child_process'), { Readable } = require('stream'), { pipeline } = require('stream/promises');
const db = require('./db'), jobs = require('./jobs'), L = require('./library'), D = require('./diag'), NS = require('./netsafe'), ff = require('./ff'), { T } = require('./tools'), { S, str, bool } = require('./ai');
const MAX = 1024 ** 3, LONG = 3 * 3600, URLS = /https?:\/\/[^\s<>"'،]+/gi, NEW = path.join(process.env.DATA_DIR || '/data', 'tools', 'ytdlp');
// مواقع المقاطع المعروفة: الرابط لحاله يعني «نزّله»
const HOST = /(^|\.)(tiktok\.com|instagram\.com|x\.com|twitter\.com|youtube\.com|youtu\.be|snapchat\.com|facebook\.com|fb\.watch|threads\.(net|com)|pin\.it|pinterest\.[a-z.]+|reddit\.com|redd\.it|vimeo\.com|dailymotion\.com|dai\.ly|streamable\.com|twitch\.tv|likee\.video|kwai\.com|triller\.co|imgur\.com|soundcloud\.com)$/i;
const NAME = { tiktok: 'تيك توك', instagram: 'إنستقرام', twitter: 'إكس', x: 'إكس', youtube: 'يوتيوب', youtu: 'يوتيوب', snapchat: 'سناب شات', facebook: 'فيسبوك', fb: 'فيسبوك', threads: 'ثريدز', pinterest: 'بنترست', pin: 'بنترست', reddit: 'ريديت', vimeo: 'فيميو', twitch: 'تويتش', soundcloud: 'ساوند كلاود' };
const hostOf = u => { try { return new URL(u).hostname.replace(/^(www|m|vm|vt|mobile|web)\./, ''); } catch (_) { return ''; } }, siteOf = u => { const h = hostOf(u); return NAME[h.split('.').slice(-2)[0]] || NAME[h.split('.')[0]] || h; };
// رابط مقطع بعينه، مو صفحة حساب ولا الصفحة الرئيسية
const CLIP = [/^(vt|vm)\.tiktok\.com\/\w/, /tiktok\.com\/(@[^/]+\/(video|photo)\/|t\/|v\/|embed\/)/, /instagram\.com\/([\w.]+\/)?(reels?|p|tv|share|stories)\/\w/, /(^|\.)(x|twitter)\.com\/[^/]+\/status\//, /youtube\.com\/(watch|shorts\/|live\/|clip\/|embed\/)/, /^youtu\.be\/\w/, /snapchat\.com\/(spotlight|t|p|o|story|stories|add\/[^/]+\/)/, /facebook\.com\/(reel|watch|share|story|[^/]+\/(videos|posts)\/|video)/, /^fb\.watch\/\w/, /threads\.(net|com)\/(@[^/]+\/post|t)\//, /^pin\.it\/\w/, /pinterest\.[a-z.]+\/pin\//, /reddit\.com\/.*(comments|\/s)\//, /redd\.it\/\w/, /vimeo\.com\/(.*\/)?\d+/, /dailymotion\.com\/video\//, /^dai\.ly\/\w/, /streamable\.com\/\w/, /twitch\.tv\/(videos\/|[^/]+\/clip\/)/, /^clips\.twitch\.tv\/\w/, /(likee\.video|kwai\.com|triller\.co|imgur\.com|soundcloud\.com)\/.+/];
const known = u => { if (!HOST.test(hostOf(u))) return false; try { const x = new URL(u); return CLIP.some(r => r.test(x.hostname.replace(/^(www|m|mobile|web)\./, '') + x.pathname)); } catch (_) { return false; } };
const isClip = u => known(u) || /\.(mp4|mov|webm|m4v|mp3|m4a|wav)$/i.test((() => { try { return new URL(u).pathname; } catch (_) { return ''; } })()); // أو ملف مقطع مباشر
const N = s => String(s || '').replace(URLS, ' ').replace(/[\u064B-\u0652\u0640\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
/** وش يبي من الرابط؟ get = قال نزّله، alone = الرابط لحاله (أو نص المشاركة اللي يحطه التطبيق)، audio = الصوت بس، more = وراه طلب ثاني (سوي منه إعلان) */
function intent(text) {
  const t = ' ' + N(text) + ' ', n = t.trim() ? t.trim().split(' ').length : 0, verb = '(?:حمل|حمله|حملها|حملهم|حملي|حمللي|حملوا|نزل|نزله|نزلها|نزلهم|نزلي|نزللي|نزلوا|احفظ|احفظه|احفظها|احفظي|جيب|جيبه|جيبي|جب|ابي|ابغي|تحميل|تنزيل|download|save)', thing = '(?:المقطع|مقطع|الفيديو|فيديو|الرابط|هذا|هذي|الريل|ريلز|السناب|التيك توك|الصوت|صوته|صوت)';
  const more = /( |^)و?(سوي|سو|سوو|سولي|سوي لي|صمم|صممي|عدل|عدلي|قص|قصي|لخص|لخصي|ترجم|ترجمي|فرغ|فرغي|اكتب|اكتبي|استخدم|استخدمي|حطه|حطها|ركب|ركبي|ادمج|ادمجي|اعلان|رايك|رايكم|حلل|حللي|اشرح|اشرحي)( |$)/.test(t), ask = /[؟?]/.test(String(text || '').replace(URLS, ' ')) || /^ (كم|وش|ايش|ليش|كيف|متي|وين|هل|مين|منو|شنو) /.test(t);
  const audio = / (صوته|صوتها|الصوت|صوت|mp3|الاغنيه|اغنيه)( منه| منها)?( بس| فقط)? /.test(t) && !/(بدون|شيل|غير|كتم) (ال)?صوت/.test(t), get = !more && (new RegExp(` ${verb}(?: لي| لنا)?(?: ${thing})?(?: ${thing}| بس| فقط| منه| منها| لو سمحت| الله يعافيك| بجوده عاليه| بدون علامه)* $`).test(t) || new RegExp(` ${verb} `).test(t) && new RegExp(` ${thing} `).test(t) && n <= 9);
  const share = !more && !get && !ask && n <= 40 && /(check out|watch|shared|tiktok|instagram|youtube|snapchat|reel|تيك توك|انستقرام|انستغرام|سناب|يوتيوب|شاهد|شاهدوا|اطلع علي)/i.test(t), alone = !n || share || !more && /^ ?(هذا|هذي|خذ|خذي|تفضل|تفضلي|شوف|شوفي|شوفوا|المقطع|مقطع|رابط|الرابط|الفيديو|صوته|الصوت|صوت|بس|فقط|لي| )+ ?$/.test(t);
  return { get: get || alone, alone, audio, more, words: t.trim() };
}

// ---------- الأداة ----------
const env = () => ({ PATH: process.env.PATH, HOME: os.tmpdir(), LANG: 'C.UTF-8', PYTHONIOENCODING: 'utf-8', PYTHONSAFEPATH: '1', PYTHONNOUSERSITE: '1', ...(fs.existsSync(path.join(NEW, 'yt_dlp')) ? { PYTHONPATH: NEW } : {}) });
// كل اتصالاتها تمر من netsafe.proxy: يمنع العناوين الداخلية، ويستفيد من حل حجب DNS
async function run(args, { signal, ms = 9e5, onLine } = {}) {
  const px = await NS.proxy(); return new Promise((ok, no) => {
    const p = spawn('python3', ['-m', 'yt_dlp', '--ignore-config', '--no-plugin-dirs', '--no-cache-dir', '--proxy', px, ...args], { env: env(), stdio: ['ignore', 'pipe', 'pipe'], signal }); let out = '', err = '', part = ''; const t = setTimeout(() => p.kill('SIGKILL'), ms);
    p.stdout.on('data', c => { part += c; let i; while ((i = part.indexOf('\n')) >= 0) { const l = part.slice(0, i).trim(); part = part.slice(i + 1); if (l.startsWith('@@')) { if (onLine) onLine(l.slice(2)); } else if (l) out += l + '\n'; } }); p.stderr.on('data', c => { err = (err + c).slice(-6000); });
    p.on('error', e => { clearTimeout(t); no(e.code === 'ENOENT' ? fail('miss', 'أداة التحميل مو مثبتة. حدّث السكرتير، ولو تكررت قل لي.') : e); }); p.on('close', code => { clearTimeout(t); if (part.trim() && !part.startsWith('@@')) out += part.trim(); if (code === 0) return ok(out.trim()); no(why(err)); });
  });
}
const fail = (kind, m, tech) => Object.assign(new Error(m), { grab: kind, ar: true, tech });
// سبب مفهوم للمالك. التفاصيل التقنية تروح لسجل التشخيص
function why(e) {
  const m = String(e || ''), f = (k, t) => fail(k, t, m.slice(-1500));
  if (/No module named/.test(m)) return f('miss', 'أداة التحميل مو مثبتة. حدّث السكرتير، ولو تكررت قل لي.');
  if (/unable to obtain file audio codec|does not contain any stream/i.test(m)) return f('mute', 'هذا المقطع بدون صوت.'); if (/Internal address/.test(m)) return f('bad', 'الرابط غير مسموح.'); if (/not a bot/i.test(m)) return f('busy', 'الموقع يبي يتأكد إننا مو روبوت، وهذي ما ألف عليها. جرّب بعد شوي.'); if (/Unsupported URL: \S+\/photo\//i.test(m)) return f('none', 'هذا الرابط صور مو مقطع.');
  if (/DRM/i.test(m)) return f('drm', 'المقطع محمي من صاحبه وما ينزل.'); if (/private|log ?in|sign in|logged-in|cookies|members[- ]only|subscri|age[- ]restrict|confirm your age/i.test(m)) return f('private', 'المقطع خاص أو يحتاج تسجيل دخول، فما ينزل. لو عندك المقطع بجوالك أرسله لي ملف.');
  if (/larger than max-filesize/i.test(m)) return f('big', 'المقطع أكبر من 1 جيجا.'); if (/does not pass filter/i.test(m)) return f('long', 'هذا بث مباشر أو أطول من 3 ساعات.'); if (/not available (in|from) your (country|location)|geo.?restrict/i.test(m)) return f('geo', 'المقطع مو متاح في السعودية.');
  if (/removed|deleted|no longer available|video (unavailable|not available, status)|HTTP Error (404|410)|does not exist|not found/i.test(m)) return f('gone', 'المقطع انحذف أو الرابط قديم.'); if (/Unsupported URL|There('s| is) no video|No video (could be )?found|No media found|no video formats/i.test(m)) return f('none', 'ما لقيت مقطع في هذا الرابط.');
  if (/CERTIFICATE_VERIFY|SSLError|\[SSL|getaddrinfo|Name or service|timed out|Connection (refused|reset|aborted)|Network is unreachable|Temporary failure|(failed|Error)[: ]+502[: ]+Unreachable/i.test(m)) return f('net', 'ما قدرت أوصل للموقع. جرّب بعد شوي.'); if (/HTTP Error (403|429)|rate.?limit|Too Many Requests|captcha|blocked/i.test(m)) return f('busy', 'الموقع رفض الطلب الحين. جرّب بعد شوي.');
  if (/Unable to extract|report this issue|latest version|Unexpected response|JSON/i.test(m)) return f('stale', 'الموقع غيّر طريقته وأداة التحميل تحتاج تحديث. اكتب «حدّث أداة التحميل» وجرّب مرة ثانية.'); return f('other', 'ما قدرت أنزّل المقطع من هذا الرابط.');
}
async function safe(url) {
  let u; try { u = new URL(url); } catch (_) { throw fail('bad', 'الرابط غير صحيح.'); } if (!/^https?:$/.test(u.protocol) || u.username || NS.privateHost(u.hostname)) throw fail('bad', 'الرابط غير مسموح.');
  await NS.publicIps(u.hostname).catch(e => { if (e.code === 'EPRIVATE') throw fail('bad', 'الرابط غير مسموح.'); }); return u.href;
}
const INFO = '%(.{id,title,uploader,uploader_id,channel,duration,webpage_url,extractor_key,ext,width,height,description,live_status})j';
// أعلى جودة إلى 1080، ولو تساوت ناخذ H.264. تيك توك يحط موسيقى المقطع كملف صوت مستقل (مو صوت المقطع نفسه)، فناخذ منه الملف الكامل بصوته الأصلي بس
const pick = (u, audio) => { const one = /(^|\.)(tiktok|douyin)\.com$/i.test(hostOf(u)); return audio ? ['-f', one ? 'b/bv*+ba' : 'ba[ext=m4a]/ba/b/bv*+ba', '-x', '--audio-format', 'mp3', '--audio-quality', '0'] : ['-f', one ? 'b/bv*+ba' : 'bv*+ba/b', '-S', 'res:1080,vcodec:h264,acodec:aac']; };
const base = ['--no-playlist', '--no-warnings', '--socket-timeout', '20', '--retries', '3', '--fragment-retries', '3', '--js-runtimes', 'node', '--match-filters', `!is_live & duration<?${LONG}`, '--max-filesize', String(MAX)];
/** فيه مقطع في هذا الرابط؟ يرجع معلوماته أو null (بدون تحميل) */
async function peek(url, { ms = 25000, signal } = {}) { const u = await safe(url); try { const o = await run([...base, ...pick(u), '--simulate', '--print', INFO, '--', u], { ms, signal }), j = JSON.parse(o.split('\n').pop()); return j; } catch (e) { if (['none', 'stale', 'other', 'net', 'busy'].includes(e.grab) || e instanceof SyntaxError) return null; throw e; } }
const clean = s => String(s || '').replace(/[\u0000-\u001f\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, ' ').replace(/#[^\s#]+/g, ' ').replace(/[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\u{1F1E6}-\u{1F1FF}\uFE0F]/gu, ' ').replace(/\s+/g, ' ').replace(/\s*\(1\)\s*$/, '').trim();
const titleOf = (j, url) => { const t = clean(j.title); return (t && !/^(tiktok video|video by|instagram|video|reel)\b/i.test(t) ? t : '').slice(0, 70).trim() || `مقطع ${siteOf(url)}`; }, byOf = j => clean(j.uploader || j.channel || j.uploader_id || '').slice(0, 40);
/** ينزّل ويرجع مسار الملف ومعلوماته. المجلد المؤقت ينحذف من اللي ناداها */
async function pull(url, dir, { audio, signal, onPct } = {}) {
  const u = await safe(url), raw = await file(u, dir, { signal, onPct, audio }); if (raw) return raw; let last = 0;
  const o = await run([...base, ...pick(u, audio), ...(audio ? [] : ['--merge-output-format', 'mp4', '--remux-video', 'mp4']), '--no-mtime', '--newline', '--progress', '--progress-template', 'download:@@%(progress._percent_str)s', '--no-simulate', '--print', 'after_move:' + INFO, '-o', path.join(dir, 'v.%(ext)s'), '--', u], { signal, onLine: l => { const p = parseFloat(l); if (p >= last && onPct) onPct(last = p); } });
  const f = (await fsp.readdir(dir)).filter(n => /^v\.(mp4|m4v|mov|webm|mkv|mp3|m4a)$/i.test(n))[0]; if (!f) throw fail('none', /\.(jpe?g|webp|png)$/i.test((await fsp.readdir(dir)).join()) ? 'هذا الرابط صور مو مقطع.' : 'ما لقيت مقطع في هذا الرابط.'); let j = {}; try { j = JSON.parse(o.split('\n').pop()); } catch (_) {} return { file: path.join(dir, f), ext: path.extname(f).slice(1), title: titleOf(j, url), by: byOf(j), duration: Number(j.duration) || null, page: j.webpage_url || u, text: clean(j.description).slice(0, 800) };
}
// H.264 وصوت AAC يشتغل في كل مكان (آيفون، واتساب، تيليجرام، المونتاج). الترميز الثاني يتحول بنفس دقته، والطويل أو HDR يبقى بترميزه
async function fit(f, { signal, onPct } = {}) {
  const p = await ff.probe(f).catch(() => null); if (!p || !p.video || p.image) return f; const v = p.video === 'h264', a = !p.audio || p.audio === 'aac', keep = !v && (p.duration > 300 || p.hdr); if (v && a && /\.(mp4|mov|m4v)$/i.test(f) || keep && p.video !== 'hevc') return f; if (onPct) onPct(100, 'أجهزه للجوال'); const o = f.replace(/\.\w+$/, '') + '-fit.mp4';
  try { await ff.run(['-i', f, '-map', '0:v:0', '-map', '0:a:0?', ...(keep ? ['-c:v', 'copy', '-tag:v', 'hvc1'] : v ? ['-c:v', 'copy'] : ['-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-maxrate', '8M', '-bufsize', '16M', '-pix_fmt', 'yuv420p']), ...(a ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '160k']), '-movflags', '+faststart', o], { signal }); return o; }
  catch (e) { if (e.cancelled) throw e; D.note({ area: 'files', code: 'grab.fit', err: e, level: 'warn' }); return f; }
}
// رابط مباشر لملف (‎.mp4 أو صورة أو PDF): ينزل كما هو
async function file(u, dir, { signal, onPct, audio }) {
  if (HOST.test(hostOf(u))) return null; let href = u, r; for (let i = 0; i < 4; i++) { r = await fetch(href, { redirect: 'manual', headers: { 'user-agent': 'Mozilla/5.0 (compatible; Sakrtir)' }, signal: AbortSignal.any([AbortSignal.timeout(6e5), ...(signal ? [signal] : [])]) }).catch(e => { throw e.name === 'AbortError' && signal && signal.aborted ? e : fail('net', 'ما قدرت أوصل للموقع. جرّب بعد شوي.', e.message); }); if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { if (r.body) r.body.cancel().catch(() => {}); href = await safe(new URL(r.headers.get('location'), href).href); continue; } break; }
  const ty = (r.headers.get('content-type') || '').split(';')[0], ext = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/wav': 'wav', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' }[ty]; if (!r.ok || !ext || audio && !/^audio/.test(ty)) { if (r.body) r.body.cancel().catch(() => {}); return null; }
  const all = Number(r.headers.get('content-length')) || 0; if (all > MAX) { r.body.cancel().catch(() => {}); throw fail('big', 'الملف أكبر من 1 جيجا.'); } const f = path.join(dir, 'v.' + ext); let n = 0;
  await pipeline(Readable.fromWeb(r.body), async function* (s) { for await (const c of s) { n += c.length; if (n > MAX) throw fail('big', 'الملف أكبر من 1 جيجا.'); if (all && onPct) onPct(n / all * 100); yield c; } }, fs.createWriteStream(f)); const nm = clean(decodeURIComponent(new URL(href).pathname.split('/').pop() || '').replace(/\.\w+$/, '').replace(/[-_]+/g, ' ')); return { file: f, ext, title: nm.slice(0, 70) || `ملف من ${hostOf(u)}`, by: '', page: u };
}

// ---------- الشغل ----------
const had = (url, audio) => db.one("SELECT * FROM media WHERE meta->>'grab'=$1 AND trashed_at IS NULL ORDER BY id DESC LIMIT 1", [(audio ? 'a:' : 'v:') + url]);
// المقطع عندنا من قبل: صوته يطلع منه بدون تحميل ثاني
async function sound(url, dir, signal) {
  const v = await had(url, false), f = v && v.kind === 'video' && v.path ? await L.fileOf(v).catch(() => '') : ''; if (!f || !fs.existsSync(f)) return null; if (!(await ff.probe(f)).audio) throw fail('mute', 'هذا المقطع بدون صوت.'); const o = path.join(dir, 'v.mp3'); await ff.run(['-i', f, '-vn', '-c:a', 'libmp3lame', '-q:a', '0', o], { signal });
  return { file: o, ext: 'mp3', title: String(v.name).replace(/\.\w+$/, ''), by: v.meta && v.meta.by, page: v.meta && v.meta.link || url, text: v.meta && v.meta.about };
}
/** ينزّل وينحفظ في المكتبة. نفس الرابط مرتين = نفس الملف بدون تحميل ثاني */
async function fetchOne(url, { audio = false, source = 'chat', signal, onPct } = {}) {
  const old = await had(url, audio); if (old && old.path && fs.existsSync(await L.fileOf(old))) return { m: old, again: true }; const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'grab-'));
  try { const g = audio && await sound(url, dir, signal) || await pull(url, dir, { audio, signal, onPct }); if (!audio && /^(mp4|mov|m4v|webm|mkv)$/.test(g.ext)) { g.file = await fit(g.file, { signal, onPct }); g.ext = path.extname(g.file).slice(1); }
    const m = await L.add({ file: g.file, move: true, name: `${g.title}.${g.ext}`, source, meta: { grab: (audio ? 'a:' : 'v:') + url, link: g.page, by: g.by || undefined, site: siteOf(url), about: g.text || undefined } }); if (m.duplicate) await db.q("UPDATE media SET meta = meta || $2::jsonb WHERE id=$1", [m.id, JSON.stringify({ grab: (audio ? 'a:' : 'v:') + url, link: g.page })]); return { m, g }; }
  finally { fsp.rm(dir, { recursive: true, force: true }).catch(() => {}); }
}
const line = ({ m, again }) => `${again ? 'هذا سبق ونزلته لك' : 'نزل'}: «${String(m.name).replace(/\.\w+$/, '')}»${m.meta && m.meta.by ? `، من حساب ${m.meta.by}` : ''}.`;
jobs.register('grab.link', async (p, ctx) => {
  ctx.progress(3, 'أفتح الرابط'); let r; try { r = await fetchOne(p.url, { audio: p.audio, source: p.source, signal: ctx.signal, onPct: (x, s) => ctx.progress(5 + x * .9, s || 'أنزّله') }); } catch (e) { if (e.grab && !['none', 'mute', 'private', 'drm', 'gone', 'big', 'long', 'geo', 'bad'].includes(e.grab)) D.note({ area: 'files', code: 'grab.' + e.grab, title: `تحميل من ${siteOf(p.url)}: ${e.message}`, err: e, level: 'warn', detail: hostOf(p.url) }); throw e; }
  const first = !(await db.getSettings()).grab_said; if (first) await db.setSetting('grab_said', true); return { media: [Number(r.m.id)], note: `${line(r)}${first ? '\nمحفوظ في مكتبتك. لو بتنشره أو تحطه في إعلان، خذ إذن صاحبه أول.' : ''}` };
});
/** رسالة فيها روابط: ينزّلها لو هذا المطلوب، أو يرجع null ويكمل الكلام طبيعي */
async function take(links, text, { source, enqueue }) {
  const w = intent(text), sure = links.filter(m => isClip(m.url)); if (!w.get) return null; let go = w.alone ? sure : links; if (w.alone && !sure.length) { go = []; for (const m of links) if (await says(m.url)) go.push(m); } if (!go.length) return null;
  const n = go.length, js = []; for (const m of go) js.push(await enqueue('grab.link', `تحميل من ${siteOf(m.url)}`, { payload: { url: m.url, audio: w.audio, source }, dedupe: `grab${w.audio ? 'a' : 'v'}:${m.url}`.slice(0, 200) })); return { jobs: js, text: n === 1 ? `أبشر، أنزّل${w.audio ? ' صوته' : 'ه'} لك من ${siteOf(go[0].url)}.` : `أبشر، أنزّل لك الـ${n}.` };
}
// صفحة من موقع ما نعرفه: هل هي نفسها تقول إنها صفحة مقطع؟ (مقال فيه فيديو جانبي يبقى مقال)
const says = url => Promise.race([L.fetchPage(url).then(p => /^(video|audio)\//.test(p.type) || clipPage(p.html), () => false), new Promise(r => setTimeout(() => r(false), 9000).unref())]);
const clipPage = h => { const ty = (/<meta[^>]+og:type[^>]*>/i.exec(h) || [''])[0]; if (/content=["']article/i.test(ty)) return false; return /content=["']video/i.test(ty) || /<meta[^>]+(og:video|twitter:player)\b/i.test(h) || /<video[\s>]/i.test(h) && h.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/<title[\s\S]*?<\/title>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().length < 500; };
/** رابط مقطع ومعه كلام ثاني («سوي منه إعلان»): ننزّله أول عشان الفريق يشتغل على المقطع نفسه */
async function bring(links, text, { source, ms = 150000 } = {}) {
  const w = intent(text), l = links.filter(m => isClip(m.url)); let error = ''; if (!l.length || w.get) return { media: [], error }; const s = AbortSignal.timeout(ms);
  const media = (await Promise.all(l.map(m => fetchOne(m.url, { source, signal: s }).then(r => ({ ...r.m, from: m.url }), e => { error = D.nice(e); D.note({ area: 'files', code: 'grab.' + (e.grab || 'x'), err: e, level: 'warn' }); return null; })))).filter(Boolean); return { media, error };
}

// المواقع تغيّر طريقتها كل فترة. التحديث بأمر المالك بس، ومن المصدر الرسمي (PyPI)، وفي مجلد مستقل: لو فشل تبقى النسخة الأساسية
async function version() { return run(['--version'], { ms: 20000 }).then(v => v.split('\n').pop(), () => null); }
async function update() {
  const tmp = `${NEW}.${crypto.randomBytes(4).toString('hex')}`; await fsp.mkdir(path.dirname(NEW), { recursive: true });
  await new Promise((ok, no) => { const p = spawn('python3', ['-m', 'pip', 'install', '--quiet', '--no-cache-dir', '--disable-pip-version-check', '--target', tmp, 'yt-dlp[default]'], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, PYTHONSAFEPATH: '1' } }); let e = ''; const t = setTimeout(() => p.kill('SIGKILL'), 240000); p.stderr.on('data', c => { e = (e + c).slice(-2000); }); p.on('error', no); p.on('close', c => { clearTimeout(t); c === 0 ? ok() : no(fail('net', 'ما قدرت أنزّل التحديث. جرّب بعد شوي.', e)); }); });
  const old = await version(), bak = `${NEW}.old`; await fsp.rm(bak, { recursive: true, force: true }); if (fs.existsSync(NEW)) await fsp.rename(NEW, bak); await fsp.rename(tmp, NEW); const v = await version(); if (!v) { await fsp.rm(NEW, { recursive: true, force: true }); if (fs.existsSync(bak)) await fsp.rename(bak, NEW); throw fail('miss', 'النسخة الجديدة ما اشتغلت، ورجعت القديمة.'); } await fsp.rm(bak, { recursive: true, force: true }); await db.log('settings', `⬇️ أداة التحميل: ${old || '-'} ← ${v}`); return { old, version: v };
}
const asksUpdate = t => /^(حدث|حدثي|حدثوا|تحديث) (اداه|ادوات) التحميل$/.test(N(t));

T.download_video = { name: 'download_video', description: 'ينزّل المقطع الموجود في رابط (تيك توك، سناب، إنستقرام، إكس، يوتيوب، أو أي صفحة عامة فيها مقطع) ويحفظه في مكتبة المالك ويرجع رقمه، فتقدر تعرضه أو تشتغل عليه. audio للصوت بس. ما ينزّل الخاص أو المحمي.', input_schema: S({ url: str('الرابط'), audio: bool('true = الصوت بس (MP3)') }, ['url']), handler: async (a, ctx = {}) => { const r = await fetchOne(a.url, { audio: !!a.audio, source: ctx.channel && ctx.channel !== 'dashboard' ? ctx.channel : 'chat', signal: AbortSignal.timeout(240000) }), c = require('./als').get('chat'); if (c && c.cards) c.cards.push({ id: r.m.id }); return `${line(r)} رقمه في المكتبة ${r.m.id}.`; } };
module.exports = { intent, known, isClip, clipPage, peek, pull, fetchOne, take, bring, update, asksUpdate, version, why, siteOf, URLS, MAX };
