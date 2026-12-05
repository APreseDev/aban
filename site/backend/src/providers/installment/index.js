import { loadProvider } from '../loader.js'

/**
 * رابط ارائه‌دهندهٔ «اعتبار/اقساط» (مثل دانا):
 *
 *   getPlans({ amount })
 *     → { eligible: boolean, minAmount?: number, maxAmount?: number, sample?: boolean,
 *         plans: [{ months, count, downPercent, down, feePercent, fee, installment, total,
 *                   schedule: [{ n, dueDays, amount }] }] }
 *     • فقط برای نمایش جدول اقساط و اعتبارسنجی ماه‌ها؛ مبلغ‌ها «تومان»
 *
 *   createRequest({ payment, order, amount, months, callbackUrl })
 *     → { authority: string, redirectUrl: string, data?: object }     (مثل createPayment در پرداخت)
 *
 *   verifyRequest({ payment, query })
 *     → { ok: boolean, refId?: string, message?: string, data?: object, amount?: number }   (ok = اعتبار تأیید شد)
 *     • مثل درگاه پرداخت: نتیجه فقط با استعلام سرور-به-سرور؛ query کاربر مدرک نیست؛
 *       اگر amount برگردانید با مبلغ رکورد مقایسه می‌شود (ناهمخوانی ⇒ ثبت نمی‌شود).
 *
 *   routes?(router, { db, config })   ← اختیاری
 */
export const loadInstallment = (name) => loadProvider('installment', name)
