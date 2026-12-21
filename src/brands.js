// هويات العلامات التجارية: ملف مستقل لكل مشروع. أي وكيل يشتغل على علامة يقرأ ملفها هي بس — عشان ما تختلط الشعارات والأسعار.
const db = require('./db');
const { T } = require('./tools');
const { S, str, int, arr } = require('./ai');
const FIELDS = { activity: 'النشاط', audience: 'الجمهور', tone: 'أسلوب الكتابة', dialect: 'اللهجة', colors: 'الألوان', fonts: 'الخطوط', phrases_like: 'عبارات مفضلة', phrases_avoid: 'عبارات ممنوعة', products: 'المنتجات والأسعار', branches: 'الفروع', competitors: 'المنافسون', contact: 'التواصل', guidelines: 'دليل الهوية', campaigns: 'الحملات السابقة ونتائجها', logo_asset: 'الشعار', notes: 'ملاحظات' };
const get = async ref => { if (!ref) return null; if (/^\d+$/.test(String(ref))) return db.one('SELECT * FROM brands WHERE id=$1', [Number(ref)]); const r = await db.many('SELECT * FROM brands WHERE name ILIKE $1 ORDER BY (lower(name)=lower($2)) DESC, id LIMIT 3', ['%' + ref + '%', String(ref)]); if (r.length > 1 && r[0].name.toLowerCase() !== String(ref).toLowerCase()) throw new Error('فيه أكثر من علامة بهذا الاسم: ' + r.map(x => `#${x.id} ${x.name}`).join('، ')); return r[0] || null; };
async function save({ id, name, data = {} }) {
  const clean = {}; for (const k of Object.keys(FIELDS)) if (data[k] !== undefined) clean[k] = data[k];
  if (clean.colors) { clean.colors = (Array.isArray(clean.colors) ? clean.colors : String(clean.colors).split(/[\s,،]+/)).map(c => String(c).trim()).filter(c => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 8); }
  if (id) return db.one('UPDATE brands SET name=coalesce($2,name), data=data||$3::jsonb, updated_at=now() WHERE id=$1 RETURNING *', [Number(id), name || null, JSON.stringify(clean)]);
  if (!String(name || '').trim()) throw new Error('اسم العلامة مطلوب');
  if (await db.one('SELECT id FROM brands WHERE lower(name)=lower($1)', [name.trim()])) throw new Error('العلامة موجودة، حدّثها بدل ما تنشئ وحدة ثانية');
  return db.one('INSERT INTO brands (name, data) VALUES ($1,$2) RETURNING *', [name.trim().slice(0, 100), JSON.stringify(clean)]);
}
const context = b => b ? `<brand id="${b.id}" name="${b.name}">\n${Object.entries(FIELDS).filter(([k]) => k !== 'logo_asset' && b.data[k] && String(b.data[k]).length).map(([k, l]) => `${l}: ${typeof b.data[k] === 'string' ? b.data[k] : JSON.stringify(b.data[k])}`).join('\n')}\n${b.data.logo_asset ? 'الشعار: مرفوع' : 'الشعار: غير مرفوع'}\n</brand>\nاستخدم معلومات هذه العلامة فقط. لا تخترع أسعاراً أو أرقام تواصل أو فروع غير مكتوبة هنا أو في الطلب.` : '';
const def = (name, description, input_schema, handler) => { T[name] = { name, description, input_schema, handler }; };
def('brand_list', 'العلامات التجارية/المشاريع المحفوظة وهوية كل وحدة.', S({}, []), async () => (await db.many('SELECT id, name, data FROM brands ORDER BY name')).map(b => ({ id: b.id, name: b.name, activity: b.data.activity, colors: b.data.colors, logo: !!b.data.logo_asset })));
def('brand_get', 'ملف علامة كامل (الألوان، الأسلوب، المنتجات، التواصل...) بالاسم أو الرقم. استخدمه قبل أي تصميم أو محتوى لها.', S({ brand: str('الاسم أو الرقم') }), async ({ brand }) => await get(brand) || 'ما لقيت علامة بهذا الاسم');
def('brand_save', 'أنشئ أو حدّث ملف علامة تجارية. احفظ فقط اللي قاله المالك فعلاً.', S({ id: int('رقمها للتحديث'), name: str('الاسم'), activity: str('النشاط'), audience: str('الجمهور'), tone: str('أسلوب الكتابة'), dialect: str('اللهجة'), colors: arr(str('#RRGGBB'), 'الألوان الرسمية'), fonts: str('الخطوط'), phrases_like: str('عبارات مفضلة'), phrases_avoid: str('عبارات ممنوعة'), products: str('المنتجات والأسعار'), branches: str('الفروع'), competitors: str('المنافسون'), contact: str('التواصل'), guidelines: str('قواعد الهوية'), campaigns: str('الحملات السابقة ونتائجها'), notes: str('ملاحظات') }, []),
  async ({ id, name, ...data }) => { const b = await save({ id, name, data }); return { ok: true, id: b.id, name: b.name }; });
module.exports = { get, save, context, FIELDS };
