// نتيجة منظمة من الذكاء الاصطناعي (JSON مضمون الشكل) + حارس الميزانية للأشياء اللي تشتغل بدون طلب المالك
const llm = require('./llm'), db = require('./db');
async function structured({ system, content, schema, agent = 'other', maxTokens = 6000, search = 0, name = 'submit', model: given }) {
  const H = require('./health'), model = given || await H.modelFor(agent);
  const tool = { name, description: 'سلّم النتيجة النهائية بهذا الشكل', input_schema: schema };
  const messages = [{ role: 'user', content }];
  if (!search) {
    for (let i = 0; i < 2; i++) {
      const d = await llm.callClaude({ system, messages, tools: [tool], toolChoice: { type: 'tool', name }, model, maxTokens: maxTokens * (i + 1), tag: agent });
      const b = (d.content || []).find(x => x.type === 'tool_use'); if (b && d.stop_reason !== 'max_tokens') return b.input;
    }
    throw new Error('النتيجة طلعت أطول من المسموح، جرب طلب أصغر');
  }
  let got = null; // مع بحث: الوكيل يبحث ثم يسلم
  await llm.runAgent({ system: system + `\nبعد البحث لازم تسلّم النتيجة عن طريق أداة ${name} مرة وحدة.`, input: content, model, maxSteps: 14, ctx: { agent },
    tools: [{ ...tool, handler: async x => { got = x; return 'وصلت. اكتب «تم» فقط.'; } }, { spec: { type: 'web_search_20250305', name: 'web_search', max_uses: search, user_location: { type: 'approximate', country: 'SA', city: 'Riyadh', timezone: 'Asia/Riyadh' } } }] });
  if (!got) throw new Error('ما رجعت نتيجة من البحث'); return got;
}
// هل نقدر نصرف على شي ما طلبه المالك بنفسه؟ (نوقف عند 80% من ميزانيته)
async function autoBudgetOk() {
  const C = require('./config'), H = require('./health'); if (!C.ANTHROPIC_API_KEY || H.isCreditOut()) return false;
  const b = Number((await db.getSettings()).monthly_budget || 0); if (!b) return true; return (await H.totals()).month < b * .8;
}
const S = (props, required = Object.keys(props)) => ({ type: 'object', properties: props, required });
const str = d => ({ type: 'string', description: d }), num = d => ({ type: 'number', description: d }), int = d => ({ type: 'integer', description: d }), bool = d => ({ type: 'boolean', description: d }), arr = (items, d) => ({ type: 'array', items, description: d }), en = (l, d) => ({ type: 'string', enum: l, description: d });
module.exports = { structured, autoBudgetOk, S, str, num, int, bool, arr, en };
