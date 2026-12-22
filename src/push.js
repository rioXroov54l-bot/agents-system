// إشعارات الجوال (Web Push): توصل لجوال المالك عن طريق خدمة جهازه (Apple أو Google)، والمحتوى مشفر من طرف لطرف (RFC 8291) فما ينقري بالطريق.
// تشتغل بس على الأجهزة اللي فعّلها المالك بنفسه من داخل التطبيق.
const crypto = require('crypto'), db = require('./db'), bus = require('./bus');
const u8 = s => Buffer.from(String(s || ''), 'base64url'), b64 = b => Buffer.from(b).toString('base64url');
const HOSTS = /^(?:[\w-]+\.)*(?:push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
const okUrl = u => { try { const x = new URL(u); return x.protocol === 'https:' && HOSTS.test(x.hostname) || !!process.env.PUSH_TEST && x.origin === process.env.PUSH_TEST; } catch (_) { return false; } };
const SUBJECT = 'https://github.com/rioXroov54l-bot/agents-system'; // جهة الاتصال المطلوبة في المعيار، وهي رابط المشروع العام

// مفتاح السيرفر: ينولد مرة وحدة وينحفظ مشفر
let K = null;
const keys = () => K = K || load().catch(e => { K = null; throw e; }); // طلبين مع بعض ما يولدون مفتاحين
async function load() {
  const s = await db.getSettings(), V = require('./vault'); let j = null; if (s.push_key) try { j = V.dec(s.push_key).jwk; } catch (_) { j = null; }
  if (!j) { const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }); j = privateKey.export({ format: 'jwk' }); await db.setSetting('push_key', V.enc({ jwk: j })); await db.q('DELETE FROM push_subs'); }
  return { priv: crypto.createPrivateKey({ key: j, format: 'jwk' }), pub: b64(Buffer.concat([Buffer.from([4]), u8(j.x), u8(j.y)])) };
}
/** تشفير aes128gcm حسب RFC 8291 وRFC 8188 */
function seal({ p256dh, auth }, data, { salt = crypto.randomBytes(16), eph } = {}) {
  const ua = u8(p256dh), e = eph || crypto.createECDH('prime256v1'); if (!eph) e.generateKeys(); const as = e.getPublicKey(), h = (k, d) => crypto.createHmac('sha256', k).update(d).digest(), tx = s => Buffer.from(s + '\0\x01', 'latin1');
  const prk = h(salt, h(h(u8(auth), e.computeSecret(ua)), Buffer.concat([Buffer.from('WebPush: info\0'), ua, as, Buffer.from([1])]))), c = crypto.createCipheriv('aes-128-gcm', h(prk, tx('Content-Encoding: aes128gcm')).subarray(0, 16), h(prk, tx('Content-Encoding: nonce')).subarray(0, 12)), body = Buffer.concat([c.update(Buffer.concat([Buffer.from(data), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const head = Buffer.alloc(21); salt.copy(head); head.writeUInt32BE(4096, 16); head[20] = as.length; return Buffer.concat([head, as, body]);
}
const jwt = (k, aud) => { const t = [{ typ: 'JWT', alg: 'ES256' }, { aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUBJECT }].map(x => b64(JSON.stringify(x))).join('.'); return `vapid t=${t}.${b64(crypto.sign('sha256', Buffer.from(t), { key: k.priv, dsaEncoding: 'ieee-p1363' }))}, k=${k.pub}`; };

// ---------- الأجهزة ----------
const subs = () => db.many('SELECT * FROM push_subs ORDER BY id'), view = r => ({ id: r.id, name: r.label, at: r.created_at, last: r.last_ok, trouble: r.fails > 2 ? 'ما قدرنا نوصله آخر مرة' : null, key: crypto.createHash('sha1').update(r.endpoint).digest('hex').slice(0, 12) });
async function add(b, ua = '') {
  const s = b && b.sub || {}, k = s.keys || {}; if (!okUrl(s.endpoint)) throw new Error('خدمة الإشعارات في هذا المتصفح غير معروفة'); if (u8(k.p256dh).length !== 65 || u8(k.auth).length !== 16) throw new Error('بيانات الإشعار ناقصة. جرّب مرة ثانية.');
  await keys(); // المفتاح ينحفظ قبل أي جهاز: توليده بعدين يلغي الأجهزة المسجلة
  const label = String(b.label || '').slice(0, 60) || (/iPhone/.test(ua) ? 'الآيفون' : /iPad/.test(ua) ? 'الآيباد' : /Android/.test(ua) ? 'أندرويد' : /Mac OS/.test(ua) ? 'الماك' : /Windows/.test(ua) ? 'الويندوز' : 'جهاز'); if (Number((await db.one('SELECT count(*) n FROM push_subs')).n) >= 12) await db.q('DELETE FROM push_subs WHERE id = (SELECT id FROM push_subs ORDER BY coalesce(last_ok, created_at) LIMIT 1)');
  return view(await db.one('INSERT INTO push_subs (endpoint, p256dh, auth, label) VALUES ($1,$2,$3,$4) ON CONFLICT (endpoint) DO UPDATE SET p256dh=$2, auth=$3, label=$4, fails=0 RETURNING *', [s.endpoint, k.p256dh, k.auth, label]));
}
const drop = async id => { await db.q('DELETE FROM push_subs WHERE id=$1', [Number(id)]); };

async function post(r, n, k) {
  const body = seal(r, JSON.stringify(n)); if (body.length > 4000) throw new Error('الإشعار طويل'); const res = await fetch(r.endpoint, { method: 'POST', headers: { authorization: jwt(k, new URL(r.endpoint).origin), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: String(n.ttl || 86400), urgency: n.quiet ? 'normal' : 'high', ...(n.tag ? { topic: crypto.createHash('sha1').update(n.tag).digest('base64url').slice(0, 24) } : {}) }, body, signal: AbortSignal.timeout(12000), redirect: 'error' }); await res.arrayBuffer().catch(() => {});
  return res.status;
}
/** يرسل لكل أجهزة المالك ويرجع كم جهاز استلم. الجهاز اللي ألغى الاشتراك ينشال لحاله */
async function send(n) {
  const l = await subs(); if (!l.length) return 0; const k = await keys(), p = { title: String(n.title || 'سكرتيري').slice(0, 80), body: String(n.body || '').replace(/\*\*|[_`#]/g, '').replace(/\s*\n+\s*/g, ' ').trim().slice(0, 320), url: n.url || '/', tag: n.tag || undefined, badge: n.badge || undefined, ttl: n.ttl, quiet: n.quiet }; let ok = 0;
  await Promise.all(l.map(async r => { for (let i = 0; i < 3; i++) { let st = 0; try { st = await post(r, p, k); } catch (e) { st = 0; if (i === 2) console.error('push', e.message); } if (st >= 200 && st < 300) { ok++; await db.q('UPDATE push_subs SET last_ok=now(), fails=0 WHERE id=$1', [r.id]); return; } if (st === 404 || st === 410) return drop(r.id); if (st && st !== 429 && st < 500) break; if (i < 2) await new Promise(z => setTimeout(z, 700 * (i + 1) ** 2)); } await db.q('UPDATE push_subs SET fails=fails+1 WHERE id=$1', [r.id]); }));
  return ok;
}
const has = async () => Number((await db.one('SELECT count(*) n FROM push_subs')).n) > 0;

function mount(app, act) {
  app.get('/api/push', act(async () => { const s = await db.getSettings(); return { key: (await keys()).pub, devices: (await subs()).map(view), results_to: s.results_to || null, telegram: !!(require('./channels').tgEnabled() && await require('./channels').ownerTelegramId().catch(() => null)), whatsapp: !!require('./config').OWNER_PHONE && require('./channels').evoEnabled() }; }));
  app.post('/api/push', act(async q => { if (q.body && q.body.results_to !== undefined) { const l = (Array.isArray(q.body.results_to) ? q.body.results_to : []).filter(x => ['push', 'telegram', 'whatsapp'].includes(x)); await db.setSetting('results_to', l); return { results_to: l }; } return add(q.body, q.get('user-agent') || ''); }));
  app.delete('/api/push/:id', act(async q => { await drop(q.params.id); return { ok: true }; }));
  app.post('/api/push/test', act(async () => { const n = await send({ title: 'سكرتيري', body: 'الإشعارات شغالة. أي نتيجة تخلص توصلك هنا.', url: '/#home', tag: 'test' }); if (!n) throw new Error('ما وصل لأي جهاز. فعّل الإشعارات من جوالك أول.'); return { sent: n }; }));
}
module.exports = { keys, seal, jwt, add, drop, subs, send, has, mount, okUrl, b64, u8 }; void bus;
