// رف الأدوات: السكرتير عنده أكثر من 150 أداة، وبعض المزودين ما يقبلون هالعدد بطلب واحد، والكثرة تلخبط النموذج وتزيد التكلفة.
// نعطيه الأساسية واللي تناسب كلام المالك، والباقي يفتحه باسمه من more_tools وقت ما يحتاجه. ولا أداة تنفقد.
const CORE = new Set(('delegate web_search create_task update_task list_tasks agenda add_appointment cancel_appointment move_appointment set_reminder list_reminders cancel_reminder schedule_message send_whatsapp find_contacts save_contact gmail_search gmail_read gmail_send gmail_reply google_calendar calendar_add calendar_edit calendar_remove calendar_free_time weather prayer_times convert_date currency_convert remember recall search_everything add_expense money_report save_note search_notes add_shopping files_find files_look files_show publish_document handle_contact contact_reply board_start system_status works_now work_change add_routine watch_price prepare_payment people_inbox team_takeover connected_services convert_files images_to_pdf download_video').split(' '));
const norm = s => String(s || '').toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي');
const words = s => [...new Set(norm(s).split(/[^\p{L}\p{N}]+/u).map(w => w.replace(/^(?:وال|بال|فال|كال|لل|ال)/, '').replace(/(?:تها|ها|هم|كم|ات|ين|ون|ي|ه)$/, '')).filter(w => w.length > 2))];
const card = t => { const d = String(t.description || '').replace(/\s+/g, ' ').trim(), m = d.split(/[.:؛(\n]| — /)[0].trim(); return `${t.name}: ${m.length > 70 ? m.slice(0, 70).replace(/\s\S*$/, '') : m}`; };
/** يقسم الأدوات: now اللي تروح مع الطلب، وlater اللي على الرف */
function split(tools, text, max = 72) {
  const fns = tools.filter(t => t.handler); if (fns.length <= max + 16) return { now: tools, later: [] };
  const idx = fns.map(t => [t, words(`${t.name.replace(/_/g, ' ')} ${t.description}`)]), df = new Map(); for (const [, w] of idx) for (const x of w) df.set(x, (df.get(x) || 0) + 1);
  const ask = words(text), hit = w => ask.reduce((n, a) => n + (w.some(x => x === a || a.length > 3 && x.length > 3 && (x.startsWith(a) || a.startsWith(x))) ? Math.log(1 + fns.length / (df.get(a) || 1)) : 0), 0);
  const near = idx.filter(([t]) => !CORE.has(t.name)).map(([t, w]) => [t, hit(w)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).map(x => x[0]), core = fns.filter(t => CORE.has(t.name)), keep = new Set([...core, ...near.slice(0, Math.max(0, max - core.length))].map(t => t.name));
  return { now: tools.filter(t => !t.handler || keep.has(t.name)), later: fns.filter(t => !keep.has(t.name)) };
}
const opener = (later, open) => ({ name: 'more_tools', description: `باقي أدواتك. لا تقل «ما أقدر» قبل ما تشوف هالقائمة: افتح اللي تحتاجه باسمه، وبعدها استدعه مباشرة.\n${later.map(card).join('\n')}`, input_schema: { type: 'object', properties: { names: { type: 'array', items: { type: 'string' }, description: 'أسماء الأدوات اللي تبي تفتحها' } }, required: ['names'] },
  handler: async x => { const got = open([].concat(x.names || [])); return got.length ? `انفتحت، استخدمها الحين مباشرة: ${got.map(t => t.name).join('، ')}` : 'ما فيه أدوات بهالأسماء. راجع القائمة.'; } });
const textIn = (input, history = []) => [...(history || []).slice(-2).map(m => m.content), input].map(c => typeof c === 'string' ? c : (c || []).filter(b => b.type === 'text').map(b => b.text).join(' ')).join(' ').slice(-3000);
module.exports = { split, opener, textIn, CORE, words };
