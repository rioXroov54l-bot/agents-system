// واجهات 3.1: مزودو الذكاء، الأتمتة، المهارات، الاكتشافات، الوظائف، الاجتماعات، القرارات، البحث، النسخ، الموارد، 3D والصور
const path = require('path'), fs = require('fs'), fsp = require('fs/promises'), { pipeline } = require('stream/promises');
const db = require('./db'), C = require('./config'), U = require('./util'), P = require('./providers'), Au = require('./automations'), Sk = require('./skills'), In = require('./insights'), Ta = require('./taste'), Ca = require('./career'), Me = require('./meetings'), De = require('./decisions'), Bk = require('./backup'), Sy = require('./system'), M3 = require('./mock3d'), Im = require('./images'), Sp = require('./studio-plus'), St = require('./studio'), H = require('./health');
module.exports = function mount(app, wrap) {
  const bad = (res, m, c = 400) => res.status(c).json({ error: m }), ok = (fn) => wrap(async (q, res) => { const r = await fn(q, res); if (!res.headersSent) res.json(r === undefined ? { ok: true } : r); });
  // أخطاء المستخدم المتوقعة ترجع 400 برسالتها
  const act = fn => async (q, res) => { try { const r = await fn(q, res); if (!res.headersSent) res.json(r === undefined ? { ok: true } : r); } catch (e) { console.error(q.path, e.message); const D = require('./diag'); if (D.TECH.test(e.message)) D.note({ area: 'api', code: 'request', err: e, detail: q.path }); if (!res.headersSent) bad(res, D.nice(e)); } };

  // ---------- سجل التشخيص وتوافق النماذج ----------
  app.get('/api/diag', act(async q => { const D = require('./diag'); return { items: await D.list({ area: q.query.area, status: q.query.status, limit: Number(q.query.limit) || 100 }), check: (await db.getSettings()).model_check || null }; }));
  app.get('/api/models', act(async () => require('./compat').report())); app.post('/api/models/check', act(async () => require('./compat').probe()));

  // ---------- مزودو الذكاء ----------
  app.get('/api/ai', ok(async () => {
    const s = await db.getSettings(), { AGENTS } = require('./agents'), t = await H.totals(), by = (c, w) => db.many(`SELECT ${c} AS k, sum(cost)::float AS cost, count(*)::int AS n FROM ai_usage WHERE at >= now() - interval '30 days' ${w || ''} GROUP BY 1 ORDER BY 2 DESC LIMIT 14`);
    return { mode: s.ai_mode || 'balanced', budget: Number(s.monthly_budget || 0), hard_cap: !!s.hard_cap, totals: t, sar: 3.75, providers: await P.list(), routes: { agents: {}, fallback: '', all: '', ...(s.ai_routes || {}) }, down: P.down(), caps: s.ai_caps || {}, personal: P.PERSONAL, claude_only: P.CLAUDE_ONLY, saver: await H.saverView(), agents: [['manager', 'السكرتير (المدير)'], ['board', 'مجلس الإدارة'], ...Object.entries(AGENTS).map(([k, a]) => [k, a.name, !!a.web])],
      by_agent: await by('agent'), by_provider: await by("coalesce(provider,'claude')||' · '||model"), by_project: await db.many("SELECT p.id, p.title AS k, sum(u.cost)::float AS cost, count(*)::int n FROM ai_usage u JOIN st_projects p ON p.id=u.project_id GROUP BY p.id, p.title ORDER BY 3 DESC LIMIT 10"), days: await db.many("SELECT to_char((at AT TIME ZONE 'Asia/Riyadh')::date,'MM-DD') AS d, sum(cost)::float AS cost FROM ai_usage WHERE at > now() - interval '14 days' GROUP BY 1 ORDER BY 1") };
  }));
  app.post('/api/ai/p/:key/take', act(async q => P.takeAll(q.params.key, { on: q.body.on !== false, secret: q.body.secret, model: q.body.model, consent: q.body.consent === true })));
  app.get('/api/ai/p/:key/balance', act(async q => P.balance(q.params.key)));
  app.post('/api/ai/saver', act(async q => H.saver(!!q.body.on)));
  app.post('/api/ai/routes', act(async q => P.setRoutes(q.body)));
  app.post('/api/ai/p/:key', act(async q => P.save(q.params.key, q.body)));
  app.delete('/api/ai/p/:key', act(async q => { await P.remove(q.params.key); }));
  app.get('/api/ai/p/:key/models', act(async q => P.models(q.params.key)));
  app.post('/api/ai/p/:key/test', act(async q => P.test(q.params.key)));

  // ---------- الأتمتة ----------
  const F = '/api/flows'; const runCols = "id, version, test, status, error, created_at, finished_at";
  app.get(F, ok(async () => ({ templates: Au.TEMPLATES, list: (await db.many("SELECT a.*, (SELECT count(*)::int FROM automation_runs r WHERE r.automation_id=a.id AND NOT r.test) AS runs, (SELECT count(*)::int FROM automation_runs r WHERE r.automation_id=a.id AND r.status='waiting') AS waiting FROM automations a ORDER BY enabled DESC, updated_at DESC")).map(({ hook, ...a }) => a) })));
  app.get(F + '/meta', ok(async () => ({ triggers: Au.TRIGGERS, nodes: Au.NODES, agents: Object.entries(require('./agents').AGENTS).map(([k, a]) => [k, a.name]), skills: await db.many('SELECT key, name FROM skills WHERE enabled ORDER BY name') })));
  app.post(F + '/build', act(async q => { const t = String(q.body.text || '').trim(); if (!t) throw new Error('اكتب وش تبي'); return Au.build(t, { id: q.body.id }); }));
  app.post(F, act(async q => Au.save(q.body)));
  app.get(F + '/:id', act(async q => { const a = await Au.get(q.params.id); return { ...a, hook: `${C.PUBLIC_URL || ''}/hook/a/${a.hook}`, errors: Au.validate(a.graph).errors, externals: Au.externals(a.graph), agent_send: Au.HAS_AGENT_SEND(a.graph), versions: await db.many('SELECT n, note, created_at FROM automation_versions WHERE automation_id=$1 ORDER BY n DESC LIMIT 30', [a.id]), runs: await db.many(`SELECT ${runCols} FROM automation_runs WHERE automation_id=$1 ORDER BY id DESC LIMIT 25`, [a.id]) }; }));
  app.delete(F + '/:id', act(async q => { const a = await Au.get(q.params.id); await db.q('DELETE FROM automations WHERE id=$1', [a.id]); await db.log('automation', `🗑️ حذفت «${a.name}»`); }));
  app.post(F + '/:id/enable', act(async q => Au.enable(q.params.id, !!q.body.on)));
  app.post(F + '/:id/run', act(async q => { const a = await Au.get(q.params.id), { errors } = Au.validate(a.graph); if (errors.length) throw new Error(errors.join('، ')); return Au.enqueue(a, Au.sample(a.graph), { test: !!q.body.test }); }));
  app.post(F + '/:id/restore', act(async q => Au.restore(q.params.id, q.body.n)));
  app.get('/api/flow-runs/:id', act(async q => { const r = await db.one('SELECT * FROM automation_runs WHERE id=$1', [Number(q.params.id)]); if (!r) throw new Error('غير موجود'); return r; }));
  app.post('/api/flow-runs/:id/cancel', act(async q => { await Au.cancel(q.params.id); }));

  // ---------- المهارات ----------
  app.get('/api/skills', ok(async () => Sk.store()));
  app.post('/api/skills/draft', act(async q => Sk.draft(String(q.body.text || ''), q.body.id)));
  app.post('/api/skills/parse', act(async q => Sk.parseImport(q.body.data)));
  app.post('/api/skills/install/:key', act(async q => Sk.install(q.params.key)));
  app.post('/api/skills', act(async q => Sk.save(q.body, { id: q.body.id })));
  app.get('/api/skills/:id', act(async q => { const s = await Sk.get(q.params.id); return { ...s, versions: await db.many('SELECT n, created_at FROM skill_versions WHERE skill_id=$1 ORDER BY n DESC LIMIT 20', [s.id]) }; }));
  app.get('/api/skills/:id/export', act(async (q, res) => { const d = await Sk.exportOne(q.params.id); res.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(d.name)}.skill.json`).json(d); }));
  app.post('/api/skills/:id/run', act(async q => ({ text: await Sk.run(q.params.id, q.body.inputs || {}) })));
  app.post('/api/skills/:id/toggle', act(async q => db.one('UPDATE skills SET enabled=NOT enabled WHERE id=$1 RETURNING id, enabled', [Number(q.params.id)])));
  app.post('/api/skills/:id/restore', act(async q => Sk.restore(q.params.id, q.body.n)));
  app.delete('/api/skills/:id', act(async q => { await db.q('DELETE FROM skills WHERE id=$1', [Number(q.params.id)]); }));

  // ---------- الاكتشافات، وش فاتني، البحث، الذوق ----------
  app.get('/api/insights', ok(async q => ({ kinds: In.KIND, list: await In.list(), missed: await In.missed(q.query.since), notify: (await db.getSettings()).insights_notify !== false })));
  app.post('/api/insights/scan', act(async () => In.scan()));
  app.post('/api/insights/:id/:act', act(async q => In.decide(q.params.id, q.params.act)));
  app.get('/api/search', ok(async q => require('./search').search(q.query.q)));
  app.get('/api/taste', ok(async () => { const s = await db.getSettings(); const V_ = require('./video/plan'), TP = require('./design/templates'); return { names: { video_style: Object.fromEntries(Object.entries(V_.STYLES).map(([k, x]) => [k, x.name])), video_look: Object.fromEntries(Object.entries(V_.LOOKS).map(([k, x]) => [k, x.name])), design_template: TP.TEMPLATES, insight: In.KIND }, on: s.learn_taste !== false, kinds: Ta.KINDS, list: await Ta.list(), memory: s.agent_memory || {}, agents: Object.entries(require('./agents').AGENTS).map(([k, a]) => [k, a.name]) }; }));
  app.post('/api/taste/forget', act(async q => { await Ta.forget(q.body.kind, q.body.value); }));

  // ---------- الوظائف ----------
  app.get('/api/career', ok(async () => ({ st: Ca.ST, profile: await Ca.profile(), list: await db.many('SELECT * FROM career_apps ORDER BY updated_at DESC LIMIT 200') })));
  app.post('/api/career/profile', act(async q => { await Ca.setProfile(q.body); }));
  app.post('/api/career', act(async q => Ca.save(q.body)));
  app.post('/api/career/:id/analyze', act(async q => Ca.analyze(q.params.id)));
  app.post('/api/career/:id/doc', act(async q => Ca.docs(q.params.id, q.body.kind === 'cv' ? 'cv' : 'letter', q.body.lang === 'en' ? 'en' : 'ar')));
  app.delete('/api/career/:id', act(async q => { await db.q('DELETE FROM career_apps WHERE id=$1', [Number(q.params.id)]); }));

  // ---------- الاجتماعات ----------
  app.get('/api/meetings', ok(async () => db.many("SELECT id, title, at, status, error, data->>'summary' AS summary, jsonb_array_length(coalesce(data->'tasks','[]')) AS tasks FROM meetings ORDER BY id DESC LIMIT 100")));
  app.post('/api/meetings/upload', act(async q => Me.add({ title: q.query.title, name: q.query.name, stream: q })));
  app.post('/api/meetings', act(async q => Me.fromText(q.body)));
  app.get('/api/meetings/:id', act(async q => { const { path: _p, ...m } = await Me.get(q.params.id); return { ...m, has_audio: !!_p }; }));
  app.get('/api/meetings/:id/audio', act(async (q, res) => { const m = await Me.get(q.params.id); if (!m.path) return bad(res, 'ما فيه تسجيل', 404); res.set('Cache-Control', 'private').sendFile(path.join(Me.DIR, path.basename(m.path))); await new Promise(r => res.on('close', r)); }));
  app.post('/api/meetings/:id/tasks', act(async q => ({ added: await Me.addTasks(q.params.id, (q.body.idx || []).map(Number)) })));
  app.post('/api/meetings/:id/retry', act(async q => { const m = await Me.get(q.params.id); await db.q("UPDATE meetings SET status='queued', error=NULL WHERE id=$1", [m.id]); await require('./jobs').enqueue('meeting.process', `اجتماع: ${m.title}`, { payload: { id: m.id }, dedupe: 'mt' + m.id }); }));
  app.delete('/api/meetings/:id', act(async q => Me.remove(q.params.id)));

  // ---------- القرارات ----------
  app.get('/api/decisions', ok(async () => (await db.many('SELECT * FROM decisions ORDER BY (status=\'open\') DESC, id DESC LIMIT 100')).map(d => ({ ...d, ...De.rank(d.data) }))));
  app.post('/api/decisions', act(async q => De.create(q.body)));
  app.patch('/api/decisions/:id', act(async q => { const d = await De.update(q.params.id, q.body); return { ...d, ...De.rank(d.data) }; }));
  app.delete('/api/decisions/:id', act(async q => { await db.q('DELETE FROM decisions WHERE id=$1', [Number(q.params.id)]); }));

  // ---------- عرض سعر وفاتورة من اللوحة ----------
  const { T } = require('./tools');
  app.post('/api/biz/:kind', act(async q => { const b = q.body, items = (b.items || []).filter(i => i.name && Number(i.qty) > 0).map(i => ({ name: String(i.name), qty: Number(i.qty), price: Number(i.price) || 0 })); if (!b.customer_id) throw new Error('اختر العميل'); if (!items.length) throw new Error('أضف بند واحد على الأقل'); const r = await T[q.params.kind === 'invoice' ? 'create_invoice' : 'create_quote'].handler({ customer_id: Number(b.customer_id), items, discount: Number(b.discount) || 0, notes: b.notes || undefined }, { byOwner: true }); return { message: typeof r === 'string' ? r : r.message || 'تم', ...(typeof r === 'object' ? r : {}) }; }));

  // ---------- النسخ الاحتياطي ----------
  app.get('/api/backup', ok(async () => { const a = (await db.getSettings()).auto_backup || {}; return { auto: !!a.on, list: await Bk.list(), tables: Bk.tables().length }; }));
  app.post('/api/backup', act(async q => Bk.make(q.body.password, { files: !!q.body.files })));
  app.post('/api/backup/auto', act(async q => { if (!q.body.on) return db.setSetting('auto_backup', { on: false }); if (String(q.body.password || '').length < 10) throw new Error('كلمة السر 10 أحرف أو أكثر'); await db.setSetting('auto_backup', { on: true, secret: require('./vault').enc(q.body.password) }); }));
  app.get('/api/backup/file/:name', act(async (q, res) => { const f = Bk.safeName(q.params.name); await fsp.access(f); res.download(f); await new Promise(r => res.on('close', r)); }));
  app.delete('/api/backup/file/:name', act(async q => { await fsp.unlink(Bk.safeName(q.params.name)); }));
  app.post('/api/backup/upload', act(async q => { await fsp.mkdir(Bk.DIR, { recursive: true }); const n = `upload_${Date.now()}.skb`, f = Bk.safeName(n); try { await pipeline(q, fs.createWriteStream(f)); } catch (e) { await fsp.unlink(f).catch(() => {}); throw e; } return { name: n }; }));
  app.post('/api/backup/inspect', act(async q => Bk.inspect(Bk.safeName(q.body.name), q.body.password)));
  app.post('/api/backup/restore', act(async q => { if (q.body.confirm !== 'استرجاع') throw new Error('اكتب كلمة «استرجاع» للتأكيد'); return Bk.restore(Bk.safeName(q.body.name), q.body.password); }));

  // ---------- موارد الجهاز ----------
  app.get('/api/system', ok(async () => Sy.status()));
  app.post('/api/system/clear-cache', act(async () => ({ freed: await Sy.clearCache() })));

  // ---------- 3D والصور والناقد ----------
  app.post('/api/st/projects/:id/mock3d', act(async q => { const p = await St.project(q.params.id), b = q.body; return M3.queue(p, { opt: M3.clean(b.opt || {}), output: b.output || null, asset: b.asset || null, size: b.size, mode: ['image', 'video', 'glb'].includes(b.mode) ? b.mode : 'image', seconds: b.seconds, swing: b.swing }); }));
  app.post('/api/st/projects/:id/image', act(async q => { const p = await St.project(q.params.id), t = String(q.body.prompt || '').trim(); if (!t) throw new Error('اكتب وصف الصورة'); if (!(await P.imageProvider())) throw new Error('فعّل مزود صور من صفحة «مزودو الذكاء» أول'); return Im.generate(p, { prompt: t.slice(0, 3000), aspect: Im.ASPECTS.includes(q.body.aspect) ? q.body.aspect : '1:1', count: Math.max(1, Math.min(4, Number(q.body.count) || 1)) }); }));
  app.post('/api/st/assets/:id/cutout', act(async q => Im.cutAsset(q.params.id, { tolerance: Math.max(.5, Math.min(2.5, Number(q.body.tolerance) || 1)), shadow: !!q.body.shadow })));
  app.post('/api/video/:id/critique', act(async q => Sp.critique(await St.project(q.params.id), q.body.version)));
  app.post('/api/shotlist', act(async q => { if (!q.body.product) throw new Error('اكتب المنتج'); return Sp.shotlist(q.body); }));
  // تعلم الذوق من الاختيارات (بعد نجاح الطلب)
  app.use(/^\/api\/(video|design)\/(\d+)\/(auto|export|plan)$/, (q, res, next) => { const [, kind, id, a] = q.baseUrl.match(/\/(video|design)\/(\d+)\/(\w+)/) || []; res.on('finish', () => { if (res.statusCode >= 400) return; (async () => { const b = q.body || {}; if (kind === 'video' && a === 'auto') { await Ta.note('video_style', b.style, 1); await Ta.note('aspect', b.aspect, 1); } if (kind === 'video' && a === 'export') { const v = await St.version(await St.project(id), b.version).catch(() => null); if (v) { await Ta.note('video_style', v.plan.style, 2); await Ta.note('video_look', v.plan.look, 2); } } if (kind === 'design' && a === 'export') { const v = await St.version(await St.project(id), b.version).catch(() => null); if (v && v.plan.meta && v.plan.meta.template) await Ta.note('design_template', v.plan.meta.template, 2); } })().catch(() => {}); }); next(); });
};
