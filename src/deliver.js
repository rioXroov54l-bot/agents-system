// يرسل الملف نفسه للمالك على قناته (تيليجرام/واتساب). لو أكبر من حد القناة يرسل النسخة الخفيفة ويقول وين الأصل.
const fsp = require('fs/promises'), C = require('./config'), L = require('./library');
const LIMIT = { telegram: 49e6, whatsapp: 60e6 };
async function send(channel, file, { name, mime, w, h, duration }, caption = '') {
  const ch = require('./channels'), vid = /^video\//.test(mime), img = /^image\/(jpeg|png|webp)$/.test(mime), size = (await fsp.stat(file)).size; if (size > LIMIT[channel]) return false;
  if (channel === 'telegram') { if (!ch.tgEnabled()) return false; const id = await ch.ownerTelegramId(); if (!id) return false; const fd = new FormData(), photo = img && size < 9e6, aud = /^audio\//.test(mime); fd.append('chat_id', String(id)); if (caption) fd.append('caption', caption.slice(0, 1000)); if (vid) { fd.append('supports_streaming', 'true'); fd.append('width', String(w || 0)); fd.append('height', String(h || 0)); fd.append('duration', String(Math.round(duration || 0))); } fd.append(vid ? 'video' : photo ? 'photo' : aud ? 'audio' : 'document', new Blob([await fsp.readFile(file)], { type: mime }), name); const r = await fetch(`${ch.TG_BASE}/bot${C.TELEGRAM_BOT_TOKEN}/${vid ? 'sendVideo' : photo ? 'sendPhoto' : aud ? 'sendAudio' : 'sendDocument'}`, { method: 'POST', body: fd, signal: AbortSignal.timeout(240000) }).then(x => x.json()); return !!r.ok; }
  if (channel === 'whatsapp') { if (!ch.evoEnabled() || !C.OWNER_PHONE) return false; await ch.evo('POST', `/message/sendMedia/${C.EVOLUTION_INSTANCE}`, { number: C.OWNER_PHONE, mediatype: vid ? 'video' : img ? 'image' : 'document', mimetype: mime, caption: caption.slice(0, 1000), media: (await fsp.readFile(file)).toString('base64'), fileName: name }); return true; } return false;
}
const openLink = async m => { const u = await require('./remote').url().catch(() => null); return `${u || C.PUBLIC_URL || ''}/#library/${m.id}`; };
async function toOwner(channel, m, caption) {
  if (!LIMIT[channel]) return false; const file = await L.fileOf(m), meta = { name: m.name, mime: m.mime || 'application/octet-stream', w: m.w, h: m.h, duration: Number(m.duration) }; if (await send(channel, file, meta, caption || m.descr && m.descr.slice(0, 200) || '')) return true;
  if (m.proxy && await send(channel, L.full(m.proxy), { ...meta, name: m.name.replace(/\.\w+$/, '') + '.mp4', mime: 'video/mp4' }, `${caption ? caption + '\n' : ''}هذي نسخة خفيفة. الأصل (${L.size(Number(m.size))}) في المكتبة.`)) return true;
  const t = `«${m.name}» (${L.size(Number(m.size))}) أكبر من حد الإرسال هنا. تفتحه من المكتبة:\n${await openLink(m)}`, ch = require('./channels'); if (channel === 'telegram') { const id = await ch.ownerTelegramId(); if (id) await ch.tgSend(id, t); } else if (C.OWNER_PHONE) await ch.sendWhatsApp(C.OWNER_PHONE, t); return false;
}
module.exports = { send, toOwner, openLink };
