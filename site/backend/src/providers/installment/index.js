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
 *     → { ok: boolean, refId?: string, message?: string, data?: object }   (ok = اعتبار تأیید شد)
 *
 *   routes?(router, { db, config })   ← اختیاری
 */
export const loadInstallment = (name) => loadProvider('installment', name)
