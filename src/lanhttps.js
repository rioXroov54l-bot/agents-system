// رابط آمن داخل البيت (https على 3443): المتصفح ما يفتح المايك والكاميرا من الجوال إلا على https.
// الشهادة تنولد على الجهاز نفسه وتبقى فيه، فالجوال يعرض تنبيه أول مرة وهذا متوقع.
const fs = require('fs'), path = require('path'), https = require('https'), { execFileSync } = require('child_process'), C = require('./config');
let up = false;
function start(app) {
  if (process.env.LAN_HTTPS !== '1') return; const port = Number(process.env.LAN_HTTPS_PORT) || 3443, dir = path.join(path.resolve(C.DATA_DIR), 'tls'), key = path.join(dir, 'key.pem'), crt = path.join(dir, 'cert.pem');
  try {
    const old = fs.existsSync(crt) && Date.now() - fs.statSync(crt).mtimeMs > 700 * 864e5; if (!fs.existsSync(key) || !fs.existsSync(crt) || old) { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', crt, '-days', '820', '-subj', '/CN=Sakrtiri', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1', '-addext', 'extendedKeyUsage=serverAuth'], { stdio: 'ignore', timeout: 60000 }); fs.chmodSync(key, 0o600); }
    const s = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(crt) }, app); s.on('error', e => { up = false; console.error('lan https', e.message); }); s.listen(port, () => { up = true; console.log('🔒 رابط الجوال الآمن على المنفذ', port); }); return s;
  } catch (e) { console.error('lan https', e.message); }
}
module.exports = { start, port: () => up ? Number(process.env.LAN_HTTPS_PORT) || 3443 : null };
