import { HttpError, limiter } from '../http.js'
import { v } from '../validate.js'
import { startPayment, verifyPayment } from '../payments.js'

const PAY_STATUSES = ['pending', 'paid', 'failed']

export function registerPayments(r, { db, config, providers, needAdmin }) {
  const payLimit = limiter(config.limits.pay, 'pay')
  // سقف جداگانهٔ حدس‌زدن روی «کد سفارش» و «شمارهٔ موبایل» در مسیر مهمان، مستقل از سقف IP
  const payCodeLimit = limiter(config.limits.payCode, 'paycode')
  const payPhoneLimit = limiter(config.limits.payPhone, 'payphone')
  const deps = { db, config, providers }

  // جدول اقساط (نمونه یا واقعی، بسته به ارائه‌دهنده) برای سبد خرید و صفحهٔ پرداخت
  r.get('/api/installment/plans', async ({ query }) => {
    const amount = v.int(query.amount, 'amount', { min: 0, max: 2_000_000_000, label: 'مبلغ' })
    return { provider: providers.installment.name, test: providers.installment.test, ...(await providers.installment.getPlans({ amount })) }
  })

  // شروع پرداخت: سفارش با «کد + موبایل سفارش» (مثل پیگیری مهمان) یا با ورود مالک سفارش شناسایی می‌شود.
  r.post('/api/payments/start', payLimit, async (ctx) => {
    const b = v.obj(ctx.body)
    const code = v.str(String(b.code ?? '').toUpperCase(), 'code', { max: 20, label: 'کد سفارش' })
    payCodeLimit(ctx, code) // حدس کد/شماره مستقل از IP محدود می‌شود
    const order = await db.prepare('SELECT * FROM orders WHERE code = ?').get(code)
    let allowed = false
    if (order) {
      if (ctx.user && order.user_id === ctx.user.id) allowed = true
      else if (b.phone != null && b.phone !== '') {
        const phone = v.phone(b.phone)
        payPhoneLimit(ctx, phone)
        allowed = order.phone === phone
      }
    }
    if (!allowed) throw new HttpError(404, 'سفارشی با این مشخصات پیدا نشد.') // پیام یافتن/نیافتن یکسان
    const months = b.months == null || b.months === '' ? undefined : v.int(b.months, 'months', { min: 1, max: 60, label: 'مدت اقساط' })
    const out = await startPayment(deps, order, { kind: b.method, months })
    ctx.status = 201
    return out
  })

  // بازگشت از درگاه: query پارامترهای برگشتی درگاه است (مثلاً Authority و Status)
  r.post('/api/payments/verify', payLimit, async (ctx) => {
    const b = v.obj(ctx.body)
    const authority = v.str(b.authority ?? b.Authority, 'authority', { max: 200, label: 'شناسهٔ تراکنش' })
    const query = {}
    if (b.query && typeof b.query === 'object' && !Array.isArray(b.query)) for (const [k, val] of Object.entries(b.query).slice(0, 20)) if (typeof val === 'string') query[k.slice(0, 50)] = val.slice(0, 300)
    return verifyPayment(deps, authority, query)
  })

  /* ---------- مدیر ---------- */
  // تلاش‌های پرداخت یک سفارش
  // امنیت: شناسهٔ تراکنش (authority) فقط برای مالی/مدیر کل دیده می‌شود؛ بقیهٔ نقش‌ها نسخهٔ ماسک‌شده می‌گیرند.
  const maskAuthority = (a) => (a ? `${String(a).slice(0, 4)}***${String(a).slice(-4)}` : a)
  r.get('/api/admin/orders/:id/payments', needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const rows = await db.prepare('SELECT id, kind, provider, authority, amount, installment_months AS "installmentMonths", status, ref_id AS "refId", message, created_at AS "createdAt", paid_at AS "paidAt" FROM payments WHERE order_id = ? ORDER BY id DESC').all(id)
    if (ctx.user.staff_role !== 'super_admin' && ctx.user.staff_role !== 'finance') for (const row of rows) row.authority = maskAuthority(row.authority)
    return rows
  })
  // ثبت دستی وضعیت پرداخت (مثلاً مشتری کارت‌به‌کارت یا نقدی پرداخت کرد)
  r.patch('/api/admin/orders/:id/payment', needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const b = v.obj(ctx.body)
    if (!PAY_STATUSES.includes(b.paymentStatus)) throw new HttpError(400, 'وضعیت پرداخت نامعتبر است.', { paymentStatus: `یکی از: ${PAY_STATUSES.join(', ')}` })
    const ref = v.optStr(b.ref, 'ref', { max: 60, label: 'شمارهٔ پیگیری' })
    const paid = b.paymentStatus === 'paid'
    const n = (await db.prepare('UPDATE orders SET payment_status = ?, payment_ref = ?, paid_at = CASE WHEN ? THEN COALESCE(paid_at, now()) ELSE NULL END WHERE id = ?').run(b.paymentStatus, paid ? (ref || 'manual') : null, paid, id)).changes
    if (!n) throw new HttpError(404, 'سفارش پیدا نشد.')
    // ثبت تغییرات (۴.۵): فقط وضعیت پرداخت — بدون مبلغ/شمارهٔ کارت.
    ctx.audit = { entity: 'order', entityId: id, summary: `پرداخت سفارش #${id}: → ${b.paymentStatus}` }
    return { ok: true, paymentStatus: b.paymentStatus }
  })

  // مسیرهای خود ارائه‌دهنده‌ها (مثلاً شبیه‌ساز درگاه فیک)
  providers.payment.routes?.(r, { db, config })
  providers.installment.routes?.(r, { db, config })
}
