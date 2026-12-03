export const toFa = (n) => Number(n).toLocaleString('fa-IR')
// مثل مرجع: ارقام فارسی با جداکننده‌ی «,»
export const faNum = (n) => Number(n).toLocaleString('en-US').replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d])
export const formatPrice = (n) => `${faNum(n)} تومان`
// آمار اینستاگرام مثل مرجع: ۵۰۷ ، 1.1M ، 12.5K
export const compactCount = (n) => {
  const x = Number(n)
  if (!Number.isFinite(x)) return ''
  const f = (v) => String(Math.round(v * 10) / 10)
  return x >= 1_000_000 ? `${f(x / 1_000_000)}M` : x >= 10_000 ? `${f(x / 1000)}K` : toFa(x)
}
// تعداد دنبال‌کننده: ۱۲٬۴۰۰ → «۱۲٫۴ هزار»، ۱٬۲۵۰٬۰۰۰ → «۱٫۳ میلیون»
export const formatCount = (n) => {
  const x = Number(n)
  if (!Number.isFinite(x)) return ''
  const f = (v, u) => `${(Math.round(v * 10) / 10).toLocaleString('fa-IR', { maximumFractionDigits: 1 })} ${u}`
  return x >= 1_000_000 ? f(x / 1_000_000, 'میلیون') : x >= 10_000 ? f(x / 1000, 'هزار') : toFa(x)
}

const FA_D = '۰۱۲۳۴۵۶۷۸۹'
const AR_D = '٠١٢٣٤٥٦٧٨٩'
// ارقام لاتین → فارسی (برای نمایش شماره تلفن و اعداد متنی)
export const faDigits = (s) => String(s ?? '').replace(/\d/g, (d) => FA_D[d])
// یکسان‌سازی متن برای جستجو: ی/ک عربی، ارقام فارسی/عربی، اعراب، نیم‌فاصله و حروف بزرگ
export const normalizeFa = (s) => String(s ?? '')
  .replace(/[۰-۹]/g, (d) => FA_D.indexOf(d)).replace(/[٠-٩]/g, (d) => AR_D.indexOf(d))
  .replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/ۀ/g, 'ه').replace(/[\u064B-\u065F\u0670\u200c\u200d]/g, '')
  .replace(/\s+/g, ' ').trim().toLowerCase()
// کلید جستجوی هر محصول (نام/برند/کد/توضیح کوتاه یکسان‌سازی‌شده): برای هر شیء محصول فقط یک‌بار ساخته می‌شود،
// تا با هزاران کالا، تایپ در جستجو در هر بار فشردن کلید همه را دوباره نرمال نکند.
const keyCache = new WeakMap()
export const searchKeys = (p) => {
  let k = keyCache.get(p)
  if (!k) { k = { head: normalizeFa(`${p.name} ${p.brand}`), all: normalizeFa(`${p.name} ${p.brand} ${p.sku || ''} ${p.short || ''}`) }; keyCache.set(p, k) }
  return k
}
// قیمت «شروع از» برای کالاهای چندمدلی: ارزان‌ترین مدل موجود (اگر هیچ مدلی موجود نبود، ارزان‌ترین مدل)
export const startPrice = (p) => {
  if (!p.variants?.length) return p.price
  const pool = p.variants.filter((v) => v.inStock)
  return Math.min(...(pool.length ? pool : p.variants).map((v) => v.price))
}
export const hasPriceRange = (p) => !!p.variants?.length && new Set(p.variants.map((v) => v.price)).size > 1
// موجودی عددیِ مدل انتخاب‌شده (یا خود محصول). undefined = موجودی عددی پیگیری نمی‌شود.
export const stockOf = (p, v) => (v ? v.stock : p.stock)
// مثل دیجی‌کالا: وقتی موجودی عددی به آستانه (تنظیمات سایت) یا کمتر برسد → «تنها ۳ عدد در انبار باقی مانده»
export const lowStockText = (stock, threshold = 5) => (stock != null && threshold > 0 && stock > 0 && stock <= threshold ? `تنها ${toFa(stock)} عدد در انبار باقی مانده` : '')
// کالای چندمدلی: کمترین موجودیِ عددیِ مدل‌های موجود، فقط وقتی همهٔ مدل‌های موجود شمارش‌پذیرند و مجموعشان کم است.
export const variantsLowStock = (p, threshold = 5) => {
  const live = (p.variants || []).filter((x) => x.inStock)
  if (!live.length || live.some((x) => x.stock == null)) return ''
  const sum = live.reduce((s, x) => s + x.stock, 0)
  return lowStockText(sum, threshold)
}
// تاریخ و ساعت شمسی برای نمایش
export const faDateTime = (iso) => { try { return new Date(iso.includes('T') || iso.endsWith('Z') ? iso : iso.replace(' ', 'T') + 'Z').toLocaleString('fa-IR', { dateStyle: 'medium', timeStyle: 'short' }) } catch { return '' } }
