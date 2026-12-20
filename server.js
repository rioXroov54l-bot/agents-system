// نظام فريق وكلاء الأعمال — نقطة التشغيل
// لو مزود النت حاجب اسم موقع (مثل api.telegram.org)، نرجع لـ DNS مشفّر — قبل أي اتصال
require('./src/dnsfix').install();
require('./src/app').start().catch(e => {
  console.error('❌ فشل التشغيل:', e);
  process.exit(1);
});
