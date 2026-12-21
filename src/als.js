// سياق غير ظاهر يمشي مع الطلب: لأي مشروع تنحسب تكلفة الذكاء الاصطناعي
const { AsyncLocalStorage } = require('async_hooks');
const als = new AsyncLocalStorage();
module.exports = { run: (ctx, fn) => als.run({ ...(als.getStore() || {}), ...ctx }, fn), get: k => (als.getStore() || {})[k] };
