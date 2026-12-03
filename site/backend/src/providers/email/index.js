import { loadProvider } from '../loader.js'

/**
 * رابط ارائه‌دهندهٔ «ایمیل» (فایل <نام>.js با export default):
 *
 *   sendEmail({ to, subject, text })
 *     → { ok: true, id?: string }
 *     • در خطا throw کنید (ارسال ناموفق ثبت می‌شود و سفارش/درخواست مشتری را خراب نمی‌کند).
 *
 * none.js = ارسال نمی‌شود (برای فروشگاهی که ایمیل ندارد)؛ fake.js = فقط در لاگ و جدول notifications ثبت می‌شود.
 */
export const loadEmail = (name) => loadProvider('email', name)
