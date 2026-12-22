// الوارد من واتساب وتيليجرام والإيميل: كل ملف يدخل المكتبة، واللي ينرسل ورا بعض يصير مجموعة وحدة ورسالة وحدة.
const L = require('./library'), D = require('./diag'), groups = new Map(), WAIT = Number(process.env.INTAKE_WAIT_MS || 5000);
// files: [{ buf | b64, name, mime }]. يرجع بسرعة، والرد يوصل من المحادثة
async function take(channel, { files = [], text = '', uid } = {}, say) {
  let g = groups.get(channel); if (!files.length) { if (!g) return require('./chat').post({ channel, text, uid: uid && `${channel.slice(0, 2)}-${uid}` }); g.texts.push(text); return flush(channel, g); } // كلام بعد الملفات على طول = عنها
  if (!g) { g = { set: L.newSet({ source: channel, conv: 'main' }), ids: [], texts: [], bad: [], busy: 0, say }; groups.set(channel, g); } clearTimeout(g.timer); g.busy++; if (text) g.texts.push(text);
  try { const s = await g.set; for (const f of files) { try { const m = await L.add({ buf: f.buf || Buffer.from(f.b64, 'base64'), name: f.name, mime: f.mime || '', source: channel, set: s.id, note: text || undefined }); g.ids.push(m.id); } catch (e) { g.bad.push(`${f.name || 'ملف'}: ${D.nice(e)}`); await D.note({ area: 'intake', code: channel, err: e }); } } } finally { g.busy--; }
  if (!g.busy && groups.get(channel) === g) { clearTimeout(g.timer); g.timer = setTimeout(() => flush(channel, g).catch(e => console.error('intake', e.message)), WAIT); }
}
async function flush(channel, g) {
  if (g.busy) { g.wait = true; for (let i = 0; g.busy && i < 600; i++) await new Promise(r => setTimeout(r, 100)); } if (groups.get(channel) !== g) return; clearTimeout(g.timer); groups.delete(channel); const text = [...new Set(g.texts)].join('\n').trim();
  if (g.bad.length && g.say) await g.say(`⚠️ ما قدرت أستلم ${g.bad.length === 1 ? 'ملف' : g.bad.length + ' ملفات'}: ${g.bad[0]}`).catch(() => {}); if (!g.ids.length && !text) return; return require('./chat').post({ channel, text, media: [...new Set(g.ids)], set: (await g.set).id });
}
module.exports = { take };
