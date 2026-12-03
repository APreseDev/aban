// نرمال‌سازی متن فارسی برای جست‌وجو — باید با تابع SQL norm_fa (مهاجرت 005) یکی باشد:
// ي→ی، ك→ک، ۀ/ة→ه، ارقام فارسی/عربی→لاتین، نیم‌فاصله/کشیده→فاصله، حروف کوچک، فاصله‌های اضافه حذف.
const MAP = { 'ي': 'ی', 'ك': 'ک', 'ۀ': 'ه', 'ة': 'ه', '‌': ' ', 'ـ': ' ' }
export const normFa = (s) => String(s ?? '')
  .replace(/[يكۀة‌ـ]/g, (c) => MAP[c])
  .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
  .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  .toLowerCase().replace(/\s+/g, ' ').trim()

export const likeEsc = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c)

// آیا افزونهٔ pg_trgm نصب است؟ (برای تحمل غلط املایی). یک بار پرسیده و نگه داشته می‌شود.
const trgmCache = new WeakMap()
export async function hasTrgm(db) {
  if (!trgmCache.has(db)) trgmCache.set(db, db.prepare("SELECT 1 AS x FROM pg_extension WHERE extname = 'pg_trgm'").get().then((r) => !!r, () => false))
  return trgmCache.get(db)
}

// بازسازی جدول product_specs یک محصول از روی فهرست مشخصات [[عنوان، مقدار], ...]
export async function syncSpecs(db, productId, specs) {
  await db.prepare('DELETE FROM product_specs WHERE product_id = ?').run(productId)
  const ins = db.prepare('INSERT INTO product_specs (product_id, key, value, key_n, value_n) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
  for (const s of specs || []) {
    const k = String(s?.[0] ?? '').trim(), val = String(s?.[1] ?? '').trim()
    if (k && val) await ins.run(productId, k, val, normFa(k), normFa(val))
  }
}
