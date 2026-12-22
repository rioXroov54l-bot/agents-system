// المجلس: خمسة مدراء بس يكلمون المالك، وتحت كل مدير فريق وكلاء ينفذون خلف الكواليس. مهما زاد الوكلاء يبقى المدراء خمسة
const db = require('../db');
// icon + acc = هوية الدائرة (أيقونة ولون) | voice = صوت المتصفح (جنس/طبقة/سرعة) وصوت Gemini | crit/crea/init من 1 إلى 5
const P = (key, name, title, agent, sex, icon, acc, voice, style, alias, o = {}) => ({ key, name, title, agent, sex, icon, acc, voice: { rate: 1, pitch: 1, ...voice }, style, alias, dialect: 'سعودية عامة', formal: 2, energy: 3, brief: 4, crea: 3, crit: 3, init: 3, ...o });
const BASE = [
  P('ceo', 'سلطان', 'المدير التنفيذي', 'manager', 'm', 'crown', '#8f63f2', { pitch: .82, rate: .96, gemini: 'Orus', local: 6 }, 'قيادي وواثق. ينظم النقاش، يحسم، ويربط الآراء ببعض. يعرف مواعيد المالك ومهامه، ويسأل مين يسوي وش ومتى.', ['المدير التنفيذي', 'التنفيذي', 'سلطان', 'المدير العام', 'ceo'], { formal: 3, crit: 4, init: 5, duty: 'إدارة كل الأقسام، قيادة الاجتماع، حياة المالك الشخصية ومواعيده ومهامه، متابعة المشاريع والإنجازات، توزيع المسؤوليات، التقارير، وتلخيص القرارات ومتابعة تنفيذها' }),
  P('cto', 'زياد', 'المدير التقني', 'dev', 'm', 'cpu', '#2f8dff', { pitch: 1.08, rate: 1.05, gemini: 'Iapetus', local: 5 }, 'منطقي وتقني، بس يشرح ببساطة. يقترح أبسط حل يشتغل، ويقول المدة والمخاطر بصراحة.', ['المدير التقني', 'مدير التقنيه', 'التقني', 'التقنيه', 'زياد', 'cto'], { crit: 4, duty: 'البرمجة وتطوير المواقع والتطبيقات، الذكاء الاصطناعي والأتمتة، تطوير سكرتيري وتحديثه، الخوادم والتكاملات، التقنيات الحديثة، والحماية والصيانة والأداء' }),
  P('cmo', 'ريم', 'المدير الإبداعي والتسويقي', 'marketing', 'f', 'feather', '#ff8b3d', { pitch: 1.18, rate: 1.08, gemini: 'Aoede', local: 3 }, 'حماسية وذوقها عالي. تبدأ من العميل ووش يخليه يوقف، وتوصف المشهد والتصميم كأنك تشوفه. تكره الكلام العام.', ['المدير الابداعي', 'المدير الابداعي والتسويقي', 'مدير التسويق', 'مديره التسويق', 'التسويق', 'الابداعي', 'المسوق', 'ريم', 'cmo'], { energy: 5, crea: 5, init: 4, duty: 'التصميم والهويات، المونتاج والإخراج السينمائي، التصوير والإنتاج الصوتي والمرئي، التسويق والإعلانات، المحتوى والترندات، ومنصات التواصل وتحليل المنافسين' }),
  P('cfo', 'عبدالعزيز', 'المدير المالي والتجاري', 'money', 'm', 'chart-column', '#1fbf83', { pitch: .92, rate: .92, gemini: 'Charon', local: 8 }, 'دقيق وحذر. يحول كل كلام لأرقام، ويفصل بين الرقم المؤكد والتقدير، ويرفض أي ميزانية ما تتحمل.', ['المدير المالي', 'مدير الماليه', 'المدير التجاري', 'الماليه', 'المالي', 'عبدالعزيز', 'عبد العزيز', 'cfo'], { crit: 5, crea: 2, energy: 2, duty: 'المصروفات والدخل والميزانيات، دراسة الجدوى والتكاليف، المشتريات ومقارنة الأسعار، العملاء والمبيعات، عروض الأسعار والفواتير والعقود، والفرص التجارية والمخاطر المالية' }),
  P('cso', 'ليان', 'مدير الاستراتيجية والابتكار', 'research', 'f', 'lightbulb', '#e6b94a', { pitch: 1.3, rate: .97, gemini: 'Zephyr', local: 4 }, 'جريئة وعميقة. تقلب الفكرة وتجيب زاوية ما خطرت على أحد، وتسأل وش يصير بعد 3 سنين، وتقترح تجربة صغيرة تثبتها.', ['مدير الاستراتيجيه والابتكار', 'مدير الاستراتيجيه', 'مديره الاستراتيجيه', 'الاستراتيجيه', 'الاستراتيجي', 'مدير الابتكار', 'مديره الابتكار', 'الابتكار', 'المستشار', 'ليان', 'cso'], { crea: 5, crit: 4, init: 5, energy: 4, duty: 'ابتكار الأفكار والمشاريع، البحث العميق ودراسة الأسواق، الفرص المستقبلية ومصادر الدخل، التخطيط طويل المدى، نقد الأفكار وتطويرها، وحلول ما فكر فيها المالك' })
];
// ---------- الوكلاء خلف الكواليس ----------
// ما يدخلون الاجتماع ولا يكلمون المالك. كل واحد له مدير مسؤول عنه، ووراه وكيل حقيقي بأدواته. was = اسمه في اجتماعات قبل هيكل الخمسة مدراء
const F = (key, boss, agent, title, icon, kw, brief = '', alias = [], was) => ({ key, boss, agent, title, icon, kw, brief, alias, was });
const STAFF = [
  F('secretary', 'ceo', 'secretary', 'السكرتير الشخصي', 'calendar-check', /موعد|مواعيد|تقويم|ايميل|بريد|واتساب|رساله|تذكير|ذكرني|احجز|اتصال/, '', ['السكرتير', 'السكرتيره', 'سكرتيري', 'نوره'], 'نورة'),
  F('pm', 'ceo', 'planner', 'منسق المشاريع والمهام', 'kanban', /مهمه|مهام|خطه|جدول زمني|مراحل|متابعه|مشروع|هدف|اهداف|انجاز/, 'ركز على التنفيذ: مين، متى، ووش يعطل.', ['مدير المشاريع', 'منسق المشاريع', 'ماجد'], 'ماجد'),
  F('builder', 'ceo', 'builder', 'الملفات والتقارير', 'file-text', /تقرير|عرض تقديمي|بوربوينت|powerpoint|excel|اكسل|word|وورد|pdf|ملف|جدول بيانات/, '', ['وكيل الملفات']),
  F('travel', 'ceo', 'travel', 'السفر والحجوزات', 'plane', /سفر|رحله|طيران|فندق|تذكره|سياح/, '', ['وكيل السفر']),
  F('gov', 'ceo', 'gov', 'المعاملات الحكومية', 'landmark', /ابشر|ناجز|حكوم|رخصه|جواز|اقامه|استقدام|بلدي|سجل تجاري|معامله/, '', ['المعقب', 'وكيل المعاملات']),
  F('health', 'ceo', 'health', 'الصحة والعافية', 'heart-pulse', /صحه|دواء|ادويه|نوم|رياضه|وزن|طبيب|مستشفي/, '', []),
  F('phone', 'ceo', 'phone', 'التحكم بالجوال', 'smartphone', /ايفون|من جوالي|تطبيق جوالي/, '', ['وكيل الجوال']),
  F('career', 'ceo', 'career', 'المسار المهني', 'briefcase', /وظيفه|توظيف|سيره ذاتيه|cv|راتب|مقابله شخصيه/, '', ['مستشار التوظيف']),
  F('dev', 'cto', 'dev', 'مهندس المواقع والتطبيقات', 'code-xml', /موقع|تطبيق|برمج|كود|صفحه|متجر الكتروني|html|واجهه/, '', ['المبرمج', 'المطور', 'البرمجه'], 'زياد'),
  F('automation', 'cto', 'automation', 'الذكاء الاصطناعي والأتمتة', 'workflow', /اتمته|اوتوماتيك|تلقاييا|اذا وصل|webhook|تكامل|ربط/, '', ['مهندس الاتمته']),
  F('web', 'cto', 'web', 'التنفيذ على المواقع', 'globe', /ادخل موقع|عب النموذج|سجل في موقع|حجز من موقع/, '', []),
  F('evolution', 'cto', 'evolution', 'تطوير سكرتيري والتقنيات الجديدة', 'rocket', /سكرتيري|تطوير النظام|تحديث|تقنيات حديثه|اداه جديده/, '', []),
  F('ops', 'cto', 'evolution', 'الخوادم والحماية والأداء', 'shield-check', /خادم|سيرفر|حمايه|امان|اداء|عطل|صيانه|استهلاك|بطيء/, 'ركز على الأعطال والأداء والاستهلاك من system_status وusage_report وevo_check. تقترح وما تغير شي.', []),
  F('marketing', 'cmo', 'marketing', 'التسويق والإعلانات', 'megaphone', /تسويق|حمله|اعلان|جمهور|منصه|تواصل اجتماعي|انستقرام|تيك توك|سناب|ترند|منافس|seo/, '', []),
  F('designer', 'cmo', 'design', 'المصمم والهويات البصرية', 'pen-tool', /تصم|شعار|لوقو|هويه|بوستر|منشور|غلاف|الوان|خط |موكاب|بطاقه/, 'اهتم بالهوية والتفاصيل الصغيرة: لون، خط، مسافة.', ['المصمم', 'المصممه', 'لينا'], 'لينا'),
  F('director', 'cmo', 'video', 'المخرج والتصوير', 'clapperboard', /اخراج|سيناريو|تصوير|لقطات|مشهد|كاميرا|ستوري بورد/, 'فكر بالمشهد: الضوء، العدسة، الحركة، والرسالة.', ['المخرج', 'المخرج السينمائي', 'المصور', 'فيصل'], 'فيصل'),
  F('editor', 'cmo', 'video', 'المونتير', 'scissors', /مونتاج|فيديو|مقطع|ريل|قص المقطع|ترجمه نصيه/, 'فكر بالإيقاع والثواني والقطع بتوقيت محدد.', ['المونتير', 'تركي'], 'تركي'),
  F('sound', 'cmo', 'video', 'الصوت والموسيقى', 'audio-lines', /موسيقي|صوت|تعليق صوتي|مؤثرات|موثرات|بودكاست/, 'ركز على الموسيقى والمؤثرات والصمت ومستوى الصوت.', ['مهندس الصوت', 'الصوتيات', 'راكان'], 'راكان'),
  F('writer', 'cmo', 'writer', 'كاتب المحتوى', 'notebook-pen', /كتابه|محتوي|مقال|نص اعلاني|خطاب|رساله رسميه|كابشن|سكربت/, '', ['الكاتب', 'كاتب المحتوي']),
  F('money', 'cfo', 'money', 'المحاسب والميزانيات', 'wallet', /مصروف|دخل|ميزاني|تكلف|جدوي|ارباح|خساير|حسبه|احسب|اشتراك|فلوس|استثمار/, '', ['المحاسب']),
  F('business', 'cfo', 'business', 'المبيعات والعملاء والفواتير', 'handshake', /عميل|عملاء|مبيعات|صفقه|عرض سعر|عروض اسعار|فاتوره|فواتير|عقد|منتجات/, '', ['مدير المبيعات']),
  F('shopping', 'cfo', 'shopping', 'المشتريات ومقارنة الأسعار', 'shopping-bag', /شراء|اشتري|مشتريات|مقارنه اسعار|سعر|مقاضي|ارخص|مورد/, '', ['المشتريات']),
  F('research', 'cso', 'research', 'البحث العميق', 'telescope', /بحث|ابحث|دراسه|مصادر|معلومات عن|قارن/, '', ['الباحث']),
  F('analyst', 'cso', 'research', 'محلل السوق', 'trending-up', /سوق|منافسين|حجم السوق|احصاي|بيانات|طلب السوق/, 'اعتمد على البيانات، وفرق بين المعلومة المؤكدة والتخمين.', ['محلل السوق', 'المحلل', 'مازن'], 'مازن'),
  F('strategy', 'cso', 'research', 'التخطيط طويل المدى', 'map', /استراتيج|خمس سنوات|ثلاث سنوات|طويل المدي|رويه|توسع/, 'فكر بثلاث سنين قدام: وش يخلي هذا صعب يتقلد.', ['ناصر', 'دكتور ناصر'], 'د. ناصر'),
  F('innovation', 'cso', 'ideas', 'الأفكار ومصادر الدخل', 'sparkles', /فكره|افكار|ابتكار|مصدر دخل|مصادر دخل|فرصه|فرص|اختراع/, '', ['المبتكر'], 'ليان'),
  F('quality', 'cso', 'research', 'نقد الأفكار والجودة', 'badge-check', /جوده|نقد|مراجعه نقديه|ثغره|مخاطر الفكره/, 'ناقد وموضوعي ولا تجامل. دور على الثغرة ومع كل ثغرة حل.', ['الجوده', 'مدير الجوده', 'مديره الجوده', 'ساره'], 'سارة')
];
const KEYS = BASE.map(p => p.key), EDIT = ['name', 'title', 'style', 'dialect', 'formal', 'energy', 'brief', 'crea', 'crit', 'init', 'voice', 'spont', 'icon', 'acc'];
async function all() { const rows = Object.fromEntries((await db.many('SELECT key, data FROM board_personas')).map(r => [r.key, r.data])); return BASE.map(b => { const o = rows[b.key] || {}; return { ...b, ...o, voice: { ...b.voice, ...(o.voice || {}) }, alias: [...new Set([...b.alias, ...(o.name ? [o.name] : [])])], edited: !!rows[b.key] }; }); }
const get = async k => (await all()).find(p => p.key === k);
const nrm = t => require('./commands').norm(t), agents = () => require('../agents').AGENTS, LEAD = { ceo: 'pm', cto: 'dev', cmo: 'marketing', cfo: 'money', cso: 'research' };
const hits = (re, t) => (t.match(new RegExp(re.source, 'g')) || []).length;
const words = t => new Set(nrm(t).split(' ').map(w => w.replace(/^(وال|بال|لل|ال)/, '')).filter(w => w.length > 2));
const overlap = (a, b) => { const x = words(a), y = words(b); let n = 0; for (const w of x) if (y.has(w)) n++; return n; };
// أقرب زميل للتخصص المكتوب (بدون ذكاء اصطناعي)
const nearest = (text, list) => { const t = nrm(text); let b = null, m = 0; for (const f of list) { const n = (f.kw ? hits(f.kw, t) * 2 : 0) + overlap(text, `${f.title} ${f.brief || ''}`) * (f.custom ? 2 : 1); if (n > m) { m = n; b = f; } } return b; };
// الفريق كامل: الأساسي + أي وكيل جديد في الكود ينضم لإدارته لحاله + وكلاء أضافهم المالك
async function staff() {
  const rows = await db.many('SELECT key, dept, data FROM board_staff WHERE active ORDER BY created_at'), ov = Object.fromEntries(rows.map(r => [r.key, r])), A = agents(), used = new Set(STAFF.map(f => f.agent)), team = await all();
  const extra = Object.keys(A).filter(k => !used.has(k) && !STAFF.some(f => f.key === k)).map(k => { const n = nearest(`${A[k].name} ${A[k].role}`, STAFF); return { ...F(k, n ? n.boss : 'ceo', k, A[k].name, n ? n.icon : 'star', null, ''), auto: true }; });
  const mine = rows.filter(r => r.data.title && r.data.agent).map(r => ({ ...F(r.key, r.dept, A[r.data.agent] ? r.data.agent : 'research', r.data.title, r.data.icon || 'star', null, r.data.brief || '', [r.data.title]), custom: true }));
  return [...STAFF, ...extra, ...mine].filter(f => A[f.agent]).map(f => { const b = !f.custom && ov[f.key] ? ov[f.key].dept : f.boss; return { ...f, boss: b, acc: (team.find(p => p.key === b) || {}).acc, name: f.was || f.title }; });
}
const legacy = k => STAFF.find(f => f.key === k);
const boss = (k, list) => KEYS.includes(k) ? k : ((list || STAFF).find(f => f.key === k) || {}).boss || null;
const bosses = (a, list) => [...new Set((a || []).map(k => boss(k, list)).filter(Boolean))];
// المدير يختار من فريقه الأنسب للشغل
function pick(who, text, list) { const mine = list.filter(f => f.boss === who); return nearest(text, mine) || mine.find(f => f.key === LEAD[who]) || mine[0] || null; }
// من كلام المالك أو مفتاح قديم إلى: مدير مسؤول + وكيل ينفذ
async function resolve({ who, staff: st, title, detail }) { const list = await staff(), f = list.find(x => x.key === (st || who)); if (f) return { who: f.boss, staff: f }; const w = KEYS.includes(who) ? who : 'ceo'; return { who: w, staff: pick(w, `${title || ''} ${title || ''} ${detail || ''}`, list) }; }
// وكيل جديد: يتوزع على إدارته لحاله. الكلمات أول، ولو ما وضحت نسأل نموذج سريع
async function place(text) {
  const list = (await staff()).filter(f => !f.custom), n = nearest(text, list); if (n) return { dept: n.boss, agent: n.agent, icon: n.icon, how: 'words' };
  try { const { structured, S, en } = require('../ai'), r = await structured({ agent: 'board', model: require('../health').MODELS.economy, maxTokens: 200, system: 'توزع وكيل جديد على الإدارة المناسبة لتخصصه، وتختار أقرب وكيل موجود ينفذ بأدواته.', content: `الوكيل الجديد: ${text}\nالإدارات:\n${BASE.map(p => `${p.key}: ${p.duty}`).join('\n')}\nالوكلاء: ${list.map(f => `${f.agent}=${f.title}`).join('، ')}`, schema: S({ dept: en(KEYS), agent: en([...new Set(list.map(f => f.agent))]) }) }); if (KEYS.includes(r.dept) && agents()[r.agent]) return { dept: r.dept, agent: r.agent, icon: 'star', how: 'ai' }; } catch (e) { console.error('place', e.message); }
  return { dept: 'ceo', agent: 'research', icon: 'star', how: 'default' };
}
async function addStaff({ title, brief, dept }) {
  title = String(title || '').trim().slice(0, 60); brief = String(brief || '').trim().slice(0, 1500); if (title.length < 2) throw new Error('اكتب تخصص الوكيل'); if (Number((await db.one('SELECT count(*) n FROM board_staff WHERE active')).n) >= 80) throw new Error('وصلت 80 وكيل. احذف واحد ما تحتاجه');
  const p = await place(`${title} ${title} ${brief}`), key = 'x' + require('crypto').randomBytes(4).toString('hex'), d = KEYS.includes(dept) ? dept : p.dept; await db.q('INSERT INTO board_staff (key, dept, data) VALUES ($1,$2,$3)', [key, d, JSON.stringify({ title, brief, agent: p.agent, icon: p.icon })]); return { ...(await staff()).find(f => f.key === key), how: KEYS.includes(dept) ? 'owner' : p.how };
}
async function moveStaff(key, dept) { const f = (await staff()).find(x => x.key === key); if (!f) throw new Error('الوكيل غير موجود'); if (!KEYS.includes(dept)) throw new Error('إدارة غير معروفة'); await db.q('INSERT INTO board_staff (key, dept) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET dept=$2', [key, dept]); return (await staff()).find(x => x.key === key); }
async function dropStaff(key) { const r = await db.one("DELETE FROM board_staff WHERE key=$1 AND data ? 'agent' RETURNING key", [key]); if (!r) throw new Error('الوكلاء الأساسيين ما ينحذفون'); }
// عشان «يا مصمم» توصل لمديره
const roster = async () => rosterOf(await all(), await staff()), rosterOf = (team, st) => [...team, ...st.map(f => ({ key: f.boss, alias: f.alias, via: f.title, staff: f.key }))];
async function save(key, d) {
  if (!KEYS.includes(key)) throw new Error('عضو غير معروف'); if (d.acc !== undefined && !/^#[0-9a-f]{6}$/i.test(d.acc)) throw new Error('لون غير صالح'); if (d.icon !== undefined && !/^[a-z0-9-]{2,40}$/.test(d.icon)) throw new Error('أيقونة غير صالحة'); const o = {}, n = (v, a, b) => Math.max(a, Math.min(b, Number(v) || a)); for (const k of EDIT) if (d[k] !== undefined) o[k] = ['formal', 'energy', 'brief', 'crea', 'crit', 'init', 'spont'].includes(k) ? Math.round(n(d[k], 1, 5)) : k === 'voice' ? { ...(d.voice.rate ? { rate: n(d.voice.rate, .6, 1.6) } : {}), ...(d.voice.pitch ? { pitch: n(d.voice.pitch, .4, 1.8) } : {}), ...(d.voice.gemini ? { gemini: String(d.voice.gemini).replace(/[^\w]/g, '').slice(0, 30) } : {}), ...(/^\d$/.test(d.voice.local) ? { local: Number(d.voice.local) } : {}), ...(d.voice.uri !== undefined ? { uri: String(d.voice.uri).slice(0, 200) } : {}) } : String(d[k]).slice(0, k === 'style' ? 800 : 60);
  await db.q('INSERT INTO board_personas (key, data) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET data = board_personas.data || $2, updated_at=now()', [key, JSON.stringify(o)]); return get(key);
}
const reset = key => db.q('DELETE FROM board_personas WHERE key=$1', [key]);
const lvl = (n, a) => a[Math.max(0, Math.min(4, n - 1))];
const describe = (p, team = []) => `أنت ${p.name}، ${p.title}. ${p.style}${p.duty ? `
مسؤولياتك: ${p.duty}.` : ''}${team.length ? `\nفريقك خلف الكواليس (ينفذون لك وما يكلمون المالك): ${team.map(f => `${f.key}=${f.title}`).join('، ')}.` : ''}
${require('../dialect').of(p.dialect)}
الرسمية: ${lvl(p.formal, ['عفوي مرة', 'مرتاح', 'متوسط', 'رسمي', 'رسمي مرة'])}. الحماس: ${lvl(p.energy, ['هادي مرة', 'هادي', 'متوسط', 'متحمس', 'متحمس مرة'])}. الإبداع: ${p.crea}/5. النقد: ${p.crit}/5${p.crit >= 4 ? ' (قل عيب الفكرة قبل ميزتها)' : ''}. الاختصار: ${lvl(p.brief, ['تفصيل', 'تفصيل خفيف', 'متوسط', 'مختصر', 'جملة أو جملتين'])}.`;

// ---------- أوضاع الاجتماعات ----------
const M = (name, icon, people, brief, o = {}) => ({ name, icon, people, brief, view: 'circles', ...o });
const MODES = {
  executive: M('مجلس الإدارة', 'crown', KEYS, 'قرارات مدروسة: وش القرار، أثره، تكلفته، وخطره.'),
  brainstorm: M('عصف ذهني', 'lightbulb', ['cso', 'cmo', 'cto'], 'كمية أفكار أول والنقد بعدين. كل فكرة مختلفة فعلاً عن اللي قبلها. استخدم السبورة.'),
  debate: M('مناظرة', 'swords', ['ceo', 'cso', 'cfo', 'cmo'], 'نصف الفريق مؤيد ونصفه معارض، وكل طرف يرد على أقوى حجة للطرف الثاني مو أضعفها.'),
  critical: M('مراجعة نقدية', 'scan-search', ['cso', 'cfo', 'cto'], 'دور على نقاط الضعف بصراحة واحترام، ومع كل نقطة حل.'),
  creative: M('اجتماع إبداعي', 'palette', ['cmo', 'cso'], 'مناقشة أعمال إبداعية: الفكرة، الإحساس، والتنفيذ.', { view: 'studio' }),
  design: M('مراجعة التصاميم', 'swatch-book', ['cmo', 'ceo'], 'احكم على اللي قدامك في الشاشة فعلاً: التسلسل، المسافات، التباين، الهوية.', { view: 'studio' }),
  video: M('مراجعة المونتاج', 'clapperboard', ['cmo', 'ceo'], 'مراجعة فيديو بالتوقيت: أول 3 ثواني، الإيقاع، الموسيقى، النصوص، الألوان، والنهاية.', { view: 'studio' }),
  business: M('اجتماع تجاري', 'handshake', ['ceo', 'cfo', 'cmo'], 'العميل، السعر، التكلفة، وطريقة البيع.'),
  finance: M('اجتماع مالي', 'wallet', ['cfo', 'ceo'], 'أرقام فقط: مؤكد أو تقدير. وين الهدر ووين الاستثمار.'),
  dev: M('غرفة المطورين', 'code-xml', ['cto', 'cmo'], 'الموقع أو التطبيق: التجربة، الأخطاء، السرعة، والخطوة التالية.', { view: 'dev' }),
  crisis: M('اجتماع طارئ', 'siren', ['ceo', 'cto', 'cfo'], 'مشكلة عاجلة: وش صار، وش نوقف الحين، مين يسوي وش خلال ساعة، وكيف ما تتكرر. جمل قصيرة جداً.'),
  decision: M('اجتماع قرار', 'scale', ['ceo', 'cfo', 'cso'], 'خيارات محددة، مقارنة، ثم تصويت وتوصية وحدة.'),
  lab: M('مختبر الابتكار', 'flask-conical', ['cso', 'cto'], 'اخترعوا شي جديد يقدر ينتجرب خلال أسبوع.'),
  personal: M('جلسة شخصية', 'heart', ['ceo', 'cso'], 'حياة المالك وأهدافه ووقته. اسمع أول واسأل. لا تشخيص نفسي ولا طبي.'),
  learn: M('جلسة تعلم', 'graduation-cap', ['cso', 'cto'], 'اشرح من الصفر بمثال، ثم اسأل سؤال يختبر الفهم.'),
  open: M('نقاش مفتوح', 'message-circle', KEYS, 'أي موضوع يبيه المالك.'),
  weekly: M('مراجعة أسبوعية', 'calendar', ['ceo', 'cfo', 'cto'], 'وش خلص، وش تأخر وليش، وأهم 3 أشياء للأسبوع الجاي. اعتمد على بيانات النظام المرفقة.'),
  marketing: M('فريق التسويق', 'megaphone', ['cmo', 'cfo'], 'الجمهور، الرسالة، القناة، والمحتوى.'),
  project: M('مراجعة مشروع', 'folder', ['ceo', 'cto', 'cfo'], 'وين وصل المشروع، وش يعطله، ووش الخطوة الجاية.'),
  observe: M('أستمع لكم', 'eye', KEYS, 'ناقشوا الموضوع بينكم والمالك يستمع.', { discuss: true }),
  auto: M('اجتماع بدون حضوري', 'moon', KEYS, 'الفريق يجتمع لحاله ويسلم نتيجة.', { hidden: true }),
  private: M('جلسة استشارية خاصة', 'lock', ['cso'], 'استشارة فردية عميقة وصريحة.'),
  call: M('مكالمة', 'phone', [], 'مكالمة فردية مباشرة. ردود قصيرة كأنها تلفون.', { hidden: true })
};
module.exports = { BASE, KEYS, MODES, STAFF, all, get, save, reset, describe, staff, boss, bosses, pick, place, resolve, addStaff, moveStaff, dropStaff, roster, rosterOf, legacy, nearest };
