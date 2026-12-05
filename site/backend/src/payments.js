import { HttpError } from './http.js'
import { tx } from './db.js'
import { getSettings } from './settings.js'
import { fire, notifyOrderPaid } from './notify.js'
import { logError } from './errors.js'

// منطق پرداخت مستقل از نوع ارائه‌دهنده (فیک یا واقعی). فقط از رابط ثابت providers/* استفاده می‌کند.
//
// چرخهٔ یک پرداخت:  pending → (verifying) → paid | failed  (+ duplicate_paid | voided)
//  ۱) startPayment: ردیف payments ساخته می‌شود، ارائه‌دهنده authority و آدرس پرداخت می‌دهد، کاربر به آنجا می‌رود.
//     پیش از ساخت تلاش جدید، پرداخت‌های «در انتظار» قبلی همان سفارش باطل (voided) می‌شوند.
//  ۲) کاربر به /pay/return/ برمی‌گردد و verifyPayment صدا زده می‌شود. این تابع ایدمپوتنت است: چند بار (یا هم‌زمان)
//     صدا زدنش فقط یک بار از ارائه‌دهنده می‌پرسد و وضعیت سفارش را فقط یک بار عوض می‌کند.
//  ۳) اگر سفارش قبلاً با تلاش دیگری پرداخت شده و تلاش دوم هم «موفق» برگردد، تلاش دوم duplicate_paid می‌شود (هشدار ثبت می‌شود).
// مبلغ همیشه از سفارشِ ذخیره‌شده در دیتابیس می‌آید، نه از کلاینت.

// سقف زمان استعلام از درگاه؛ تایم‌اوت مثل خطای ارتباطی: پرداخت «در انتظار» می‌ماند و دوباره قابل بررسی است.
const VERIFY_TIMEOUT_MS = 20_000
const parse = (s) => { try { return JSON.parse(s || '{}') } catch { return {} } }
const safeRedirect = (u) => (typeof u === 'string' && /^(\/(?!\/)|https:\/\/)\S+$/.test(u) ? u : null)

const gateway = (providers, kind) => (kind === 'installment'
  ? { p: providers.installment, create: (a) => providers.installment.createRequest(a), verify: (a) => providers.installment.verifyRequest(a) }
  : { p: providers.payment, create: (a) => providers.payment.createPayment(a), verify: (a) => providers.payment.verifyPayment(a) })

async function summary(db, providers, payment) {
  const o = await db.prepare('SELECT id, code, total, status, payment_status FROM orders WHERE id = ?').get(payment.order_id)
  const gw = gateway(providers, payment.kind)
  const status = ['paid', 'failed', 'duplicate_paid', 'voided'].includes(payment.status) ? payment.status : 'pending'
  return {
    status, kind: payment.kind, test: gw.p.test, amount: payment.amount, months: payment.installment_months ?? undefined,
    refId: payment.ref_id || undefined, message: payment.message || undefined,
    order: { id: o.id, code: o.code, total: o.total, status: o.status, paymentStatus: o.payment_status },
  }
}

