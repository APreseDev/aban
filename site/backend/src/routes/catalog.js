import { HttpError, limiter } from '../http.js'
import { v } from '../validate.js'
import { PRODUCT_SELECT, variantsFor, serializeProduct } from '../serialize.js'
import { normFa, likeEsc, hasTrgm } from '../search.js'

// کاتالوگ سمت سرور: جست‌وجو (نرمال‌سازی فارسی + تحمل غلط املایی با pg_trgm)، فیلتر (برند، قیمت، مشخصات فنی)،
// صفحه‌بندی، فِست‌ها (برای ساخت پنل فیلتر) و پیشنهاد لحظه‌ای. با ده‌ها هزار محصول هم فقط یک صفحه به مرورگر می‌رسد.
const MAX_LIMIT = 100
const FROM = 'FROM products p JOIN categories c ON c.id = p.category_id LEFT JOIN brands b ON b.id = p.brand_id'

function parseSpecs(raw) {
  if (!raw) return []
  let arr
  try { arr = JSON.parse(raw) } catch { throw new HttpError(400, 'فیلتر مشخصات نامعتبر است.') }
  if (!Array.isArray(arr)) throw new HttpError(400, 'فیلتر مشخصات نامعتبر است.')
  const by = new Map()
  for (const it of arr.slice(0, 40)) {
    if (!Array.isArray(it) || typeof it[0] !== 'string' || typeof it[1] !== 'string') continue
    const k = normFa(it[0]).slice(0, 80), val = normFa(it[1]).slice(0, 200)
    if (!k || !val) continue
    if (!by.has(k)) by.set(k, new Set())
    by.get(k).add(val)
  }
  return [...by].slice(0, 8).map(([k, s]) => [k, [...s].slice(0, 20)])
}

// شرط‌های «پایه» (دسته، عبارت جست‌وجو، موجودی، تخفیف) و «انتخاب‌ها» (برند، قیمت، مشخصات) جدا ساخته می‌شوند؛
// فِست‌ها روی پایه حساب می‌شوند تا گزینه‌های فیلتر با انتخاب خودشان ناپدید نشوند.
function buildWhere(query, { fuzzy = false } = {}) {
  const base = [], bp = [], sel = [], sp = []
  if (query.category) { base.push('(c.slug = ? OR c.parent_id = (SELECT id FROM categories WHERE slug = ?))'); bp.push(String(query.category), String(query.category)) }
  const words = normFa(String(query.q ?? '').slice(0, 100)).split(' ').filter(Boolean).slice(0, 6)
  if (words.length) {
    if (fuzzy) for (const w of words) { base.push('(word_similarity(?, p.search_text) > 0.45 OR norm_fa(b.name) LIKE ?)'); bp.push(w, `%${likeEsc(w)}%`) }
    else for (const w of words) { base.push("(p.search_text LIKE ? ESCAPE '\\' OR norm_fa(b.name) LIKE ? ESCAPE '\\')"); bp.push(`%${likeEsc(w)}%`, `%${likeEsc(w)}%`) }
  }
  if (query.sale === '1') base.push('p.old_price IS NOT NULL AND p.old_price > p.price')
  if (query.stock === '1') base.push('p.in_stock = 1')
  if (query.brand) {
    const names = String(query.brand).split('|').map((s) => s.trim()).filter(Boolean).slice(0, 20)
    if (names.length) { sel.push(`b.name IN (${names.map(() => '?').join(',')})`); sp.push(...names) }
  }
  if (query.min != null && query.min !== '') { sel.push('p.price >= ?'); sp.push(v.int(query.min, 'min')) }
  if (query.max != null && query.max !== '') { sel.push('p.price <= ?'); sp.push(v.int(query.max, 'max')) }
  for (const [k, vals] of parseSpecs(query.specs)) {
    sel.push(`EXISTS (SELECT 1 FROM product_specs s WHERE s.product_id = p.id AND s.key_n = ? AND s.value_n IN (${vals.map(() => '?').join(',')}))`)
    sp.push(k, ...vals)
  }
  return { base, bp, sel, sp, words, q: words.join(' ') }
}

