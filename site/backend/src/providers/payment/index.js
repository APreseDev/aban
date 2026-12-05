import { loadProvider } from '../loader.js'

/**
 * رابط ارائه‌دهندهٔ «درگاه پرداخت» (فایل <نام>.js با export default یک شیء با این متدها):
 *
 *   createPayment({ payment, order, amount, callbackUrl, description })
 *     → { authority: string, redirectUrl: string, data?: object }
 *     • payment: ردیف جدول payments (id، ...)؛ order: ردیف سفارش؛ amount: مبلغ به «تومان»
 *     • callbackUrl: آدرس صفحهٔ بازگشت سایت (درگاه کاربر را بعد از پرداخت به آنجا برمی‌گرداند)
 *     • redirectUrl: آدرس صفحهٔ پرداخت (https://… یا مسیر داخل سایت مثل /pay/fake/)
 *     • data: هر چیزی که باید برای verify نگه داشته شود (در payments.provider_data ذخیره می‌شود)
 *
 *   verifyPayment({ payment, query })
 *     → { ok: boolean, refId?: string, message?: string, data?: object, amount?: number }
 *     • query: پارامترهایی که درگاه هنگام بازگشت به callbackUrl فرستاده (مثلاً Authority و Status)
 *     • امنیت: پارامترهای query کاربر (مثل Status=OK) هرگز مدرک پرداخت نیستند؛ ارائه‌دهندهٔ واقعی
 *       موفق‌بودن را فقط با «استعلام سرور-به-سرور» از خود درگاه (با Authority/شناسهٔ تراکنش) تعیین می‌کند.
 *     • اگر درگاه بگوید تراکنش «قبلاً تأیید شده» (ایدمپوتنت)، { ok: true, alreadyVerified: true, refId? } برگردانید.
 *     • اگر amount برگردانید (مبلغ به تومان که درگاه اعلام کرده)، با مبلغ رکورد دیتابیس مقایسه می‌شود؛
 *       ناهمخوانی ⇒ پرداخت ثبت نمی‌شود و در error_log ثبت می‌گردد. ارائه‌دهندهٔ واقعی باید amount بدهد.
 *     • سرور تکراری‌بودن verify را خودش مدیریت می‌کند؛ این متد فقط نتیجهٔ درگاه را برگرداند.
 *     • اگر ارتباط با درگاه قطع بود، خطا throw کنید (پرداخت «در انتظار» می‌ماند و دوباره قابل بررسی است).
 *     • تفاوت شبیه‌ساز (fake) با درگاه واقعی: شبیه‌ساز هیچ استعلام سرور-به-سروری ندارد و مقدار
 *       «پرداخت موفق» را فقط در دیتابیس محلی نگه می‌دارد (provider_data.decision)؛ مبلغ هم برنمی‌گرداند.
 *       روی production شبیه‌ساز ممنوع است (providers/index.js) و ارائه‌دهندهٔ واقعی باید هر دو قانون بالا را رعایت کند.
 *
 *   routes?(router, { db, config })   ← اختیاری: مسیرهای HTTP خود ارائه‌دهنده (مثلاً شبیه‌ساز درگاه)
 */
export const loadPayment = (name) => loadProvider('payment', name)
