// «المجلس من برا البيت»: شبكة خاصة (Tailscale) بين جوال المالك وجهازه، بدون أي رابط عام.
// مطفي دايم لين المالك يكتب الأمر بنفسه ويسجل دخوله. الأداة الذكية ما عندها صلاحية تفتحه.
// كل شي هنا معزول: لو البرنامج مو موجود أو تعطل، السكرتير يكمل عادي.
const { spawn } = require('child_process'), fs = require('fs'), path = require('path'), C = require('./config'), db = require('./db');
const CLI = process.env.TS_CLI || 'tailscale', DAEMON = process.env.TS_DAEMON || 'tailscaled', SOCK = process.env.TS_SOCK || '/tmp/tailscaled.sock', NAME = 'sakrtiri', WAIT = 15 * 6e4;
const sleep = ms => new Promise(r => setTimeout(r, ms)), LINK = /https:\/\/login\.tailscale\.com\/[^\s"']+/;
let proc = null, want = false, fails = 0, flow = null, gen = 0;

function daemon() {
  if (proc) return; const dir = path.resolve(C.DATA_DIR, 'tailscale'); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); const at = Date.now();
  const p = proc = spawn(DAEMON, ['--tun=userspace-networking', '--statedir=' + dir, '--socket=' + SOCK, '--no-logs-no-support'], { stdio: 'ignore' });
  p.on('error', e => { if (proc === p) proc = null; want = false; console.error('remote', e.code || e.message); });
  p.on('exit', () => { if (proc !== p) return; proc = null; if (!want) return; fails = Date.now() - at > 6e5 ? 0 : fails + 1; if (fails > 8) { want = false; return console.error('remote: وقف بعد محاولات'); } setTimeout(() => { if (want) daemon(); }, Math.min(60000, 2000 * 2 ** fails)).unref(); });
}
// يشغّل أمر، ولو طلع فيه رابط موافقة يوصله للمالك مرة وحدة
function cli(args, { ms = 20000, onLink } = {}) {
  return new Promise(ok => { let out = '', sent = false; const p = spawn(CLI, ['--socket=' + SOCK, ...args], { stdio: ['ignore', 'pipe', 'pipe'] }), t = setTimeout(() => p.kill(), ms), eat = d => { out = (out + d).slice(-200000); const m = !sent && onLink && out.match(LINK); if (m) { sent = true; onLink(m[0]); } };
    p.stdout.on('data', eat); p.stderr.on('data', eat); p.on('error', e => { clearTimeout(t); ok({ code: -1, out: e.code || e.message }); }); p.on('close', code => { clearTimeout(t); ok({ code: code === null ? -2 : code, out }); }); });
}
async function state() { const r = await cli(['status', '--json'], { ms: 8000 }); const i = r.out.indexOf('{'); try { const j = JSON.parse(r.out.slice(i, r.out.lastIndexOf('}') + 1)); return { s: j.BackendState, dns: String((j.Self || {}).DNSName || '').replace(/\.$/, ''), ip: ((j.Self || {}).TailscaleIPs || []).find(x => /^100\./.test(x)) || null }; } catch (_) { return { s: r.out === 'ENOENT' ? 'missing' : 'down' }; } }
async function ready() { for (let i = 0; i < 20; i++) { const s = await state(); if (s.s === 'missing') return s; if (s.s && !['down', 'NoState', 'Starting'].includes(s.s)) return s; if (!proc && !want) return { s: 'missing' }; await sleep(1000); } return state(); }
// رابط المالك: من برا لو مفعّل، وإلا رابط البيت
const url = async () => { const v = await saved().catch(() => ({})); return v.on && v.url && proc ? v.url : null; };
const save = o => db.setSetting('remote_access', o), saved = async () => (await db.getSettings()).remote_access || {};
const bye = u => `📱 **المجلس جاهز من أي مكان**\n${u}/#board\n\n1. تأكد إن تطبيق Tailscale في جوالك شغال (Connected)\n2. افتح الرابط في **Safari** (اضغط عليه مطولاً ثم «فتح في Safari»)\n3. اكتب كلمة سر اللوحة مرة وحدة\n   ولتطبيق على جوالك: مشاركة ← إضافة إلى الشاشة الرئيسية\n4. أول مرة ممكن ياخذ دقيقة لين يفتح\n\nالرابط ما يفتح إلا من أجهزتك. للإيقاف اكتب: **اقفل المجلس من برا**`;