export function registerCatalog(r, { db, config }) {
  const suggestLimit = limiter(config.limits.suggest, 'suggest')

  r.get('/api/products', async ({ query }) => {
    const lite = query.fields === 'lite'
    // دریافت چند محصول با شناسه (علاقه‌مندی، بازدید اخیر، مقایسه)؛ ترتیب همان ترتیب شناسه‌هاست
    if (query.ids) {
      const ids = [...new Set(String(query.ids).split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 60)
      if (!ids.length) return { items: [], total: 0, page: 1, limit: 0, pages: 0 }
      const rows = await db.prepare(`${PRODUCT_SELECT} WHERE p.id IN (${ids.map(() => '?').join(',')})`).all(...ids)
      const vm = await variantsFor(db, rows.map((x) => x.id))
      const items = ids.map((id) => rows.find((x) => x.id === id)).filter(Boolean).map((x) => serializeProduct(x, vm.get(x.id), { lite }))
      return { items, total: items.length, page: 1, limit: ids.length, pages: 1 }
    }
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 24, 1), MAX_LIMIT)
    // سقف صفحه: OFFSET خیلی بزرگ (page تا ۱۰۰هزار) پرس‌وجوی پرهزینه روی دیتابیس می‌سازد
    const page = Math.min(Math.max(parseInt(query.page, 10) || 1, 1), 500)
    const trgm = await hasTrgm(db)
    let fuzzy = false
    let W = buildWhere(query)
    const where = (w) => [...w.base, ...w.sel]
    const wsql = (w) => (where(w).length ? ' WHERE ' + where(w).join(' AND ') : '')
    let total = (await db.prepare(`SELECT COUNT(*) AS n ${FROM}${wsql(W)}`).get(...W.bp, ...W.sp)).n
    // غلط املایی: اگر نتیجه‌ای نبود، شباهت trigram امتحان می‌شود
    if (!total && W.q && trgm) {
      const F = buildWhere(query, { fuzzy: true })
      const n = (await db.prepare(`SELECT COUNT(*) AS n ${FROM}${wsql(F)}`).get(...F.bp, ...F.sp)).n
      if (n) { W = F; total = n; fuzzy = true }
    }
    const relevance = W.q && !query.sort
    let order = { new: 'p.id DESC', cheap: 'p.price ASC, p.id DESC', exp: 'p.price DESC, p.id DESC', best: 'sold DESC, p.id DESC' }[query.sort] || 'p.id DESC'
    const rp = []
    if (relevance) {
      if (fuzzy) { order = `GREATEST(${W.words.map(() => 'word_similarity(?, p.search_text)').join(', ')}) DESC, p.id DESC`; rp.push(...W.words) }
      else { order = "CASE WHEN p.search_text LIKE ? ESCAPE '\\' THEN 0 WHEN p.search_text LIKE ? ESCAPE '\\' THEN 1 ELSE 2 END, p.in_stock DESC, p.id DESC"; rp.push(`${likeEsc(W.q)}%`, `%${likeEsc(W.q)}%`) }
    }
    const rows = await db.prepare(`${PRODUCT_SELECT}${wsql(W)} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...W.bp, ...W.sp, ...rp, limit, (page - 1) * limit)
    const vm = await variantsFor(db, rows.map((x) => x.id))
    const out = { items: rows.map((x) => serializeProduct(x, vm.get(x.id), { lite })), total, page, limit, pages: Math.ceil(total / limit), ...(fuzzy ? { fuzzy: true } : {}) }
    if (query.facets === '1') out.facets = await facets(W)
    return out
  })

  // فِست‌ها: برندها (با تعداد)، بازهٔ قیمت و مشخصات فنی پرتکرار (قطر، فشار، ظرفیت…) روی مجموعهٔ پایه
  async function facets(W) {
    const bw = W.base.length ? ' WHERE ' + W.base.join(' AND ') : ''
    const [brands, range, specRows] = await Promise.all([
      db.prepare(`SELECT b.name, COUNT(*) AS n ${FROM}${bw}${bw ? ' AND' : ' WHERE'} b.id IS NOT NULL GROUP BY b.name ORDER BY n DESC, b.name LIMIT 50`).all(...W.bp),
      db.prepare(`SELECT MIN(p.price) AS lo, MAX(p.price) AS hi ${FROM}${bw}`).get(...W.bp),
      db.prepare(`SELECT s.key_n, MIN(s.key) AS key, s.value_n, MIN(s.value) AS value, COUNT(*) AS n FROM product_specs s WHERE s.product_id IN (SELECT p.id ${FROM}${bw}) GROUP BY s.key_n, s.value_n`).all(...W.bp),
    ])
    const byKey = new Map()
    for (const s of specRows) {
      if (!byKey.has(s.key_n)) byKey.set(s.key_n, { key: s.key, cover: 0, values: [] })
      const g = byKey.get(s.key_n)
      g.cover += s.n
      g.values.push({ value: s.value, n: s.n })
    }
    // فقط مشخصه‌هایی که واقعاً فیلتر می‌شوند: حداقل ۲ مقدار متفاوت
    const specs = [...byKey.values()].filter((g) => g.values.length >= 2).sort((a, b) => b.cover - a.cover).slice(0, 8)
      .map((g) => ({ key: g.key, values: g.values.sort((a, b) => b.n - a.n || a.value.localeCompare(b.value, 'fa')).slice(0, 24) }))
    return { brands: brands.map((x) => ({ name: x.name, count: x.n })), price: { min: range?.lo ?? 0, max: range?.hi ?? 0 }, specs }
  }

  // پیشنهاد لحظه‌ای هنگام تایپ: محصول، دسته و برند؛ اگر چیزی نبود با شباهت املایی پیشنهاد می‌دهد
  r.get('/api/search/suggest', async (ctx) => {
    suggestLimit(ctx)
    const words = normFa(String(ctx.query.q ?? '').slice(0, 100)).split(' ').filter(Boolean).slice(0, 6)
    const q = words.join(' ')
    if (q.length < 2) return { products: [], categories: [], brands: [] }
    const card = (x) => ({ name: x.name, slug: x.slug, brand: x.brand_name || '', image: x.image || undefined, price: x.price, inStock: !!x.in_stock })
    const exact = words.map(() => "(p.search_text LIKE ? ESCAPE '\\' OR norm_fa(b.name) LIKE ? ESCAPE '\\')").join(' AND ')
    const ep = words.flatMap((w) => [`%${likeEsc(w)}%`, `%${likeEsc(w)}%`])
    let rows = await db.prepare(`SELECT p.name, p.slug, p.image, p.price, p.in_stock, b.name AS brand_name ${FROM} WHERE ${exact} ORDER BY CASE WHEN p.search_text LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END, p.in_stock DESC, p.id DESC LIMIT 6`).all(...ep, `${likeEsc(q)}%`)
    let fuzzy = false
    if (!rows.length && (await hasTrgm(db))) {
      const fz = words.map(() => '(word_similarity(?, p.search_text) > 0.45)').join(' AND ')
      rows = await db.prepare(`SELECT p.name, p.slug, p.image, p.price, p.in_stock, b.name AS brand_name ${FROM} WHERE ${fz} ORDER BY GREATEST(${words.map(() => 'word_similarity(?, p.search_text)').join(', ')}) DESC LIMIT 6`).all(...words, ...words)
      fuzzy = rows.length > 0
    }
    const like = `%${likeEsc(q)}%`
    const categories = await db.prepare("SELECT c.name, c.slug, pc.slug AS parent_slug FROM categories c LEFT JOIN categories pc ON pc.id = c.parent_id WHERE norm_fa(c.name) LIKE ? ESCAPE '\\' ORDER BY c.name LIMIT 3").all(like)
    const brands = await db.prepare("SELECT name FROM brands WHERE norm_fa(name) LIKE ? ESCAPE '\\' ORDER BY name LIMIT 3").all(like)
    return { products: rows.map(card), categories: categories.map((x) => ({ name: x.name, slug: x.slug, parent: x.parent_slug || undefined })), brands: brands.map((x) => x.name), ...(fuzzy ? { fuzzy: true } : {}) }
  })

  // محصولات مرتبط: هم‌دسته؛ هم‌برند و قیمت نزدیک‌تر جلوتر، موجودها اول
  r.get('/api/products/:slug/related', async ({ params, query }) => {
    const me = await db.prepare('SELECT id, category_id, brand_id, price FROM products WHERE slug = ?').get(params.slug)
    if (!me) throw new HttpError(404, 'محصول پیدا نشد.')
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 10, 1), 24)
    const rows = await db.prepare(`${PRODUCT_SELECT} WHERE p.category_id = ? AND p.id <> ? ORDER BY p.in_stock DESC, (p.brand_id IS NOT DISTINCT FROM ?) DESC, ABS(p.price - ?) ASC, p.id DESC LIMIT ?`).all(me.category_id, me.id, me.brand_id, me.price, limit)
    const vm = await variantsFor(db, rows.map((x) => x.id))
    return rows.map((x) => serializeProduct(x, vm.get(x.id), { lite: true }))
  })
}
