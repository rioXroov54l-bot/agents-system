// حل حجب DNS: بعض مزودي النت (مثل نت البيت في السعودية) يردون «الموقع غير موجود» (NXDOMAIN)
// لعناوين معينة — منها api.telegram.org — فتيليجرام يوقف مع إن الموقع نفسه شغال.
// الحل: لو البحث العادي فشل، نسأل DNS مشفّر عبر HTTPS (Cloudflare ثم Google) بعناوين IP مباشرة،
// فما يقدر المزود يتدخل. يشتغل لكل الطلبات (fetch يستخدم dns.lookup) بدون ما نعدل أماكن الاستدعاء.
const dns = require('dns');
const net = require('net');

const DOH = (process.env.DOH_URLS || 'https://1.1.1.1/dns-query,https://8.8.8.8/resolve')
  .split(',').map(s => s.trim()).filter(Boolean);
// آخر حل لو حتى DNS المشفّر ما رد (عناوين تيليجرام الثابتة المعروفة)
const STATIC = { 'api.telegram.org': ['149.154.167.220'] };
const FAIL = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ESERVFAIL', 'ENODATA', 'EAI_FAIL']);
const cache = new Map(); // host -> { ips, until }
const stats = { used: 0, last: null };

async function doh(host) {
  const hit = cache.get(host);
  if (hit && hit.until > Date.now()) return hit.ips;
  for (const base of DOH) {
    try {
      const r = await fetch(`${base}?name=${encodeURIComponent(host)}&type=A`, {
        headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(6000)
      });
      if (!r.ok) continue;
      const j = await r.json();
      const ans = (j.Answer || []).filter(a => a.type === 1 && net.isIPv4(a.data));
      if (ans.length) {
        const ttl = Math.max(60, Math.min(3600, ...ans.map(a => a.TTL || 300)));
        const ips = ans.map(a => a.data);
        cache.set(host, { ips, until: Date.now() + ttl * 1000 });
        return ips;
      }
    } catch (_) { /* نجرب اللي بعده */ }
  }
  if (STATIC[host]) return STATIC[host];
  return null;
}

let installed = false;
function install() {
  if (installed || process.env.DNS_FALLBACK === 'off') return;
  installed = true;
  const orig = dns.lookup;
  dns.lookup = function (host, options, callback) {
    if (typeof options === 'function') { callback = options; options = {}; }
    const opts = typeof options === 'number' ? { family: options } : (options || {});
    return orig.call(dns, host, options, (err, address, family) => {
      // نتدخل بس لو البحث العادي فشل، ولعنوان اسم (مو IP ولا اسم داخلي بدون نقطة)
      if (!err || !FAIL.has(err.code) || net.isIP(host) || !String(host).includes('.') || opts.family === 6) {
        return callback(err, address, family);
      }
      doh(String(host).toLowerCase()).then(ips => {
        if (!ips || !ips.length) return callback(err);
        stats.used++; stats.last = { host, at: new Date().toISOString() };
        if (opts.all) return callback(null, ips.map(a => ({ address: a, family: 4 })));
        callback(null, ips[0], 4);
      }, () => callback(err));
    });
  };
}

module.exports = { install, doh, stats };
