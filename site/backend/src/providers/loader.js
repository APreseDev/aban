// بارگذاری «ارائه‌دهنده»ها (درگاه پرداخت، اقساط، پیامک) بر اساس نام در تنظیمات.
//
// اصل طراحی: بقیهٔ سایت فقط با یک رابط ثابت کار می‌کند و نمی‌داند پشت آن نسخهٔ فیک است یا واقعی.
// برای وصل‌کردن سرویس واقعی فقط دو کار لازم است:
//   ۱) ساختن فایل src/providers/<نوع>/<نام>.js (مثلاً payment/zarinpal.js) که export default آن رابط را پیاده کند
//   ۲) تغییر PAYMENT_PROVIDER (یا INSTALLMENT_PROVIDER / SMS_PROVIDER) در .env از fake به همان نام + گذاشتن کلیدها
// هیچ فایل دیگری ویرایش نمی‌شود.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

// رابط لازم برای هر نوع (نام متدهای الزامی)
export const CONTRACTS = {
  payment: ['createPayment', 'verifyPayment'],
  installment: ['getPlans', 'createRequest', 'verifyRequest'],
  sms: ['sendSms'],
  email: ['sendEmail'],
  shipping: ['quote'],
  push: ['sendWebPush'],
  // کارت ۷.۶ — سامانهٔ مؤدیان: ارسال صورتحساب الکترونیکی؛ پیش‌فرض «none» تا دسترسی رسمی نیامده
  tax: ['submitInvoice'],
}
export const ENV_NAMES = { payment: 'PAYMENT_PROVIDER', installment: 'INSTALLMENT_PROVIDER', sms: 'SMS_PROVIDER', email: 'EMAIL_PROVIDER', shipping: 'SHIPPING_PROVIDER', push: 'PUSH_PROVIDER', tax: 'TAX_PROVIDER' }

export async function loadProvider(kind, name) {
  if (!CONTRACTS[kind]) throw new Error(`نوع ارائه‌دهنده نامعتبر است: ${kind}`)
  // نام فقط حروف کوچک/عدد/خط تیره: جلوی خواندن مسیر دلخواه را می‌گیرد
  if (!/^[a-z][a-z0-9-]{0,30}$/.test(String(name)) || name === 'index') throw new Error(`${ENV_NAMES[kind]}=«${name}» نامعتبر است (فقط حروف کوچک انگلیسی، عدد و خط تیره).`)
  const file = path.join(import.meta.dirname, kind, `${name}.js`)
  if (!fs.existsSync(file)) throw new Error(`ارائه‌دهندهٔ «${name}» برای ${kind} پیدا نشد. فایل src/providers/${kind}/${name}.js را بسازید یا ${ENV_NAMES[kind]}=fake بگذارید.`)
  const mod = await import(pathToFileURL(file).href)
  const impl = mod.default
  if (!impl || typeof impl !== 'object') throw new Error(`src/providers/${kind}/${name}.js باید یک شیء را export default کند.`)
  const missing = CONTRACTS[kind].filter((fn) => typeof impl[fn] !== 'function')
  if (missing.length) throw new Error(`ارائه‌دهندهٔ ${kind}/${name} این متدها را ندارد: ${missing.join('، ')}`)
  // test=true یعنی «حالت آزمایشی»؛ در سایت برچسب نمایش داده می‌شود
  return { ...impl, name, test: name === 'fake' || impl.test === true }
}
