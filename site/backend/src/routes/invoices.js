import { HttpError, limiter } from '../http.js'
import { v } from '../validate.js'
import { getSettings } from '../settings.js'
import { checkCoupon } from '../coupons.js'
import { priceCart, parseBuyerInfo, discountFor } from '../pricing.js'
import { shippingCostFor, SHIP_METHODS } from '../shipping.js'

// پیش‌فاکتور (قیمت‌گذاری بدون ثبت سفارش و بدون کسر موجودی) و فاکتور قابل چاپ.
// مالیات بر ارزش افزوده: قیمت‌ها «با احتساب مالیات» فرض می‌شوند و فقط سهم آن از مبلغ کل نمایش داده می‌شود.
// توجه: این فاکتور به «سامانه مؤدیان» وصل نیست و شمارهٔ مالیاتی (شناسهٔ یکتا) ندارد.
const vatOf = (total, pct) => (pct > 0 ? Math.round((total * pct) / (100 + pct)) : 0)

const sellerOf = (st) => ({ name: st.sellerName, economicCode: st.sellerEconomicCode, nationalId: st.sellerNationalId, regNo: st.sellerRegNo, postal: st.sellerPostal, phone: st.phone1, address: st.address })

export function registerInvoices(r, { db, config, needUser, providers }) {
  const limit = limiter(config.limits.proforma, 'proforma')
  const trackLimit = limiter(config.limits.track, 'track')

  r.post('/api/proformas', limit, async (ctx) => {
    const b = v.obj(ctx.body)
    const c = v.obj(b.customer)
    const name = v.str(c.name, 'name', { max: 80, label: 'نام' })
    const phone = v.phone(c.phone)
    const buyer = parseBuyerInfo(c)
    const shipMethod = SHIP_METHODS.includes(b.shipMethod) ? b.shipMethod : 'post'
    const { lines, subtotal } = await priceCart(db, b.items, { requireStock: false, discountPercent: await discountFor(db, ctx.user) })
    let discount = 0, coupon = ''
    if (b.coupon != null && String(b.coupon).trim() !== '') { const cp = await checkCoupon(db, b.coupon, subtotal); discount = cp.discount; coupon = cp.code }
    const st = await getSettings(db)
    // کارت ۴.۷: هزینهٔ ارسال پیش‌فاکتور هم از همان لایهٔ ارائه‌دهنده می‌آید (بدون مقصد = نرخ پایه)
    const shipping = await shippingCostFor({ db, config, providers }, { subtotal, shipMethod })
    const total = subtotal - discount + shipping
    const id = Number((await db.prepare("INSERT INTO proformas (code, user_id, name, phone, company, eco_code, national_id, items, subtotal, discount, shipping, total, coupon, valid_until) VALUES ('', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, now() + (? * interval '1 day'))")
      .run(ctx.user?.id ?? null, name, phone, buyer.company, buyer.economicCode, buyer.nationalId, JSON.stringify(lines), subtotal, discount, shipping, total, coupon, st.proformaDays)).lastInsertRowid)
    const code = `PF${100000 + id}`
    await db.prepare('UPDATE proformas SET code = ? WHERE id = ?').run(code, id)
    ctx.status = 201
    return proformaOut(await db.prepare('SELECT * FROM proformas WHERE id = ?').get(id), st)
  })

  r.get('/api/proformas/:code', trackLimit, async ({ params, query }) => {
    const code = v.str(String(params.code).toUpperCase(), 'code', { max: 20 })
    const row = await db.prepare('SELECT * FROM proformas WHERE code = ? AND phone = ?').get(code, v.phone(query.phone))
    if (!row) throw new HttpError(404, 'پیش‌فاکتور پیدا نشد.')
    return proformaOut(row, await getSettings(db))
  })

  function proformaOut(p, st) {
    const lines = JSON.parse(p.items)
    return {
      kind: 'proforma', number: p.code, date: p.created_at, validUntil: p.valid_until, expired: new Date(p.valid_until) < new Date(),
      seller: sellerOf(st), buyer: { name: p.name, phone: p.phone, company: p.company, economicCode: p.eco_code, nationalId: p.national_id },
      items: lines.map((l) => ({ name: l.name, price: l.price, qty: l.qty, total: l.price * l.qty, inStock: l.inStock })),
      subtotal: p.subtotal, discount: p.discount, shipping: p.shipping, coupon: p.coupon, total: p.total,
      vatPercent: st.vatPercent, vat: vatOf(p.total, st.vatPercent), vatIncluded: true,
    }
  }

  // فاکتور سفارش: مالک سفارش (ورود) یا کد سفارش + موبایل
  r.get('/api/invoices/:code', trackLimit, async (ctx) => {
    const code = v.str(String(ctx.params.code).toUpperCase(), 'code', { max: 20 })
    const o = await db.prepare('SELECT * FROM orders WHERE code = ?').get(code)
    let ok = false
    if (o) ok = (ctx.user && o.user_id === ctx.user.id) || (ctx.query.phone != null && ctx.query.phone !== '' && o.phone === v.phone(ctx.query.phone))
    if (!ok) throw new HttpError(404, 'فاکتور پیدا نشد.')
    if (o.status === 'cancelled') throw new HttpError(409, 'سفارش لغو شده است و فاکتور ندارد.')
    const st = await getSettings(db)
    const items = await db.prepare('SELECT name, price, qty FROM order_items WHERE order_id = ? ORDER BY id').all(o.id)
    return {
      kind: 'invoice', number: o.code, date: o.created_at, seller: sellerOf(st),
      buyer: { name: o.name, phone: o.phone, city: o.city, province: o.province, address: o.address, postal: o.postal, company: o.invoice_company, economicCode: o.invoice_eco_code, nationalId: o.invoice_national_id },
      items: items.map((l) => ({ name: l.name, price: l.price, qty: l.qty, total: l.price * l.qty })),
      subtotal: o.total - o.shipping + o.discount, discount: o.discount, shipping: o.shipping, coupon: o.coupon, total: o.total,
      vatPercent: st.vatPercent, vat: vatOf(o.total, st.vatPercent), vatIncluded: true,
      payment: o.payment, paymentStatus: o.payment_status, paymentRef: o.payment_ref || undefined, paidAt: o.paid_at || undefined,
    }
  })
}
