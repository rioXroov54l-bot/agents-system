// نظام فريق وكلاء الأعمال — نقطة التشغيل
// لو مزود النت حاجب اسم موقع (مثل api.telegram.org)، نرجع لـ DNS مشفّر — قبل أي اتصال
require('./src/dnsfix').install();
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, async () => { setTimeout(() => process.exit(0), 4000).unref(); await require('./src/jobs').release().catch(() => {}); process.exit(0); });
require('./src/app').start().catch(e => {
  console.error('❌ فشل التشغيل:', e);
  process.exit(1);
});
