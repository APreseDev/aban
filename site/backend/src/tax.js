// کارت ۷.۶ — سامانهٔ مؤدیان (صورتحساب الکترونیکی): طراحی «اتصال قابل تعویض» روی همان الگوی ارائه‌دهنده‌ها.
//
// وضعیت واقعی: اتصال رسمی ⛔ نیازمند دسترسی/سندباکس کارفرما است (TAX_PROVIDER=none پیش‌فرض).
// تا آن زمان آماده است:
//   - قرارداد ارائه‌دهنده: submitInvoice(payload) → { ok, receipt } (providers/tax/*.js؛ none = خاموش، fake = شبیه‌ساز سندباکس)
//   - با تحویل سفارش (نخستین گذار به «delivered»)، اگر ارائه‌دهنده فعال و صف روشن باشد، یک کار 'tax.invoice' در
//     صف ۷.۳ ثبت می‌شود؛ worker با retry/backoff می‌فرستد و نتیجه در tax_invoices ثبت می‌شود (خطا هم).
//   - تطبیق داده‌ها: payload از خود سفارش + اطلاعات فروشندهٔ تنظیمات ساخته می‌شود (نه از ورودی کاربر).
// اتصال موفق فقط پس از دسترسی رسمی و تست واقعی اعلام می‌شود؛ رسیدهای fake همیشه برچسب آزمایشی دارند.
import { getSettings } from './settings.js'
import { logError } from './errors.js'

/** payload صورتحساب از سفارش + تنظیمات فروشنده؛ بدون دادهٔ اضافه */
export async function buildInvoicePayload(db, order) {
  const st = await getSettings(db)
  const items = await db.prepare(`
    SELECT oi.qty, oi.price, p.name, p.sku FROM order_items oi
    JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ? ORDER BY oi.id`).all(order.id)
  const subtotal = items.reduce((s, i) => s + Number(i.price) * i.qty, 0)
  const vatPercent = st.vatPercent || 0
  const vatAmount = Math.round(subtotal * vatPercent / 100)
  return {
    orderCode: order.code,
    issuedAt: new Date().toISOString(),
    seller: { name: st.sellerName, economicCode: st.sellerEconomicCode, nationalId: st.sellerNationalId, registrationNo: st.sellerRegNo, postalCode: st.sellerPostal },
    buyer: { name: order.name }, // بدون تلفن/نشانی: سامانهٔ مالی به آن‌ها نیاز فوری ندارد و PII کمتر بهتر است
    items: items.map((i) => ({ name: i.name, sku: i.sku, qty: i.qty, unitPrice: Number(i.price), total: Number(i.price) * i.qty })),
    subtotal, discount: Number(order.discount) || 0, shipping: Number(order.shipping) || 0,
    vatPercent, vatAmount, total: Number(order.total),
  }
}

/** ثبت وضعیت + گذاشتن کار در صف (فقط با صف روشن و ارائه‌دهندهٔ فعال)؛ خطا هرگز مسیر سفارش را نمی‌شکند */
export async function enqueueInvoiceForOrder(db, { id }) {
  try {
    const { enqueue } = await import('./jobs.js')
    await db.prepare(`INSERT INTO tax_invoices (order_id) VALUES (?) ON CONFLICT (order_id) DO NOTHING`).run(id)
    await enqueue(db, 'tax.invoice', { orderId: id }, { dedupeKey: `tax:${id}` })
  } catch (e) {
    await logError(db, { scope: 'tax', message: `ثبت کار صورتحساب سفارش #${id} ناموفق بود`, detail: { error: e?.message || String(e) } })
  }
}

/** هندلر کار صف: اگر قبلاً رفته، دوباره نمی‌فرستد؛ در خطا throw می‌کند تا مکانیزم retry کار ۷.۳ تلاش کند */
export async function handleTaxInvoice(deps, { orderId }) {
  const { db, providers } = deps
  const row = (await db.query('SELECT id, status, attempts FROM tax_invoices WHERE order_id = $1', [orderId])).rows[0]
  if (!row) throw new Error(`ردیف tax_invoices برای سفارش #${orderId} نیست`)
  if (row.status === 'sent') return // قبلاً رفته: بدون ارسال تکراری
  const order = await db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId)
  if (!order) throw new Error(`سفارش #${orderId} پیدا نشد`)
  if (!providers.tax.enabled) {
    // خاموش بودن ارائه‌دهنده هم یک خطای قابل نمایش است: در ردیف ثبت می‌شود تا پنل دلیل را نشان دهد؛ سپس throw برای retry صف
    await db.prepare(`UPDATE tax_invoices SET status = 'error', last_error = ?, updated_at = now() WHERE id = ?`)
      .run('ارائه‌دهندهٔ مالیات فعال نیست (TAX_PROVIDER=none)', row.id)
    throw new Error('ارائه‌دهندهٔ مالیات فعال نیست (TAX_PROVIDER=none)')
  }
  const payload = await buildInvoicePayload(db, order)
  await db.prepare('UPDATE tax_invoices SET attempts = attempts + 1, updated_at = now() WHERE id = ?').run(row.id)
  try {
    const r = await providers.tax.submitInvoice(payload)
    await db.prepare(`UPDATE tax_invoices SET status = 'sent', receipt = ?, last_error = NULL, updated_at = now() WHERE id = ?`).run(String(r?.receipt || ''), row.id)
  } catch (e) {
    await db.prepare(`UPDATE tax_invoices SET status = 'error', last_error = ?, updated_at = now() WHERE id = ?`).run(String(e?.message || e).slice(0, 500), row.id)
    throw e
  }
}
