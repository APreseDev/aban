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
 *     → { ok: boolean, refId?: string, message?: string, data?: object }
 *     • query: پارامترهایی که درگاه هنگام بازگشت به callbackUrl فرستاده (مثلاً Authority و Status)
 *     • سرور تکراری‌بودن verify را خودش مدیریت می‌کند؛ این متد فقط نتیجهٔ درگاه را برگرداند.
 *     • اگر ارتباط با درگاه قطع بود، خطا throw کنید (پرداخت «در انتظار» می‌ماند و دوباره قابل بررسی است).
 *
 *   routes?(router, { db, config })   ← اختیاری: مسیرهای HTTP خود ارائه‌دهنده (مثلاً شبیه‌ساز درگاه)
 */
export const loadPayment = (name) => loadProvider('payment', name)
