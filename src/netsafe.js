// عنوان عام ولا داخلي؟ المكان الوحيد لهذا السؤال.
// المواقع الكبيرة لها عناوين IPv6 (2a03:…)، فما نحسب أي عنوان فيه «:» داخلي: نقارن بالنطاقات المحجوزة نفسها.
const net = require('net'), dns = require('dns'), http = require('http');
const BAD = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) BAD.addSubnet(a, n, 'ipv4'); // وتشمل ‎::ffff:10.0.0.1
for (const [a, n] of [['::', 127], ['64:ff9b:1::', 48], ['100::', 64], ['2002::', 16], ['fc00::', 7], ['fe80::', 9], ['ff00::', 8]]) BAD.addSubnet(a, n, 'ipv6');
const privateIp = ip => { const f = net.isIP(ip); return !f || BAD.check(ip, f === 6 ? 'ipv6' : 'ipv4'); };
const privateHost = x => { const h = String(x || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, ''); return net.isIP(h) ? privateIp(h) : !h.includes('.') || /\.(localhost|local|internal|lan|home|home\.arpa|ts\.net)$/.test(h); };
const deny = () => Object.assign(new Error('الرابط غير مسموح'), { code: 'EPRIVATE' });
/** عناوين الموقع بعد التأكد إنها كلها عامة. يمر من dns.lookup عشان يستفيد من dnsfix */
const publicIps = host => new Promise((ok, no) => { if (privateHost(host)) return no(deny()); dns.lookup(String(host).replace(/^\[|\]$/g, ''), { all: true }, (e, l) => e ? no(e) : !l.length || l.some(x => privateIp(x.address)) ? no(deny()) : ok(l)); });
const look = (h, o, cb) => { if (typeof o === 'function') { cb = o; o = {}; } publicIps(h).then(l => o && o.all ? cb(null, l) : cb(null, l[0].address, l[0].family), e => cb(e)); };

/** وسيط داخل الحاوية لبرنامج يفتح روابط بنفسه (أداة التحميل). كل اتصال يمر منه، فلو الصفحة نفسها حطت عنوان داخلي ينرفض، حتى لو تغيّر العنوان بعد الفحص */
let px = null;
function proxy() {
  return px = px || new Promise((ok, no) => {
    const WHY = 'Internal address', code = e => e && e.code === 'EPRIVATE' ? [403, WHY] : [502, 'Unreachable'];
    const s = http.createServer((q, r) => {
      let u; try { u = new URL(q.url); } catch (_) {} if (!u || u.protocol !== 'http:' || privateHost(u.hostname)) { r.writeHead(403, WHY); return r.end(); }
      const h = { ...q.headers }; delete h['proxy-connection']; delete h['proxy-authorization'];
      const p = http.request({ host: u.hostname.replace(/^\[|\]$/g, ''), port: u.port || 80, path: u.pathname + u.search, method: q.method, headers: h, setHost: false, lookup: look, autoSelectFamily: true, timeout: 60000 }, x => { r.writeHead(x.statusCode, x.statusMessage, x.rawHeaders); x.on('error', () => r.destroy()); x.pipe(r); });
      p.on('timeout', () => p.destroy(new Error('timeout'))); p.on('error', e => { if (r.headersSent) return r.destroy(); r.writeHead(...code(e)); r.end(); }); r.on('close', () => p.destroy()); q.on('error', () => p.destroy()); q.pipe(p);
    });
    s.on('connect', (q, c, head) => {
      const m = /^\[?([^\]]+?)\]?:(\d{1,5})$/.exec(q.url), bad = e => { const [n, t] = code(e); c.end(`HTTP/1.1 ${n} ${t}\r\nConnection: close\r\n\r\n`); }; c.on('error', () => c.destroy()); if (!m || privateHost(m[1])) return bad(deny());
      let up; try { up = net.connect({ host: m[1], port: Number(m[2]), lookup: look, autoSelectFamily: true }); } catch (e) { return bad(e); } let open = false;
      up.on('connect', () => { open = true; c.write('HTTP/1.1 200 Connection Established\r\n\r\n'); if (head && head.length) up.write(head); up.pipe(c); c.pipe(up); }); up.on('error', e => open ? c.destroy() : bad(e)); up.setTimeout(90000, () => up.destroy()); up.on('close', () => c.destroy()); c.on('close', () => up.destroy());
    });
    s.on('clientError', (_, c) => c.destroy()); s.on('error', e => { px = null; no(e); }); s.listen(0, '127.0.0.1', () => { s.unref(); ok(`http://127.0.0.1:${s.address().port}`); });
  });
}
module.exports = { privateIp, privateHost, publicIps, proxy, deny };
