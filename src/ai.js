// نتيجة منظمة من الذكاء الاصطناعي (JSON مضمون الشكل) + حارس الميزانية للأشياء اللي تشتغل بدون طلب المالك
const llm = require('./llm'), db = require('./db'), X = require('./compat');
/* النماذج الحديثة ما تقبل إجبارها على أداة، فنمشي على ثلاث درجات:
   1) أداة بمخطط صارم + طلب صريح  2) لو رد بكلام أو نقص حقل: نذكّره وش الناقص  3) رد JSON مضمون الشكل بدون أدوات
   والنتيجة ما ترجع إلا بعد ما نتأكد من شكلها. live = لازم بسرعة (منسق الاجتماع، تصويت) */
async function structured({ system, content, schema, agent = 'other', maxTokens = 6000, search = 0, name = 'submit', model: given, effort, live }) {
  const H = require('./health'), model = given || await H.modelFor(agent), quick = live || maxTokens <= 1500, strict = quick ? null : X.strictify(schema);
  const tool = { name, description: 'سلّم النتيجة النهائية بهذا الشكل', input_schema: schema }, base = typeof content === 'string' ? [{ type: 'text', text: content }] : content;
  if (!search) {
    let why = '', best = null, long = 0;
    for (let i = 0; i < 3; i++) {
      const plain = i === 2 && strict, d = await llm.callClaude({ system: system + (plain ? '\n\nأخرج النتيجة JSON فقط.' : `\n\nالنتيجة تتسلّم عن طريق الأداة «${name}» فقط وبكل حقولها.`), messages: [{ role: 'user', content: why ? [...base, { type: 'text', text: why }] : base }], ...(plain ? { format: strict } : { tools: [strict ? { ...tool, input_schema: strict, strict: true } : tool], toolChoice: { type: 'tool', name } }), model, maxTokens: maxTokens * (1 + long), tag: agent, effort: effort || (quick ? 'low' : 'medium'), live: !!live });
      if (d.stop_reason === 'refusal') throw new Error('اعتذر النموذج عن هذا الطلب. غيّر الصياغة وجرّب مرة ثانية.');
      if (d.stop_reason === 'max_tokens') { long++; why = 'الرد السابق انقطع لأنه طويل. اختصر النصوص وسلّم كل الحقول.'; continue; }
      const b = (d.content || []).find(x => x.type === 'tool_use' && x.name === name), raw = b ? b.input : llm.parseJson(llm.textOf(d.content)); if (!raw) { why = `ما وصلتني النتيجة. لازم تستدعي الأداة «${name}» بالحقول المطلوبة.`; continue; }
      const r = X.shape(raw, schema); if (!r.miss.length) return r.v; if (!best || r.miss.length < best.miss.length) best = r; why = `النتيجة ناقصة: ${r.miss.slice(0, 8).join('؛ ')}. سلّمها كاملة.`;
    }
    if (best && best.v && typeof best.v === 'object' && best.miss.length < 4) return best.v; // نقص بسيط بحقل فرعي: أنفع من ما نرجع شي
    throw new Error(long ? 'النتيجة طلعت أطول من المسموح. جرّب طلب أصغر.' : 'ما اكتملت النتيجة. جرّب مرة ثانية.');
  }
  let got = null; // مع بحث: الوكيل يبحث ثم يسلم
  await llm.runAgent({ system: system + `\nبعد البحث لازم تسلّم النتيجة عن طريق أداة ${name} مرة وحدة.`, input: content, model, maxSteps: 14, ctx: { agent },
    tools: [{ ...tool, handler: async x => { const r = X.shape(x, schema); if (r.miss.length && !got) { got = r.v; return `ناقص: ${r.miss.slice(0, 8).join('؛ ')}. سلّمها مرة ثانية كاملة.`; } got = r.v; return 'وصلت. اكتب «تم» فقط.'; } }, { spec: { type: 'web_search_20250305', name: 'web_search', max_uses: search, user_location: { type: 'approximate', country: 'SA', city: 'Riyadh', timezone: 'Asia/Riyadh' } } }] });
  if (!got) throw new Error('ما رجعت نتيجة من البحث'); return got;
}
// هل نقدر نصرف على شي ما طلبه المالك بنفسه؟ (نوقف عند 80% من ميزانيته)
async function autoBudgetOk() {
  const C = require('./config'), H = require('./health'); if (!C.ANTHROPIC_API_KEY && !require('./providers').covers() || H.isCreditOut()) return false;
  const b = Number((await db.getSettings()).monthly_budget || 0); if (!b) return true; return (await H.totals()).month < b * .8;
}
const S = (props, required = Object.keys(props)) => ({ type: 'object', properties: props, required });
const str = d => ({ type: 'string', description: d }), num = d => ({ type: 'number', description: d }), int = d => ({ type: 'integer', description: d }), bool = d => ({ type: 'boolean', description: d }), arr = (items, d) => ({ type: 'array', items, description: d }), en = (l, d) => ({ type: 'string', enum: l, description: d });
module.exports = { structured, autoBudgetOk, S, str, num, int, bool, arr, en };