export async function startPayment({ db, config, providers }, order, { kind, months }) {
  if (!['online', 'installment'].includes(kind)) throw new HttpError(400, 'روش پرداخت نامعتبر است.', { method: 'online یا installment' })
  if (!['pending', 'confirmed'].includes(order.status)) throw new HttpError(409, 'سفارش در این وضعیت قابل پرداخت نیست.')
  if (order.payment_status === 'paid') throw new HttpError(409, 'این سفارش قبلاً پرداخت شده است.')
  const st = await getSettings(db)
  if (kind === 'online' && !st.onlinePayment) throw new HttpError(400, 'پرداخت آنلاین فعال نیست.')
  if (kind === 'installment' && !st.installmentPayment) throw new HttpError(400, 'پرداخت اقساطی فعال نیست.')
  const gw = gateway(providers, kind)

  let m = null
  if (kind === 'installment') {
    const wanted = months ?? order.installment_months
    const info = await providers.installment.getPlans({ amount: order.total })
    if (!info.eligible) throw new HttpError(400, 'مبلغ این سفارش برای پرداخت اقساطی مجاز نیست.')
    const plan = info.plans.find((p) => p.months === wanted)
    if (!plan) throw new HttpError(400, 'مدت اقساط را انتخاب کنید.', { months: 'مدت اقساط نامعتبر است.' })
    m = plan.months
  }

  const callbackUrl = `${config.siteUrl}/pay/return/`
  // تلاش‌های «در انتظار» قبلی همین سفارش باطل می‌شوند تا ردیف بی‌استفاده نماند و با authority جدید تداخل نکند
  await db.prepare("UPDATE payments SET status = 'voided', message = 'منسوخ — تلاش پرداخت جدید آغاز شد.' WHERE order_id = ? AND status = 'pending'").run(order.id)
  const paymentId = (await db.prepare('INSERT INTO payments (order_id, kind, provider, amount, installment_months) VALUES (?, ?, ?, ?, ?)').run(order.id, kind, gw.p.name, order.total, m)).lastInsertRowid
  const payment = await db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId)
  const fail = async (msg, e) => {
    if (e) console.error(`[payment:${gw.p.name}] create`, e)
    await db.prepare("UPDATE payments SET status = 'failed', message = ? WHERE id = ?").run(msg, paymentId)
    throw new HttpError(502, 'ارتباط با درگاه برقرار نشد؛ دوباره تلاش کنید.')
  }
  let r
  try { r = await gw.create({ payment, order, amount: order.total, months: m, callbackUrl, description: `سفارش ${order.code}` }) } catch (e) { return fail('خطا در ایجاد تراکنش', e) }
  const redirectUrl = safeRedirect(r?.redirectUrl)
  if (!r?.authority || !redirectUrl) return fail('پاسخ نامعتبر از ارائه‌دهنده')
  await db.prepare('UPDATE payments SET authority = ?, provider_data = ? WHERE id = ?').run(String(r.authority), JSON.stringify(r.data || {}), paymentId)
  // روش پرداخت سفارش همان چیزی می‌شود که کاربر الان انتخاب کرده (مثلاً از «نقدی» به «آنلاین» در پرداخت مجدد)
  await db.prepare('UPDATE orders SET payment = ?, installment_months = ? WHERE id = ?').run(kind, m, order.id)
  return { paymentId, authority: String(r.authority), redirectUrl, provider: gw.p.name, test: gw.p.test, kind }
}

