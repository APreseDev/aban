// بخش مشترک شبیه‌سازهای آزمایشی (درگاه پرداخت و دانا). در سرویس واقعی استفاده نمی‌شود.
import crypto from 'node:crypto'
import { HttpError, limiter } from '../http.js'
import { v } from '../validate.js'

export const fakeAuthority = (prefix) => `${prefix}-${crypto.randomBytes(12).toString('hex')}`
export const fakeRef = () => `TEST-${crypto.randomInt(100000000, 999999999)}`
export const readData = (payment) => { try { return JSON.parse(payment.provider_data || '{}') } catch { return {} } }

// دو مسیر برای صفحهٔ شبیه‌ساز:
//   GET  /api/fake/<segment>/:authority          ← خلاصهٔ تراکنش (مبلغ، کد سفارش)
//   POST /api/fake/<segment>/:authority/decide   ← {result:'success'|'fail'} تصمیم کاربر؛ آدرس بازگشت به سایت را می‌دهد
// تصمیم فقط ثبت می‌شود؛ نتیجهٔ نهایی را verifyPayment/verifyRequest در مرحلهٔ بازگشت اعلام می‌کند (مثل درگاه واقعی).
export function registerFakeRoutes(r, { db, config }, { kind, segment }) {
  const lim = limiter(config.limits.fakeGateway, `fakegw-${kind}`)
  const base = `/api/fake/${segment}/:authority`
  const load = async (authority) => {
    const p = await db.prepare('SELECT p.*, o.code AS order_code FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.provider = ? AND p.kind = ? AND p.authority = ?').get('fake', kind, authority)
    if (!p) throw new HttpError(404, 'تراکنش پیدا نشد.')
    return p
  }
  r.get(base, async (ctx) => {
    lim(ctx)
    const p = await load(ctx.params.authority)
    return { test: true, kind, authority: p.authority, amount: p.amount, months: p.installment_months ?? undefined, orderCode: p.order_code, status: p.status, decided: readData(p).decision ?? null }
  })
  r.post(`${base}/decide`, async (ctx) => {
    lim(ctx)
    const result = v.obj(ctx.body).result
    if (!['success', 'fail'].includes(result)) throw new HttpError(400, 'نتیجه نامعتبر است.', { result: 'success یا fail' })
    const p = await load(ctx.params.authority)
    if (p.status !== 'pending') throw new HttpError(409, 'این تراکنش قبلاً نهایی شده است.')
    const d = readData(p)
    if (d.decision) throw new HttpError(409, 'برای این تراکنش قبلاً تصمیم ثبت شده است.')
    // ثبت اتمی: اگر هم‌زمان دو تصمیم بیاید فقط اولی ثبت می‌شود
    const n = await db.prepare("UPDATE payments SET provider_data = ? WHERE id = ? AND status = 'pending' AND provider_data = ?").run(JSON.stringify({ ...d, decision: result }), p.id, p.provider_data)
    if (!n.changes) throw new HttpError(409, 'برای این تراکنش قبلاً تصمیم ثبت شده است.')
    const back = d.callbackUrl || '/pay/return/'
    return { returnUrl: `${back}?authority=${encodeURIComponent(p.authority)}&status=${result === 'success' ? 'OK' : 'NOK'}` }
  })
}
