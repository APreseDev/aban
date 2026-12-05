// sold: تعداد فروخته‌شده (سفارش‌های لغوشده حساب نمی‌شوند) برای «پرفروش‌ترین»
export const PRODUCT_SELECT = `SELECT p.*, c.slug AS category_slug, b.name AS brand_name,
  (SELECT COALESCE(SUM(oi.qty), 0) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.product_id = p.id AND o.status != 'cancelled') AS sold,
  (SELECT ROUND(AVG(rt.rating), 1) FROM reviews rt WHERE rt.product_id = p.id AND rt.approved = 1) AS rating_avg,
  (SELECT COUNT(*) FROM reviews rt WHERE rt.product_id = p.id AND rt.approved = 1) AS review_count
  FROM products p JOIN categories c ON c.id = p.category_id LEFT JOIN brands b ON b.id = p.brand_id`

export async function variantsFor(db, ids) {
  if (!ids.length) return new Map()
  const rows = await db.prepare(`SELECT * FROM product_variants WHERE product_id IN (${ids.map(() => '?').join(',')}) ORDER BY sort, id`).all(...ids)
  const m = new Map()
  for (const r of rows) {
    if (!m.has(r.product_id)) m.set(r.product_id, [])
    m.get(r.product_id).push({ id: r.id, name: r.name, price: r.price, priceUsd: r.price_usd ?? undefined, inStock: !!r.in_stock, stock: r.stock ?? undefined, priceLocked: !!r.price_locked, ...(r.profit_percent == null ? {} : { profitPercent: Number(r.profit_percent) }) })
  }
  return m
}

// lite: برای فهرست‌ها (کارت‌ها)؛ توضیحات کامل، گالری و مشخصات فقط در صفحهٔ خود محصول لازم است و حجم پاسخ را چند برابر می‌کند.
export function serializeProduct(r, variants, { lite = false } = {}) {
  let specs = []
  try { specs = JSON.parse(r.specs) } catch { /* ignore */ }
  let images = []
  try { images = JSON.parse(r.images || '[]') } catch { /* ignore */ }
  if (!images.length && r.image) images = [r.image]
  const out = {
    id: r.id, slug: r.slug, name: r.name, category: r.category_slug, brand: r.brand_name || '',
    price: r.price, oldPrice: r.old_price ?? undefined, priceUsd: r.price_usd ?? undefined, oldPriceUsd: r.old_price_usd ?? undefined, inStock: !!r.in_stock, sold: r.sold ?? 0, short: r.short,
    priceLocked: !!r.price_locked, profitPercent: Number(r.profit_percent) || 0,
    specs, image: r.image || undefined, isMock: !!r.is_mock,
    images, description: r.description || '', sku: r.sku || '', stock: r.stock ?? undefined,
    rating: r.rating_avg ?? undefined, reviewCount: r.review_count ?? 0,
  }
  if (lite) { delete out.description; delete out.images; out.specs = [] }
  if (variants?.length) out.variants = variants
  return out
}

export const serializeOrder = (o, items) => ({
  id: o.id, code: o.code, status: o.status, total: o.total, createdAt: o.created_at,
  name: o.name, phone: o.phone, city: o.city, address: o.address, note: o.note,
  province: o.province || '', postal: o.postal || '', shipMethod: o.ship_method || 'post', payment: o.payment || 'cash',
  shipping: o.shipping || 0, discount: o.discount || 0, coupon: o.coupon || '', subtotal: o.total - (o.shipping || 0) + (o.discount || 0),
  // کارت ۶.۱ — امتیاز مصرف‌شده در این سفارش (۰ = بدون امتیاز)
  pointsRedeemed: o.points_redeemed || 0,
  walletUsed: o.wallet_used || 0,
  // کارت ۶.۲ — تخفیف پلکانی این سفارش
  tierDiscount: o.tier_discount || 0,
  paymentStatus: o.payment_status || 'pending', paymentRef: o.payment_ref || undefined, paidAt: o.paid_at || undefined, installmentMonths: o.installment_months ?? undefined,
  // کارت ۴.۸ — کد رهگیری مرسوله و زمان ارسال (ستون‌های اختیاریِ 011_tracking)
  trackingCode: o.tracking_code || undefined, trackingProvider: o.tracking_provider || undefined, shippedAt: o.shipped_at || undefined, deliveredAt: o.delivered_at || undefined,
  invoiceCompany: o.invoice_company || undefined, invoiceEcoCode: o.invoice_eco_code || undefined, invoiceNationalId: o.invoice_national_id || undefined,
  items: items.map((i) => ({ productId: i.product_id, variantId: i.variant_id, name: i.name, price: i.price, qty: i.qty })),
})

export const serializeSlide = (s) => ({
  id: s.id, image: s.image, mobileImage: s.mobile_image || undefined, alt: s.alt, title: s.title || undefined, text: s.text || undefined,
  cta: s.cta || undefined, to: s.link || undefined, countdownEnd: s.countdown_end || undefined, countdown: !!s.countdown_end,
  mock: !!s.is_mock, active: !!s.active, sort: s.sort,
})
export const serializeBanner = (b) => ({ id: b.id, title: b.title, text: b.text || undefined, cta: b.cta || undefined, to: b.link || undefined, image: b.image || undefined, tone: b.tone, active: !!b.active, sort: b.sort })
