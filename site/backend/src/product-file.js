import { HttpError } from './http.js'

// نگاشت سرستون‌های فایل (فارسی یا انگلیس) به فیلدهای محصول — کارت ۴.۳.
// این ماژول «مبدأ حقیقت» برای ورود فایل (CSV و اکسل) است؛ در UI فقط نمونهٔ CSV ساخته می‌شود
// و خواندن فایل همیشه از اینجا (POST /api/admin/products/import/parse) انجام می‌شود تا CSV و xlsx دقیقاً یکسان رفتار کنند.
// اگر ALIASES را تغییر دادید، ستون‌های نمونهٔ CSV در project/src/admin/csv.js (PRODUCT_COLUMNS) را هم به‌روز کنید.

export const PRODUCT_COLUMNS = ['name', 'slug', 'category', 'brand', 'price', 'oldPrice', 'priceUsd', 'stock', 'sku', 'short', 'description', 'images', 'inStock', 'priceLocked', 'profitPercent']

const ALIASES = {
  name: ['name', 'نام', 'نامکالا', 'ناممحصول'], slug: ['slug', 'نامک'], category: ['category', 'دسته', 'دستهبندی'], brand: ['brand', 'برند'],
  price: ['price', 'قیمت', 'قیمتتومان'], oldPrice: ['oldprice', 'قیمتقبل', 'قیمتقبلازتخفیف'], priceUsd: ['priceusd', 'قیمتدلاری'], oldPriceUsd: ['oldpriceusd', 'قیمتدلاریقبل'],
  stock: ['stock', 'موجودی', 'تعدادموجودی'], sku: ['sku', 'کد', 'کدمحصول'], short: ['short', 'توضیحکوتاه'], description: ['description', 'توضیحات', 'توضیحکامل'],
  image: ['image', 'تصویر'], images: ['images', 'تصاویر'], inStock: ['instock', 'وضعیت', 'موجود'],
  priceLocked: ['pricelocked', 'قفلقیمت', 'قفل'], profitPercent: ['profitpercent', 'profit', 'حاشیهسود', 'سوددرصد'],
}
const squash = (s) => String(s).toLowerCase().replace(/[\s‌_()\-]/g, '').replace(/ي/g, 'ی').replace(/ك/g, 'ک')

// ردیف‌های خام (آرایهٔ آرایه از parseSpreadsheet) → آرایهٔ شیءهای محصول.
// ردیف اول باید سرستون باشد؛ اگر هیچ ستونی شناخته نشود ۴۰۰ برمی‌گردد (اعتبارسنجی فایل).
export function mapProductRows(rawRows) {
  const rows = (Array.isArray(rawRows) ? rawRows : []).filter((r) => Array.isArray(r) && r.some((x) => String(x ?? '').trim() !== ''))
  const head = rows[0]
  if (!head) return { columns: [], rows: [] }
  const map = head.map((h) => {
    const s = squash(h)
    const exact = Object.entries(ALIASES).find(([, al]) => al.includes(s))?.[0]
    if (exact) return exact
    // fallback: بلندترین نام مستعار که ابتدای سرستون باشد (برای هدرهای طولانی مثل «قیمت دلاری (اختیاری)»)
    let best = null, bestLen = 0
    for (const [k, al] of Object.entries(ALIASES)) for (const a of al) {
      if (a.length >= 3 && s.startsWith(a) && a.length > bestLen) { best = k; bestLen = a.length }
    }
    return best || undefined
  })
  const columns = map.filter(Boolean)
  if (!columns.length) throw new HttpError(400, 'ستون‌های فایل شناخته نشدند. ردیف اول باید عنوان ستون‌ها باشد؛ نمونهٔ CSV را دانلود کنید.', { file: 'ستون‌ها نامعتبر‌اند' })
  const out = []
  for (const r of rows.slice(1)) {
    const o = {}
    map.forEach((k, i) => { if (k && String(r[i] ?? '').trim() !== '') o[k] = String(r[i]).trim() })
    if (o.inStock !== undefined) o.inStock = !['ناموجود', '0', 'false', 'no', 'خیر'].includes(o.inStock.toLowerCase())
    if (o.priceLocked !== undefined) o.priceLocked = !['0', 'false', 'no', 'خیر'].includes(o.priceLocked.toLowerCase())
    if (o.image && !o.images) o.images = [o.image]
    delete o.image
    out.push(o)
  }
  return { columns, rows: out }
}
