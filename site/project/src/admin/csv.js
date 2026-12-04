// خواندن و نوشتن CSV (پشتیبانی از گیومه، ویرگول/نقطه‌ویرگول، BOM و ردیف‌های چندخطی)
export function parseCsv(text) {
  const src = String(text).replace(/^\uFEFF/, '')
  const first = src.split(/\r?\n/, 1)[0] || ''
  const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : (first.match(/\t/g) || []).length > (first.match(/,/g) || []).length ? '\t' : ','
  const rows = []
  let row = [], cur = '', q = false
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (q) {
      if (c === '"') { if (src[i + 1] === '"') { cur += '"'; i++ } else q = false } else cur += c
    } else if (c === '"') q = true
    else if (c === delim) { row.push(cur); cur = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && src[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = '' }
    else cur += c
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row) }
  return rows.filter((r) => r.some((x) => String(x).trim() !== ''))
}

export const toCsv = (rows) => '\uFEFF' + rows.map((r) => r.map((x) => {
  const s = String(x ?? '')
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}).join(',')).join('\r\n')

export function download(name, text, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// نام ستون‌ها (فارسی یا انگلیسی) برای ورود محصولات
const ALIASES = {
  name: ['name', 'نام', 'نامکالا', 'ناممحصول'], slug: ['slug', 'نامک'], category: ['category', 'دسته', 'دستهبندی'], brand: ['brand', 'برند'],
  price: ['price', 'قیمت', 'قیمتتومان'], oldPrice: ['oldprice', 'قیمتقبل', 'قیمتقبلازتخفیف'], priceUsd: ['priceusd', 'قیمتدلاری'], oldPriceUsd: ['oldpriceusd', 'قیمتدلاریقبل'],
  stock: ['stock', 'موجودی', 'تعدادموجودی'], sku: ['sku', 'کد', 'کدمحصول'], short: ['short', 'توضیحکوتاه'], description: ['description', 'توضیحات', 'توضیحکامل'],
  image: ['image', 'تصویر'], images: ['images', 'تصاویر'], inStock: ['instock', 'وضعیت', 'موجود'],
  // کارت ۴.۱۰: قفل قیمت دستی و حاشیه سود (در ورود/خروج CSV هم رعایت می‌شود)
  priceLocked: ['pricelocked', 'قفلقیمت', 'قفل'],
  profitPercent: ['profitpercent', 'profit', 'حاشیسود', 'سوددرصد'],
}
const squash = (s) => String(s).toLowerCase().replace(/[\s‌_()\-]/g, '').replace(/ي/g, 'ی').replace(/ك/g, 'ک')
export function csvToProducts(text) {
  const [head, ...rows] = parseCsv(text)
  if (!head) return []
  const map = head.map((h) => Object.entries(ALIASES).find(([, al]) => al.includes(squash(h)))?.[0])
  return rows.map((r) => {
    const o = {}
    map.forEach((k, i) => { if (k && String(r[i] ?? '').trim() !== '') o[k] = String(r[i]).trim() })
    if (o.inStock !== undefined) o.inStock = !['ناموجود', '0', 'false', 'no', 'خیر'].includes(o.inStock.toLowerCase())
    if (o.priceLocked !== undefined) o.priceLocked = !['0', 'false', 'no', 'خیر'].includes(String(o.priceLocked).toLowerCase())
    if (o.image && !o.images) o.images = [o.image]
    delete o.image
    return o
  })
}
export const PRODUCT_COLUMNS = ['name', 'slug', 'category', 'brand', 'price', 'oldPrice', 'priceUsd', 'stock', 'sku', 'short', 'description', 'images', 'inStock', 'priceLocked', 'profitPercent']
