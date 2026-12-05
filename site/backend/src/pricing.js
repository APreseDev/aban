import { HttpError } from './http.js'
import { v, normDigits } from './validate.js'
import { getSettings } from './settings.js'
import { activeCampaigns, campaignPctFor } from './campaigns.js'

// قیمت‌گذاری سبد سمت سرور (قیمت همیشه از دیتابیس خوانده می‌شود، نه از کلاینت) — مشترک بین «سفارش» و «پیش‌فاکتور».
// requireStock=false: کالای ناموجود هم قیمت‌گذاری می‌شود (پیش‌فاکتور)؛ ولی ثبت سفارش برای آن ۴۰۹ می‌دهد.
// قیمت ویژهٔ همکار: درصد تخفیف از قیمت کالا؛ تا نزدیک‌ترین هزار تومان گرد می‌شود و هرگز بیشتر از قیمت عادی نیست.
// همین فرمول عیناً در فرانت‌اند (utils/partner.js) هست؛ هر تغییری باید در هر دو اعمال شود.
export function partnerPrice(price, pct) {
  if (!(pct > 0)) return price
  const raw = (price * (100 - pct)) / 100
  const r = raw >= 10000 ? Math.round(raw / 1000) * 1000 : Math.round(raw)
  return Math.max(1, Math.min(price, r))
}
const SEGMENT_KEY = { partner: 'discountPartner', installer: 'discountInstaller', contractor: 'discountContractor' }
// درصد تخفیف کاربر: فقط اگر وضعیت همکاری «تأییدشده» باشد، وگرنه ۰
export async function discountFor(db, user) {
  if (!user || user.partner_status !== 'approved' || !SEGMENT_KEY[user.segment]) return 0
  const st = await getSettings(db)
  return st[SEGMENT_KEY[user.segment]] || 0
}

export async function priceCart(db, rawItems, { requireStock = true, discountPercent = 0 } = {}) {
  if (!Array.isArray(rawItems) || rawItems.length < 1 || rawItems.length > 50) throw new HttpError(400, 'سبد خرید خالی یا نامعتبر است.', { items: 'سبد خرید خالی یا نامعتبر است.' })
  // کارت ۶.۳ — کمپین فعالِ هر کالا یک‌بار در ابتدا خوانده می‌شود؛ زنجیرهٔ دسته فقط وقتی لازم است.
  const campaigns = await activeCampaigns(db)
  let catMap = null
  if (campaigns.some((c) => c.category_slug)) {
    catMap = new Map((await db.prepare('SELECT id, slug, parent_id FROM categories').all()).map((c) => [c.id, c]))
  }
  const chainOf = (categoryId) => {
    if (!catMap) return null
    const cat = catMap.get(categoryId)
    if (!cat) return null
    const parent = cat.parent_id ? catMap.get(cat.parent_id) : null
    return parent ? [cat.slug, parent.slug] : [cat.slug]
  }
  const lines = []
  let subtotal = 0
  for (const [i, it] of rawItems.entries()) {
    const o = v.obj(it)
    const productId = v.int(o.productId, `items.${i}.productId`, { min: 1 })
    const qty = v.int(o.qty, `items.${i}.qty`, { min: 1, max: 99, label: 'تعداد' })
    const p = await db.prepare('SELECT * FROM products WHERE id = ?').get(productId)
    if (!p) throw new HttpError(400, 'یکی از محصولات سبد پیدا نشد.')
    const variants = await db.prepare('SELECT * FROM product_variants WHERE product_id = ?').all(productId)
    let price = p.price, name = p.name, inStock = !!p.in_stock, variantId = null
    if (variants.length) {
      const vid = v.int(o.variantId, `items.${i}.variantId`, { min: 1, label: 'مدل' })
      const vr = variants.find((x) => x.id === vid)
      if (!vr) throw new HttpError(400, `مدل انتخاب‌شده برای «${p.name}» معتبر نیست.`)
      price = vr.price; name = `${p.name} — ${vr.name}`; inStock = !!vr.in_stock; variantId = vr.id
    }
    if (requireStock && !inStock) throw new HttpError(409, `«${name}» ناموجود است.`)
    const listPrice = price
    // اول کمپین روی قیمت لیست، بعد تخفیف همکار روی قیمت کمپین (هر دو همان فرمول گردکردن)
    price = partnerPrice(price, campaignPctFor(campaigns, chainOf(p.category_id)))
    price = partnerPrice(price, discountPercent)
    subtotal += price * qty
    lines.push({ productId, variantId, name, price, listPrice, qty, inStock })
  }
  return { lines, subtotal }
}

// هزینهٔ ارسال: تحویل حضوری و بالاتر از آستانهٔ ارسال رایگان = ۰
export const shippingFor = (st, subtotal, shipMethod) => (shipMethod === 'pickup' || (st.freeShippingFrom > 0 && subtotal >= st.freeShippingFrom) ? 0 : st.shippingFee)

// کارت ۶.۲ — تخفیف پلکانی: تنظیمات به شکل «حداقل‌تومان:درصد،…» (مثال: 2000000:3,5000000:5).
// فقط بالاترین پلهٔ برقرار اعمال می‌شود؛ ورودی خراب نادیده گرفته می‌شود (هرگز سفارش را نمی‌شکند).
export function parseTiers(text) {
  return String(text || '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
    const [min, pct] = s.split(':').map((x) => Number(normDigits(x)))
    return Number.isFinite(min) && min > 0 && Number.isFinite(pct) && pct > 0 && pct <= 50 ? { min, pct } : null
  }).filter(Boolean).sort((a, b) => b.min - a.min)
}
export const tierFor = (tiers, subtotal) => tiers.find((t) => subtotal >= t.min) || null

// اطلاعات اختیاری «خریدار حقوقی» برای فاکتور رسمی (شناسه‌ها فقط رقم)
export function parseBuyerInfo(c) {
  const digits = (x) => String(x ?? '').replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[\s-]/g, '')
  const company = v.optStr(c.company, 'company', { max: 120, label: 'نام شرکت' })
  const eco = digits(c.economicCode)
  const nid = digits(c.nationalId)
  if (eco && !/^\d{12}$|^\d{14}$/.test(eco)) throw new HttpError(400, 'کد اقتصادی باید ۱۲ یا ۱۴ رقم باشد.', { economicCode: 'کد اقتصادی باید ۱۲ یا ۱۴ رقم باشد.' })
  if (nid && !/^\d{10,11}$/.test(nid)) throw new HttpError(400, 'کد/شناسه ملی باید ۱۰ یا ۱۱ رقم باشد.', { nationalId: 'کد/شناسه ملی باید ۱۰ یا ۱۱ رقم باشد.' })
  return { company, economicCode: eco, nationalId: nid }
}
