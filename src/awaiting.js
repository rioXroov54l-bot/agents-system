// «بأرسل لك مقاطع الحين، سوي منها إعلان»: الطلب يوصل قبل الملفات. نمسكه، وينفذ لحاله أول ما توصل، من أي قناة.
const db = require('./db');
const N = s => String(s || '').replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى(?=\s|$)/g, 'ي').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
const SEND = '(?:ارسل|رسل|ارفع|رفع|اعطي|عطي|ابعث|بعث|اصور)', WILL = new RegExp(`(?:^| )(?:(?:ب|با)${SEND}|(?:راح|رح|الحين|بعد شوي|ابي|ابغي|خلني|لحظه) ${SEND})(?!ت|نا|وا)(?:ها|هم|ه)?(كم|ك)?(?= |$)`);
const NOUN = /^(?:و|ب|هال|ال)*(?:مقاطع|مقطع|صور|صوره|فيديو|فيديوهات|ملف|ملفات|لقطات|مواد|تصوير|مستند|مستندات|جدول|تسجيل|تسجيلات|فويس|شعار|لوقو|كشف|فاتوره|فواتير|عقد|منيو|سيره|تقرير|بروفايل|كتالوج|اكسل|وورد|بوربوينت|سكرين|سكرينات|رابط|لينك)$/;
// يعطيه كلام مو ملف: «بعطيك مثال»، «بأرسل لك الفكرة»
const TALK = /^(?:و|ب|هال|ال)*(?:فكره|افكار|مثال|امثله|معلومه|معلومات|رقم|ارقام|رساله|كلام|نص|سؤال|اسئله|عنوان|ميزانيه|وصف|تفاصيل|اسم|اسماء|خبر|وقت|فرصه|صلاحيه|مهله|اجازه|راي|رايي|جواب|رد|موعد|قائمه|سعر|اسعار|شرح|عميل|زبون|واحد|شخص|طلب|طلبات|ملاحظه|ملاحظات|موقع|لوكيشن|كود|رمز|فلوس|مبلغ|شي|شيء)$/;
const ASK = /(?:^| )(?:و)?(?:سو|صمم|طلع|جهز|عدل|لخص|راجع|شوف|حلل|حول|قص|ترجم|رتب|نظم|اختار|منتج|ركب|اكتب|افحص|ادمج|اختصر|تصرف|احسب|قارن|حط)(?:ي|وا|و)?(?:ها|هم|ه|لي|لنا)?(?: |$)|(?:^| )(?:ابيك|ابيكم|ابيها|ابغاها|ابغيك)(?: |$)|(?:ابي|ابغي|نبي) (?:منها|منه|فيها|عليها)/;
/** المالك يقول إن ملفات جاية ومعها طلب واضح؟ */
function announces(text) {
  const t = N(text), m = WILL.exec(t), w = m && t.slice(m.index + m[0].length).trim().split(' ').filter(Boolean); if (!m || t.split(' ').length > 90) { return /(?:المقاطع|الصور|الملفات|الفيديوهات) (?:جايه|جايتك|جايتكم|بتوصل\S*|بتجيك\S*)(?: |$)/.test(t) && ASK.test(t); }
  const to = m[1] || /^(?:لك|لكم|لكي)$/.test(w[0] || ''), next = w.slice(0, 4), prev = t.slice(0, m.index + 1).trim().split(' ').slice(-3), noun = next.some(x => NOUN.test(x)) || prev.some(x => NOUN.test(x)), other = next.slice(0, 3).some(x => /^(?:لل\S{2,}|الي|على|علي)$/.test(x)); if (other || !noun && (!to || /عطي/.test(m[0]) || next.some(x => TALK.test(x)))) return false;
  return ASK.test(' ' + t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length) + ' ');
}
/** إضافة على الطلب اللي ينتظر: «وخله 15 ثانية»، «وبدون موسيقى» */
const adds = t => { const n = N(t), k = n.split(' ').length; return k <= 25 && !/[؟?]\s*$/.test(String(t).trim()) && /^(?:و\S|خل|غير|بس |بدون |لا تنس|زيد|ضيف|واهم|المده|المقاس|نسخه |ما ابي |ما ابغي )/.test(n); };
/** تراجع عن الطلب نفسه: «خلاص ما أبي»، «الغه». «ما أبي موسيقى» إضافة مو تراجع */
const off = t => /^(?:لا )?(?:خلاص )?(?:ما (?:عاد )?(?:ابي|ابغي|ابيه|ابيها|ابغاه|ابغاها)|الغه|الغيه|الغوه|الغ|الغي|الغوا|كنسل|كنسله|كنسلي|بطلت|هونت|انسي|انساه|انسوا|انسوه|اتركه|اتركيه|اتركوه)(?: (?:الطلب|الموضوع|الاعلان|التصميم|المونتاج|الفيديو|شي|خلاص|هذا|السالفه))?(?: خلاص| لو سمحت| شكرا)?$/.test(N(t));
const until = t => new Date(Date.now() + (/بكره|الليله|المغرب|العشا|العصر|الصبح|بعد الدوام/.test(N(t)) ? 30 : 3) * 36e5).toISOString();
const hold = (id, text) => db.q("UPDATE owner_chat SET meta = coalesce(meta,'{}') || $2::jsonb WHERE id=$1", [id, JSON.stringify({ hold: until(text) })]);
/** الطلب اللي ينتظر ملفات: نفس المحادثة، أو أي محادثة لو الملفات جت من تيليجرام أو واتساب */
const pending = (conv, { any } = {}) => db.one("SELECT * FROM owner_chat WHERE role='owner' AND meta->>'hold' > $2 AND (coalesce(conv,'main')=$1 OR $3 AND at > now() - interval '90 minutes') ORDER BY (coalesce(conv,'main')=$1) DESC, id DESC LIMIT 1", [conv, new Date().toISOString(), !!any]);
// اللي وصل هو اللي وعد فيه؟ وعد بمقاطع وأرسل ملف PDF ومعه كلام ثاني: هذا طلب ثاني والأول ينتظر
const KIND = [[/مقاطع|مقطع|فيديو|لقطات|تصوير/, ['video', 'image']], [/صور|صوره|شعار|لوقو/, ['image', 'video']], [/مستند|جدول|كشف|فاتوره|فواتير|عقد|منيو|سيره/, ['doc', 'image', 'link']], [/تسجيل|فويس/, ['audio', 'video']], [/تقرير|بروفايل|كتالوج|اكسل|وورد|بوربوينت/, ['doc', 'image', 'link']], [/رابط|لينك/, ['link']], [/سكرين/, ['image']]];
const fits = (h, list, text) => { const t = N(h.text), k = KIND.filter(([r]) => r.test(t)).flatMap(x => x[1]); return !k.length || list.some(m => k.includes(m.kind)) || !String(text || '').trim(); };
/** «ما فيه ملفات، ابدأ»: ينفذ الطلب باللي موجود بدل ما ينتظر */
const go = t => /^(?:طيب |يلا |خلاص |لا )*(?:(?:ابدا|ابدي|ابداي|ابداوا|ابدوا)(?= (?:فيه|فيها|الحين|باللي|من|بدون|علي طول|شغل|الشغل|خلاص)|$)|ما فيه ملفات|ما عندي ملفات|بدون ملفات|من الموجود|باللي عندك|باللي عندكم|باللي موجود|باللي ارسلته|من اللي عندك|من المكتبه|استخدم اللي عندك|استخدمي اللي عندك|استخدموا اللي عندكم)(?: |$)/.test(N(t)) && N(t).split(' ').length <= 12;
/** «خلاص وقف» وهو ينتظر ملفات */
const drop = async conv => { const h = await pending(conv); if (h) await db.q("UPDATE owner_chat SET meta = meta - 'hold' WHERE id=$1", [h.id]); return h; };
/** انتهى الوقت وما وصلت: ما تبقى معلقة قدامه */
const stale = () => db.many("SELECT id, text FROM owner_chat WHERE role='owner' AND status='waiting' AND meta ? 'hold' AND meta->>'hold' <= $1 LIMIT 20", [new Date().toISOString()]);
const more = (h, text) => db.q("UPDATE owner_chat SET meta = meta || jsonb_build_object('more', coalesce(meta->'more','[]') || to_jsonb($2::text)) WHERE id=$1", [h.id, text]);
const full = (h, text) => [h.text, ...((h.meta || {}).more || []), text].filter(Boolean).join('\n');
const use = (h, by) => db.q("UPDATE owner_chat SET meta = (meta - 'hold') || jsonb_build_object('held_by', $2::int) WHERE id=$1", [h.id, by || null]);
/** اجتماع مفتوح ينتظر ملفات وعد فيها المالك */
const room = () => [...require('./board/engine').rooms.values()].find(r => r.status === 'live' && r.st.hold && Date.now() - r.st.hold.at < 90 * 6e4) || null;
const OK = 'أبشر، أرسلها وأبدأ على طول أول ما توصل.';
module.exports = { announces, adds, off, go, hold, pending, fits, drop, stale, more, full, use, room, OK };