async function run(say, g) {
  const live = () => g === gen; want = true; fails = 0; daemon(); let s = await ready(); if (!live()) return;
  if (s.s === 'missing') { want = false; return say('⚠️ برنامج الوصول من برا ما ركب على جهازك مع التحديث. السكرتير شغال عادي. صوّر هالرسالة وأرسلها في محادثة التطوير.'); }
  if (s.s !== 'Running') {
    let linked = false; const slow = setTimeout(() => { if (live() && !linked) say('⏳ خدمة Tailscale للحين ما ردت على جهازك. ممكن نت البيت بطيء أو مانعها. بكمل أحاول ربع ساعة.'); }, 60000);
    const r = await cli(['up', '--hostname=' + NAME, '--accept-dns=false', '--accept-routes=false'], { ms: WAIT, onLink: u => (linked = true) && live() && say(`🔐 **الخطوة 1 من 2: سجل دخولك**\n\nأول شي نزّل تطبيق **Tailscale** من App Store، وادخل فيه بحساب Apple أو Google حقك، ووافق على إعداد VPN.\n\nبعدها افتح هذا الرابط **بنفس الحساب** واضغط Connect:\n${u}\n\nالرابط لك أنت، لا ترسله لأحد. وعندك ربع ساعة.`) }); clearTimeout(slow); if (!live()) return; s = await state();
    if (s.s !== 'Running') return say(r.code === -2 ? '⌛ انتهى وقت تسجيل الدخول. اكتب «افتح المجلس من برا» وأرسل لك رابط جديد.' : '⚠️ ما كمل الاتصال. ممكن النت في البيت مانع Tailscale. جرب مرة ثانية: «افتح المجلس من برا».');
  }
  let asked = false; const SV = ['serve', '--bg', '--https=443', 'http://127.0.0.1:' + C.PORT], till = Date.now() + WAIT; let r = await cli(SV, { ms: WAIT, onLink: u => { if (!live()) return; asked = true; say(`🔐 **الخطوة 2 من 2: فعّل الرابط الآمن**\n\nافتح الرابط واضغط **Enable**. هذا اللي يخلي المايك والكاميرا يشتغلون:\n${u}\n\nلو فيه خيار اسمه Funnel **لا تفعّله**، لأنه يخلي الرابط عام.`); } }); if (!live()) return;
  // بعض النسخ تعطي الرابط وتطلع بدون ما تنتظر الموافقة: نعيد المحاولة لين يفعّله
  while (r.code !== 0 && asked && Date.now() < till) { await sleep(Number(process.env.TS_POLL) || 10000); if (!live()) return; r = await cli(SV, { ms: 60000 }); } if (!live()) return; s = await state();
  if (r.code === 0 && s.dns) { const url = 'https://' + s.dns; await save({ on: true, url }); return say(bye(url)); }
  if (s.ip) { const url = `https://${s.ip}:3443`; await save({ on: true, url }); return say(bye(url) + `\n\n${asked ? 'ما تفعّل' : 'ما اشتغل'} الرابط الآمن، فهذا رابط بديل. بيطلع لك تنبيه شهادة: اضغط «إظهار التفاصيل» ثم «زيارة موقع الويب هذا». الشهادة من جهازك.`); }
  return say('⚠️ ما قدرت أجهز الرابط. اكتب «افتح المجلس من برا» ونجرب مرة ثانية.');
}
async function open(say) {
  const v = await saved(); if (v.on && v.url && proc && (await state()).s === 'Running') return bye(v.url); if (flow) return '⏳ شغال عليها، شوف آخر رابط أرسلته لك وكمّل منه.';
  const g = ++gen; flow = run(t => Promise.resolve(say(t)).catch(e => console.error('remote say', e.message)), g).catch(e => { console.error('remote', e.message); return say('⚠️ ما قدرت أجهز الوصول من برا: ' + String(e.message).slice(0, 120)); }).finally(() => { if (g === gen) flow = null; }); return '📱 أجهز لك المجلس من أي مكان. ثواني وأرسل لك الرابط الأول…';
}
async function close() { gen++; flow = null; await save({ on: false }); if (proc) { await cli(['serve', 'reset'], { ms: 8000 }); await cli(['down'], { ms: 8000 }); } want = false; const p = proc; proc = null; if (p) p.kill(); return '🔒 قفلت الوصول من برا. اللوحة تفتح من البيت بس.'; }
// بعد إعادة التشغيل: يرجع لحاله لو المالك كان مفعله
async function boot() { try { if (!(await saved()).on) return; want = true; daemon(); } catch (e) { console.error('remote boot', e.message); } }
// وضعه الحقيقي لصفحة الصحة. الصيانة ترجّع اللي المالك فعّله بنفسه بس (boot)، وما تفتح شي جديد
async function status() { const v = await saved().catch(() => ({})); if (!v.on) return { on: false }; if (!proc) return { on: true, ok: false, error: want ? 'يرجع يتصل' : 'البرنامج واقف' }; const s = (await state()).s; return { on: true, ok: s === 'Running', error: s === 'Running' ? '' : s === 'NeedsLogin' ? 'يحتاج تسجيل دخولك من جديد' : 'ما يتصل' }; }
async function command(text, say) {
  const t = require('./board/commands').norm(text || ''); if (!t || t.length > 60) return null;
  if (/^(اقفل|قفل|سكر|وقف|اوقف|الغ|الغي) (المجلس|اللوحه|السكرتير|الوصول|الدخول) من (برا|بره|بر|بري|براا|برة|خارج|بعيد|الجوال|جوالي|جوال)( البيت)?$/.test(t)) return close();
  if (/^((افتح|شغل|فعل|ابي|ابغي|ابي افتح|ابغي افتح|انا ابي افتح)( لي)? )?(المجلس|اللوحه|السكرتير|الوصول|الدخول) (من|علي) (برا|بره|بر|بري|براا|برة|خارج|بعيد|الجوال|جوالي|جوال)( البيت)?$/.test(t)) return open(say);
  return null;
}
process.on('exit', () => { if (proc) try { proc.kill(); } catch (_) {} });
module.exports = { url, command, open, close, boot, state, status };
