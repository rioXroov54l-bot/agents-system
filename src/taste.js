// تعلم الذوق من اختياراتك الفعلية (مو من التخمين): كل اختيار أو رفض يغير نقاط بسيطة، وتقدر تشوفها وتمسحها من «وش يعرف عني»
const db = require('./db');
const KINDS = { video_style: 'ستايل المونتاج', video_look: 'ألوان الفيديو', aspect: 'المقاس', design_template: 'قالب التصميم', idea_category: 'نوع الأفكار', insight: 'أنواع التنبيهات' };
const note = (kind, value, d = 1) => { if (!KINDS[kind] || !value) return Promise.resolve(); return db.q('INSERT INTO taste (kind, value, score, n) VALUES ($1,$2,$3,1) ON CONFLICT (kind, value) DO UPDATE SET score=greatest(-20, least(40, taste.score*0.97+$3)), n=taste.n+1, updated_at=now()', [kind, String(value).slice(0, 100), d]).catch(() => {}); };
const list = () => db.many('SELECT * FROM taste ORDER BY kind, score DESC');
const forget = (kind, value) => db.q('DELETE FROM taste WHERE kind=$1 AND ($2::text IS NULL OR value=$2)', [kind, value || null]);
async function on() { return (await db.getSettings().catch(() => ({}))).learn_taste !== false; }
// سطر للوكيل: ما نذكر شي إلا إذا تكرر (إشارتين أو أكثر)
async function hint(kinds, names = {}) {
  if (!(await on())) return ''; const rows = (await db.many('SELECT * FROM taste WHERE kind = ANY($1) AND n >= 2 ORDER BY abs(score) DESC LIMIT 12', [kinds]).catch(() => [])), nm = r => names[r.value] || r.value, like = rows.filter(r => r.score >= 2), no = rows.filter(r => r.score <= -2);
  return like.length || no.length ? `\nذوق المالك من اختياراته السابقة (ميل وليس قيد، وطلبه الصريح أولى):${like.length ? ' يميل لـ ' + like.map(r => `${KINDS[r.kind]}: ${nm(r)}`).join('، ') : ''}${no.length ? `. ما يفضل ${no.map(r => `${KINDS[r.kind]}: ${nm(r)}`).join('، ')}` : ''}` : '';
}
module.exports = { KINDS, note, list, forget, hint };