export async function verifyPayment({ db, config, providers }, authority, query = {}) {
  const row = await db.prepare('SELECT * FROM payments WHERE authority = ? ORDER BY id DESC LIMIT 1').get(authority)
  if (!row) throw new HttpError(404, 'تراکنش پیدا نشد.')
  // وضعیت‌های پایانی: دوباره از درگاه نمی‌پرسیم (ایدمپوتنت)
  if (['paid', 'failed', 'duplicate_paid', 'voided'].includes(row.status)) return summary(db, providers, row)
  const gw = gateway(providers, row.kind)
  if (gw.p.name !== row.provider) throw new HttpError(409, 'ارائه‌دهندهٔ پرداخت بعد از شروع تراکنش تغییر کرده است؛ با پشتیبانی تماس بگیرید.')

  // «ادعای» بررسی: فقط یک درخواست برنده می‌شود (ادعای ماندهٔ بیش از ۱ دقیقه آزاد است)
  const claimed = await db.prepare("UPDATE payments SET status = 'verifying', verifying_at = now() WHERE id = ? AND (status = 'pending' OR (status = 'verifying' AND verifying_at < now() - interval '1 minute')) RETURNING *").get(row.id)
  if (!claimed) {
    // درخواست دیگری در حال بررسی است (رفرش/دوبار کلیک): چند لحظه منتظر نتیجهٔ او می‌مانیم
    let cur = null
    for (let i = 0; i < 15; i++) {
      cur = await db.prepare('SELECT * FROM payments WHERE id = ?').get(row.id)
      if (!cur || cur.status !== 'verifying') break
      await new Promise((r) => setTimeout(r, 200))
    }
    if (!cur) throw new HttpError(404, 'تراکنش پیدا نشد.')
    return summary(db, providers, cur)
  }

  // استعلام با سقف زمان صریح؛ تایم‌اوت/خطا مثل هم: پرداخت «در انتظار» می‌ماند و دوباره قابل بررسی است
  let res
  try {
    res = await Promise.race([
      gw.verify({ payment: claimed, query }),
      new Promise((_, rej) => setTimeout(() => rej(new Error(`timeout پس از ${VERIFY_TIMEOUT_MS} میلی‌ثانیه`)), VERIFY_TIMEOUT_MS)),
    ])
  } catch (e) {
    console.error(`[payment:${gw.p.name}] verify`, e)
    await db.prepare("UPDATE payments SET status = 'pending', verifying_at = NULL WHERE id = ? AND status = 'verifying'").run(row.id)
    throw new HttpError(502, 'بررسی پرداخت ممکن نشد؛ کمی بعد دوباره تلاش کنید.')
  }
  // امنیت: پارامترهای برگشتیِ درگاه در query کاربر (مثل Status=OK) هرگز مدرک پرداخت نیستند؛
  // نتیجه فقط از پاسخِ استعلامِ سمت سرور (gw.verify) گرفته می‌شود. اگر ارائه‌دهنده مبلغ را هم برگرداند،
  // با مبلغِ رکورد دیتابیس مقایسه می‌شود؛ ناهمخوان یعنی پرداخت ثبت نمی‌شود و خطا ثبت می‌گردد.
  // پاسخ «قبلاً تأیید شده» (alreadyVerified) هم موفق است — ایدمپوتنت از سمت درگاه.
  const ok = res?.ok === true || res?.alreadyVerified === true
  const gwAmount = res?.amount != null && Number.isFinite(Number(res.amount)) ? Number(res.amount) : null
  const amountMismatch = ok && gwAmount != null && Math.round(gwAmount) !== Math.round(Number(claimed.amount))
  if (amountMismatch) {
    await logError(db, {
      scope: 'payment', message: `مغایرت مبلغ درگاه: درگاه=${gwAmount} رکورد=${claimed.amount}`, method: 'POST', path: '/api/payments/verify',
      userId: null, detail: { paymentId: claimed.id, orderId: claimed.order_id, provider: gw.p.name },
    })
  }
  const verified = ok && !amountMismatch
  const data = JSON.stringify({ ...parse(claimed.provider_data), ...(res?.data || {}) })
  let newlyPaid = false
  await tx(db, async () => {
    if (verified) {
      // رقابت بین تلاش‌های مختلفِ یک سفارش: UPDATE اتمیکِ سفارش تعیین می‌کند چه کسی «پرداختِ مؤثر» است
      newlyPaid = (await db.prepare("UPDATE orders SET payment_status = 'paid', payment_ref = ?, paid_at = now() WHERE id = ? AND payment_status <> 'paid'").run(res.refId ? String(res.refId) : null, row.order_id)).changes > 0
      if (newlyPaid) {
        await db.prepare("UPDATE payments SET status = 'paid', ref_id = ?, message = '', provider_data = ?, paid_at = now(), verifying_at = NULL WHERE id = ?").run(res.refId ? String(res.refId) : null, data, row.id)
      } else {
        // سفارش قبلاً با تلاش دیگری پرداخت شده: این تلاش duplicate_paid است (پول دو بار گرفته شده — باید بازگردانی شود)
        await db.prepare("UPDATE payments SET status = 'duplicate_paid', ref_id = ?, message = 'سفارش قبلاً پرداخت شده بود؛ بررسی بازگردانی مبلغ لازم است.', provider_data = ?, verifying_at = NULL WHERE id = ?").run(res.refId ? String(res.refId) : null, data, row.id)
      }
    } else {
      await db.prepare("UPDATE payments SET status = 'failed', message = ?, provider_data = ?, verifying_at = NULL WHERE id = ?").run(String(amountMismatch ? 'مغایرت مبلغ تراکنش با سفارش؛ پرداخت ثبت نشد.' : res?.message || 'پرداخت ناموفق بود.').slice(0, 300), data, row.id)
      // سفارشی که قبلاً با تلاش دیگری پرداخت شده، «ناموفق» نمی‌شود
      await db.prepare("UPDATE orders SET payment_status = 'failed' WHERE id = ? AND payment_status = 'pending'").run(row.order_id)
    }
  })
  if (newlyPaid) fire(notifyOrderPaid({ db, config, providers }, await db.prepare('SELECT * FROM orders WHERE id = ?').get(row.order_id)))
  if (verified && !newlyPaid) {
    await logError(db, {
      scope: 'payment', message: `پرداخت تکراری برای سفارش #${row.order_id} (duplicate_paid) — بازگردانی مبلغ بررسی شود`, method: 'POST', path: '/api/payments/verify',
      userId: null, detail: { paymentId: claimed.id, provider: gw.p.name, refId: res?.refId ? String(res.refId) : null },
    })
  }
  return summary(db, providers, await db.prepare('SELECT * FROM payments WHERE id = ?').get(row.id))
}
