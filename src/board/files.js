// ملفات المالك داخل الاجتماع: تدخل المكتبة، تنعرض على الشاشة، تتحلل فعلاً، والمدير المعني يعلق من نفسه. الاجتماع ما يوقف أبداً
const L = require('../library'), db = require('../db'), PS = require('./personas'), Topic = require('./topic'), { pictures } = require('../files-tools');
const W = () => require('./work'), VIS = ['image', 'video', 'design', 'audio'];
// مين المعني بهالملفات؟ حسب نوعها ومحتواها الفعلي
function ownerOf(list) { const n = list.filter(m => VIS.includes(m.kind)).length; if (n * 2 >= list.length) return 'cmo'; if (list.some(m => m.kind === 'site')) return 'cto'; const ext = re => list.filter(m => re.test(m.name)).length * 2 >= list.length; if (ext(/\.(xlsx?|csv|numbers)$/i)) return 'cfo'; if (ext(/\.(js|ts|py|html?|css|json|php|sql|zip)$/i)) return 'cto'; const o = Topic.owner(list.map(m => `${m.name} ${String(m.text || m.descr || '').slice(0, 1500)}`).join(' ')); return o ? o.who : 'ceo'; }
const say = l => { const s = { videos: 0, images: 0, audios: 0, docs: 0, links: 0 }; for (const m of l) s[{ video: 'videos', image: 'images', design: 'images', audio: 'audios', link: 'links' }[m.kind] || 'docs']++; return L.setName(s) || 'ملف'; };
/** وصلت ملفات للاجتماع (من الجوال أو من المكتبة) */
async function received(room, { set, ids = [], text = '', quiet } = {}) {
  let l = await L.pick({ ids, set }); if (!l.length) throw new Error('ما وصلت الملفات'); const k = l.map(m => m.id); await db.q('UPDATE media SET room_id=coalesce(room_id,$2) WHERE id = ANY($1)', [k, room.id]); if (set) await db.q('UPDATE media_sets SET room_id=coalesce(room_id,$2), updated_at=now() WHERE id=$1', [String(set), room.id]);
  const m = await room.add('owner', 'files', `أرسل ${say(l)}`, { media: k, ...(set ? { set: String(set) } : {}), status: 'analyzing' }); room.emit('msg', { msg: m }); await W().gallery(room.id, l); const g = room.gen, set_ = async s => { m.meta = { ...m.meta, status: s }; await db.q('UPDATE board_msgs SET meta=$2 WHERE id=$1', [m.id, JSON.stringify(m.meta)]); room.emit('patch', { msg: m }); };
  const hd = room.st.hold, h = hd && Date.now() - hd.at < 90 * 6e4 && require('../awaiting').fits(hd, l, text) ? hd : null; if (h) room.st.hold = null; // وعد فيها وقال وش يبي منها
  if (text) await room.say(h ? `${h.text}\n${text}` : text, { from: Date.now() });
  (async () => { l = await L.ready(k, { basic: true, ms: 90000 }); await set_(l.every(x => x.status === 'failed') ? 'failed' : 'processed'); if (h && !text) return void await room.run(require('./commands').parse(h.text, room.roster), h.text, { from: Date.now(), arrived: true }); if (quiet || text || room.status !== 'live' || g !== room.gen && Date.now() - room.lastOwner < 15000) return; // المالك كمّل كلامه: الملفات صارت بسياق المدراء وما نقاطعه
    const who = ownerOf(l), free = room.in(who) && !room.muted(who) ? who : room.host(), SP = require('../sparks'); if (who === 'cmo' && room.in('cmo') && !room.muted('cmo') && await SP.worth(l)) { const x = await require('../als').run({ room: room.id }, () => SP.propose({ media: k, set: set ? String(set) : null, room: room.id })).catch(e => { console.error('sparks', e.message); return null; }); if (room.status !== 'live') return; if (x) { if (g !== room.gen && Date.now() - room.lastOwner < 12000) { await room.add('cmo', 'say', `${x.comment} ${SP.pitch(x)}`, { sparks: x.id, quiet: true }).then(m => room.emit('msg', { msg: m })); return; } room.setFocus('cmo', true); return void await room.tell('cmo', `${x.comment} ${SP.pitch(x)}`, { sparks: x.id }); } } await look(room, free, l, { ask: `المالك أضاف ${say(l)} للاجتماع بدون كلام، وأنت المعني فيها. قل له بجملتين وش فيها فعلاً من اللي تشوفه، واقترح عليه أفضل شي تسوونه فيها بجملة.` });
  })().catch(e => { console.error('board files', e.message); set_('failed').catch(() => {}); }); return { msg: m.id, files: k };
}
// المدير يشوف الملفات نفسها ويكمل كلامه بناءً عليها
async function look(room, who, list, { ask, depth = 0 } = {}) {
  let l = await L.ready(list.slice(0, 24).map(m => m.id), { ms: 75000, basic: true }); l = l.map(m => ({ ...m, set_note: (list.find(x => x.id === m.id) || {}).set_note })); const blocks = await pictures(l, l.length > 6 ? 1 : l.length > 2 ? 2 : 4, 12);
  room.push({ who, blocks, depth: depth + 1, notools: depth >= 2, from: 0, ask: `${ask || 'رجعت لك الكلمة بعد ما شفت الملفات. كمّل مع المالك على طول.'}\nالملفات قدامك الحين (وانعرضت على الشاشة):\n${l.map(m => L.line(m, { long: l.length <= 3 })).join('\n').slice(0, 9000)}\nتكلم عن اللي شفته فعلاً بس. لو فيها شي ناقص أو ما انقرا قله.` });
}
// أداة look_files أثناء الكلام
async function lookTool(room, p, a, turn) {
  const depth = (turn && turn.depth) || 0; let l = await L.pick({ ids: a.ids, set: a.set }); if (!l.length && a.query) { const near = /(قبل شوي|رفعت|ارسلت|أرسلت|توي|الحين)/.test(a.query) ? await L.recentSets({ hours: 48, limit: 1, room: room.id }) : []; l = near.length ? await L.setItems(near[0].id) : (await L.search(a.query, { limit: 16 })).rows; }
  if (!l.length) { room.push({ who: p.key, depth: depth + 1, notools: true, from: 0, ask: 'دورت في ملفات المالك وما لقيت شي يطابق. قلها بصراحة بجملة، واسأله وش اسمها أو من وين أرسلها.' }); return 'ما لقيتها بسرعة، لحظة.'; }
  await W().gallery(room.id, l.slice(0, 40)); look(room, p.key, l, { depth }).catch(e => room.fail(e)); return 'لحظة، أشوفها.';
}
module.exports = { received, look, lookTool, ownerOf, say };
