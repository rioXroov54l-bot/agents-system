// ============ إشعارات الجوال: تفعيل من لمسة، وفتح النتيجة مباشرة من الإشعار ============
const Ntf = {
  can: 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && isSecureContext, info: null,
  get ios() { return /iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1; }, get app() { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; },
  key: s => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); return Uint8Array.from(b, c => c.charCodeAt(0)); },
  // وضع هذا الجهاز: on شغال، off مطفي، blocked مرفوض من الجهاز، install يحتاج التثبيت أول، none ما يدعم
  async state() { if (this.ios && !this.app) return 'install'; if (!this.can) return 'none'; if (Notification.permission === 'denied') return 'blocked'; const r = await navigator.serviceWorker.getRegistration(), s = r && await r.pushManager.getSubscription(); return s && Notification.permission === 'granted' ? 'on' : 'off'; },
  // الإذن لازم ينطلب من داخل اللمسة نفسها (شرط الآيفون)
  async on() {
    if (this.ios && !this.app) return this.how(); if (!this.can) throw new Error(isSecureContext ? 'هذا المتصفح ما يدعم الإشعارات' : 'افتح سكرتيري من الرابط الآمن (https) عشان تشتغل الإشعارات'); const p = await Notification.requestPermission(); if (p !== 'granted') throw new Error('الجهاز ما سمح بالإشعارات. افتح إعدادات الجهاز ← الإشعارات ← سكرتيري، واسمح فيها.');
    const d = await api('/api/push'), r = await navigator.serviceWorker.ready; let s = await r.pushManager.getSubscription(); if (s && s.options.applicationServerKey && btoa(String.fromCharCode(...new Uint8Array(s.options.applicationServerKey))) !== btoa(String.fromCharCode(...this.key(d.key)))) { await s.unsubscribe(); s = null; } if (!s) s = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: this.key(d.key) }); await api('/api/push', { sub: s.toJSON() }); return true;
  },
  async off() { const r = await navigator.serviceWorker.getRegistration(), s = r && await r.pushManager.getSubscription(); if (!s) return; const h = [...new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s.endpoint)))].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 12), d = await api('/api/push'), m = d.devices.find(x => x.key === h); await s.unsubscribe(); if (m) await api('/api/push/' + m.id, undefined, 'DELETE'); },
  how() { sheet('خلّ سكرتيري تطبيق على جوالك', `<ol class="nt-h"><li>اضغط زر المشاركة ${svg('share', 17)} تحت</li><li>اختر «إضافة إلى الشاشة الرئيسية»</li><li>افتح سكرتيري من أيقونته، وفعّل الإشعارات من الإعدادات</li></ol><p class="up-n">الآيفون ما يسمح بالإشعارات إلا للتطبيق المضاف للشاشة الرئيسية.</p>`); return false; },
  async ask(b) { b.disabled = true; try { if (await this.on()) { toast('تفعلت. النتائج توصلك هنا'); document.querySelectorAll('.nt-c').forEach(x => x.remove()); if ($('#ntbox')) this.box(); } } catch (e) { toast('⚠️ ' + e.message); } b.disabled = false; },
  // صندوق الإعدادات
  async box() {
    const e = $('#ntbox'); if (!e) return; const [d, st] = await Promise.all([api('/api/push'), this.state()]); this.info = d; if (!e.isConnected) return; const w = d.results_to && d.results_to.length ? d.results_to : [d.devices.length ? 'push' : d.telegram ? 'telegram' : 'whatsapp'], S = { on: ['circle-check', 'شغالة على هذا الجهاز'], off: ['bell', 'مطفية على هذا الجهاز'], blocked: ['circle-alert', 'الجهاز مانعها. اسمح فيها من إعداداته ← الإشعارات'], install: ['share', 'أضف سكرتيري للشاشة الرئيسية أول'], none: ['circle-alert', isSecureContext ? 'هذا المتصفح ما يدعمها' : 'تحتاج الرابط الآمن (https)'] }[st];
    e.innerHTML = `<div class="nt-s ${st}">${svg(S[0], 20)}<span>${S[1]}</span>${st === 'on' ? `<button class="sm" onclick="Ntf.off().then(()=>Ntf.box())">إطفاء</button>` : st === 'off' ? `<button class="sm primary" onclick="Ntf.ask(this)">فعّلها</button>` : st === 'install' ? `<button class="sm primary" onclick="Ntf.how()">كيف؟</button>` : ''}</div>
    <div class="field"><label>النتائج لما تكون برا التطبيق توصلك على</label><div class="nt-w">${[['push', 'إشعار الجوال', d.devices.length], ['telegram', 'تيليجرام', d.telegram], ['whatsapp', 'واتساب', d.whatsapp]].map(([k, l, ok]) => `<label class="${ok ? '' : 'na'}"><input type="checkbox" value="${k}" ${ok && w.includes(k) ? 'checked' : ''} ${ok ? '' : 'disabled'} onchange="Ntf.to()"><span>${l}${ok ? '' : `<small>${k === 'push' ? 'فعّلها أول' : 'غير مربوط'}</small>`}</span></label>`).join('')}</div></div>
    ${d.devices.length ? `<div class="i-list">${d.devices.map(x => `<div class="i-row"><span class="ri">${svg('smartphone', 19)}</span><span class="rt"><b>${esc(x.name)}</b><small>${x.trouble ? esc(x.trouble) : x.last ? 'آخر إشعار ' + ago(x.last) : 'مضاف ' + ago(x.at)}</small></span><button class="ib" aria-label="إزالة ${esc(x.name)}" onclick="api('/api/push/${x.id}',undefined,'DELETE').then(()=>Ntf.box())">${svg('x', 17)}</button></div>`).join('')}</div><button class="sm" onclick="busyBtn(this,()=>api('/api/push/test',{}).then(()=>toast('انرسل. شوف جوالك')))">${svg('send', 15)}جرّب إشعار</button>` : ''}`;
  },
  async to() { const l = [...document.querySelectorAll('.nt-w input:checked')].map(x => x.value); if (!l.length) { toast('اختر مكان واحد على الأقل'); return this.box(); } await api('/api/push', { results_to: l }); toast('انحفظ'); }
};
// زر صغير مع أول شغل طويل: «بلغوني على الجوال»
const ntCta = () => Ntf.can && Notification.permission === 'default' && !LS.get('ntNo') && (!Ntf.ios || Ntf.app) ? `<div class="nt-c"><button onclick="Ntf.ask(this)">${svg('bell', 16)}بلغوني على الجوال إذا خلص</button><button class="ib" aria-label="لا" onclick="LS.set('ntNo',1);this.parentNode.remove()">${svg('x', 15)}</button></div>` : '';
/** يفتح النتيجة نفسها: المحادثة، وفوقها الفيديو أو التصميم مباشرة */
async function seeMsg(id) {
  try { const r = await api('/api/chat/msg/' + Number(id)); mdKeep(r.msg.cards); if (mdInMeet()) Meet.min && Meet.min(); await go('chat', r.conv === 'main' ? null : r.conv.slice(3)); const v = (r.msg.cards || []).filter(m => ['video', 'image', 'design'].includes(m.kind)); if (v.length) MV.open(v[0], v); else { const e = document.querySelector(`#ctLog [data-u="${CSS.escape(r.msg.uid || 'i' + r.msg.id)}"]`); if (e) e.scrollIntoView({ block: 'center' }); } }
  catch (e) { go('chat'); toast('⚠️ ' + e.message); }
}
const route = h => { const [k, a] = String(h || '').replace(/^#/, '').split('/'); return k === 'see' ? seeMsg(a) : go(k || 'home', a || null); };
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { if (e.data && typeof e.data.open === 'string') { route(e.data.open); if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {}); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {}); });
// العنوان ممكن يتغير عند الجهاز: نثبته مرة كل فتح
if (Ntf.can && Notification.permission === 'granted') setTimeout(() => Ntf.state().then(s => s === 'on' && Ntf.on()).catch(() => {}), 6000);
