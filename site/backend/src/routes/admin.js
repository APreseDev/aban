import { hashPassword } from '../auth.js'
import { HttpError } from '../http.js'
import { getDashboard, getInventory, getStockMovements } from '../reports.js'
import { v, normDigits } from '../validate.js'
import { tx, isUnique } from '../db.js'
import { normCode } from '../coupons.js'
import { setOrderStatus, setStockValue, logStockMove } from '../stock.js'
import { getSettings, saveSettings } from '../settings.js'
import { getInstagram, saveInstagram, refreshInstagram } from '../instagram.js'
import { getRate, saveRateConfig, fetchRate, calcPrice, previewRate, listRateHistory, getRateHistory, rollbackRate } from '../rate.js'
import { PRODUCT_SELECT, variantsFor, serializeProduct, serializeOrder, serializeSlide, serializeBanner } from '../serialize.js'
import { syncSpecs } from '../search.js'
import { fire, notifyOrderStatus } from '../notify.js'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const STATUSES = ['pending', 'confirmed', 'shipped', 'delivered', 'cancelled']

export function registerAdmin(r, { db, config, needAdmin, providers }) {
  const A = (path) => `/api/admin${path}`

  /* ---------- محصولات ---------- */
  async function parseProduct(b) {
    v.obj(b)
    const cat = await db.prepare('SELECT id FROM categories WHERE slug = ?').get(v.str(b.category, 'category', { label: 'دسته' }))
    if (!cat) throw new HttpError(400, 'دسته‌بندی وجود ندارد.', { category: 'دسته‌بندی وجود ندارد.' })
    // قیمت دلاری (اختیاری): قیمت تومانی = قیمت دلاری × نرخ روز؛ با تغییر نرخ خودکار به‌روز می‌شود.
    const rate = await getRate(db)
    const usd = (x, field, label) => {
      if (x == null || x === '') return null
      if (!rate.value) throw new HttpError(400, 'ابتدا نرخ دلار را در بخش «نرخ دلار» ثبت کنید.', { [field]: 'نرخ دلار ثبت نشده' })
      const n = v.num(x, field, { min: 0.0001, max: 100_000_000, label })
      return n
    }
    const priceUsd = usd(b.priceUsd, 'priceUsd', 'قیمت دلاری')
    const oldPriceUsd = usd(b.oldPriceUsd, 'oldPriceUsd', 'قیمت دلاری قبل')
    // کارت ۴.۱۰: حاشیه سود و قفل صریح قیمت دستی.
    // قفل: قیمت از فرمِ دستی خوانده می‌شود و با تغییر نرخ عوض نمی‌شود (تا هنگام برداشتن قفل).
    const profitPercent = v.num(b.profitPercent ?? 0, 'profitPercent', { min: 0, max: 1000, label: 'حاشیه سود (٪)' })
    const priceLocked = v.bool(b.priceLocked)
    if (priceLocked && priceUsd !== null && (b.price == null || b.price === '')) throw new HttpError(400, 'این محصول «قفل قیمت دستی» دارد؛ قیمت تومانی را وارد کنید یا قفل را بردارید.', { price: 'قیمت دستی لازم است' })
    const priced = !priceLocked && priceUsd !== null
    const price = priced ? calcPrice(priceUsd, rate.value, rate.step, profitPercent) : v.int(b.price, 'price', { label: 'قیمت' })
    const oldPrice = !priceLocked && oldPriceUsd !== null ? calcPrice(oldPriceUsd, rate.value, rate.step, profitPercent) : (b.oldPrice == null || b.oldPrice === '' ? null : v.int(b.oldPrice, 'oldPrice', { label: 'قیمت قبل' }))
    if (oldPrice !== null && oldPrice < price) throw new HttpError(400, 'قیمت قبل نباید کمتر از قیمت فعلی باشد.', { oldPrice: 'نامعتبر' })
    const specs = Array.isArray(b.specs) ? b.specs.slice(0, 40).map((s, i) => [v.str(s?.[0], `specs.${i}`, { max: 80 }), v.str(s?.[1], `specs.${i}`, { max: 200 })]) : []
    const variants = Array.isArray(b.variants) ? b.variants.slice(0, 40).map((x, i) => {
      // موجودی عددی مدل: خالی = فقط موجود/ناموجود؛ عدد = موجودی دقیق (۰ ⇒ ناموجود)
      const vStock = x?.stock == null || x.stock === '' ? null : v.int(x.stock, `variants.${i}.stock`, { min: 0, max: 1_000_000, label: 'موجودی مدل' })
      const vProfit = x?.profitPercent == null || x.profitPercent === '' ? null : v.num(x.profitPercent, `variants.${i}.profitPercent`, { min: 0, max: 1000, label: 'حاشیه سود مدل' })
      // قفلِ محصول روی مدل‌ها هم اثر دارد (قفل مؤثر) اما فقط «قفل خودِ مدل» در دیتابیس ذخیره می‌شود؛
      // وگرنه برداشتن قفلِ محصول، مدل‌ها را برای همیشه قفل‌نشده نگه می‌داشت.
      const ownLocked = v.bool(x?.priceLocked)
      const effLocked = priceLocked || ownLocked
      const vUsd = usd(x?.priceUsd, `variants.${i}.priceUsd`, 'قیمت دلاری مدل')
      if (effLocked && vUsd !== null && (x?.price == null || x.price === '')) throw new HttpError(400, `مدل شماره ${i + 1} «قفل قیمت دستی» دارد؛ قیمت تومانی مدل را وارد کنید.`, { [`variants.${i}.price`]: 'قیمت دستی لازم است' })
      return {
      id: x?.id == null || x.id === '' ? null : v.int(x.id, `variants.${i}.id`, { min: 1 }),
      stock: vStock,
      name: v.str(x?.name, `variants.${i}.name`, { max: 80, label: 'نام مدل' }),
      priceUsd: vUsd,
      price: !effLocked && vUsd !== null ? calcPrice(vUsd, rate.value, rate.step, vProfit ?? profitPercent) : v.int(x?.price, `variants.${i}.price`, { label: 'قیمت مدل' }),
      inStock: vStock !== null ? vStock > 0 : (x?.inStock === undefined ? true : v.bool(x.inStock)),
      priceLocked: ownLocked,
      profitPercent: vProfit,
    } }) : []
    const images = Array.isArray(b.images) ? b.images.slice(0, 8).map((u, i) => v.url(u, `images.${i}`)) : []
    const stockIn = b.stock == null || b.stock === '' ? null : v.int(b.stock, 'stock', { min: 0, max: 1_000_000, label: 'موجودی' })
    const image = images[0] || v.url(b.image, 'image', { required: false })
    const hasVariants = variants.length > 0
    const stock = hasVariants ? null : stockIn // محصول چندمدلی: موجودی روی هر مدل ثبت می‌شود
    return {
      images, stock, description: v.optStr(b.description, 'description', { max: 5000, label: 'توضیحات' }), sku: v.optStr(b.sku, 'sku', { max: 60, label: 'کد محصول' }),
      name: v.str(b.name, 'name', { max: 160, label: 'نام' }),
      slug: v.slug(b.slug),
      categoryId: cat.id,
      brand: v.optStr(b.brand, 'brand', { max: 80 }),
      price, oldPrice, priceUsd, oldPriceUsd, inStock: hasVariants ? variants.some((x) => x.inStock) : stock !== null ? stock > 0 : (b.inStock === undefined ? true : v.bool(b.inStock)),
      priceLocked, profitPercent,
      short: v.optStr(b.short, 'short', { max: 500 }), specs, variants,
      image,
      isMock: v.bool(b.isMock),
    }
  }
  const brandId = async (name) => {
    if (!name) return null
    await db.prepare('INSERT INTO brands (name) VALUES (?) ON CONFLICT (name) DO NOTHING').run(name)
    return (await db.prepare('SELECT id FROM brands WHERE name = ?').get(name)).id
  }
  // مدل‌های موجود با همان شناسه به‌روز می‌شوند (نه حذف و ساخت دوباره)؛ وگرنه سبد خرید مشتریان و سابقه سفارش‌ها به شناسه‌ٔ قدیمی اشاره می‌کرد.
  // تاریخچه قیمت (کارت ۴.۱۰): هر تغییر قیمتِ دستی یا تغییر قفل ثبت می‌شود تا بازگردانیِ نرخ، دستِ کاربر را خراب نکند.
  const logPriceMove = async ({ entity, id, label, before, after, reason, note = '', priceUsd = null }) => {
    const bp = before?.price == null ? null : Number(before.price)
    const ap = after?.price == null ? null : Number(after.price)
    const priceChanged = bp !== ap
    const oldChanged = (before?.old_price ?? null) !== (after?.old_price ?? null)
    if (!priceChanged && !oldChanged && reason === 'manual') return
    await db.prepare(`INSERT INTO price_history (entity, entity_id, label, price_before, price_after, old_price_before, old_price_after, price_usd, reason, note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(entity, id, label ?? '', bp, ap, before?.old_price ?? null, after?.old_price ?? null, priceUsd, reason, note)
  }
  const saveVariants = async (pid, variants, by = {}) => {
    const userId = by.userId ?? null
    const before = new Map((await db.prepare('SELECT id, name, stock, price, price_usd, price_locked, profit_percent FROM product_variants WHERE product_id = ?').all(pid)).map((r) => [r.id, r]))
    const existing = new Set(before.keys())
    const keep = new Set()
    const saved = []
    const ins = db.prepare('INSERT INTO product_variants (product_id, name, price, price_usd, in_stock, stock, sort, price_locked, profit_percent) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    const upd = db.prepare('UPDATE product_variants SET name = ?, price = ?, price_usd = ?, in_stock = ?, stock = ?, sort = ?, price_locked = ?, profit_percent = ? WHERE id = ? AND product_id = ?')
    for (const [i, x] of variants.entries()) {
      if (x.id != null && existing.has(x.id) && !keep.has(x.id)) { await upd.run(x.name, x.price, x.priceUsd, x.inStock ? 1 : 0, x.stock, i, !!x.priceLocked, x.profitPercent, x.id, pid); keep.add(x.id); saved.push({ id: x.id, name: x.name, stock: x.stock }) }
      else { const nid = Number((await ins.run(pid, x.name, x.price, x.priceUsd, x.inStock ? 1 : 0, x.stock, i, !!x.priceLocked, x.profitPercent)).lastInsertRowid); keep.add(nid); saved.push({ id: nid, name: x.name, stock: x.stock }) }
    }
    // تاریخچه (کارت ۴.۲): مدل حذف‌شده قبل از DELETE ثبت می‌شود تا سابقه از بین نرود
    for (const id of existing) if (!keep.has(id)) {
      const b = before.get(id)
      await logStockMove(db, { productId: pid, variantId: id, variantName: b.name, from: b.stock, to: null, reason: 'manual', userId, note: 'مدل حذف شد' })
      await db.prepare('DELETE FROM product_variants WHERE id = ?').run(id)
    }
    for (const v of saved) {
      const b = before.get(v.id)
      if (!b) await logStockMove(db, { productId: pid, variantId: v.id, variantName: v.name, from: null, to: v.stock, reason: 'manual', userId, note: 'مدل جدید' })
      else await logStockMove(db, { productId: pid, variantId: v.id, variantName: v.name, from: b.stock, to: v.stock, reason: 'manual', userId, note: 'ویرایش محصول' })
    }
    // تاریخچه قیمت مدل‌ها (فقط مدل‌های موجود؛ مدل جدید قیمتِ «قبل» ندارد)
    for (const x of variants) {
      if (x.id == null || !before.has(x.id)) continue
      const b = before.get(x.id)
      await logPriceMove({ entity: 'variant', id: x.id, label: x.name, before: b, after: { price: x.price }, reason: 'manual', note: 'ویرایش مدل', priceUsd: x.priceUsd })
      if (!!b.price_locked !== !!x.priceLocked) await logPriceMove({ entity: 'variant', id: x.id, label: x.name, before: { price: b.price }, after: { price: b.price }, reason: 'lock', note: x.priceLocked ? 'قفل قیمت مدل فعال شد' : 'قفل قیمت مدل برداشته شد', priceUsd: x.priceUsd })
    }
  }
  const loadProduct = async (id) => {
    const row = await db.prepare(`${PRODUCT_SELECT} WHERE p.id = ?`).get(id)
    return row && serializeProduct(row, (await variantsFor(db, [id])).get(id))
  }
  const uniqueGuard = (e) => { if (isUnique(e)) throw new HttpError(409, 'این شناسه (slug) قبلاً استفاده شده است.', { slug: 'تکراری' }); throw e }

  const insertProduct = async (p, by = {}) => {
    const id = Number((await db.prepare('INSERT INTO products (slug, name, category_id, brand_id, price, old_price, price_usd, old_price_usd, in_stock, short, specs, image, is_mock, images, description, sku, stock, price_locked, profit_percent) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(p.slug, p.name, p.categoryId, await brandId(p.brand), p.price, p.oldPrice, p.priceUsd, p.oldPriceUsd, p.inStock ? 1 : 0, p.short, JSON.stringify(p.specs), p.image, p.isMock ? 1 : 0, JSON.stringify(p.images), p.description, p.sku, p.stock, !!p.priceLocked, p.profitPercent)).lastInsertRowid)
    await logStockMove(db, { productId: id, from: null, to: p.stock, reason: 'manual', userId: by.userId ?? null, note: 'محصول جدید' })
    await saveVariants(id, p.variants, by)
    await syncSpecs(db, id, p.specs)
    return id
  }
  const updateProduct = async (id, p, by = {}) => {
    const before = await db.prepare('SELECT stock, price, old_price, price_usd, price_locked, profit_percent FROM products WHERE id = ?').get(id)
    await db.prepare('UPDATE products SET slug=?, name=?, category_id=?, brand_id=?, price=?, old_price=?, price_usd=?, old_price_usd=?, in_stock=?, short=?, specs=?, image=?, is_mock=?, images=?, description=?, sku=?, stock=?, price_locked=?, profit_percent=? WHERE id=?')
      .run(p.slug, p.name, p.categoryId, await brandId(p.brand), p.price, p.oldPrice, p.priceUsd, p.oldPriceUsd, p.inStock ? 1 : 0, p.short, JSON.stringify(p.specs), p.image, p.isMock ? 1 : 0, JSON.stringify(p.images), p.description, p.sku, p.stock, !!p.priceLocked, p.profitPercent, id)
    await logStockMove(db, { productId: id, from: before.stock, to: p.stock, reason: 'manual', userId: by.userId ?? null, note: 'ویرایش محصول' })
    // تاریخچه قیمت/قفل (کارت ۴.۱۰) — پیش از ذخیرهٔ مدل‌ها تا ترتیب شناسه‌ها درست بماند
    await logPriceMove({ entity: 'product', id, label: p.name, before, after: { price: p.price, old_price: p.oldPrice }, reason: 'manual', note: 'ویرایش محصول', priceUsd: p.priceUsd })
    if (!!before.price_locked !== !!p.priceLocked) await logPriceMove({ entity: 'product', id, label: p.name, before: { price: before.price, old_price: before.old_price }, after: { price: before.price, old_price: before.old_price }, reason: 'lock', note: p.priceLocked ? 'قفل قیمت دستی فعال شد' : 'قفل قیمت دستی برداشته شد', priceUsd: p.priceUsd })
    await saveVariants(id, p.variants, by)
    await syncSpecs(db, id, p.specs)
  }

  r.post(A('/products'), needAdmin, async (ctx) => {
    const p = await parseProduct(ctx.body)
    try {
      const id = await tx(db, () => insertProduct(p, { userId: ctx.user.id }))
      ctx.status = 201
      return await loadProduct(id)
    } catch (e) { uniqueGuard(e) }
  })

  // ورود گروهی محصولات (از CSV در پنل): بر اساس slug به‌روزرسانی یا ساخته می‌شود؛ خطای هر ردیف جداگانه گزارش می‌شود.
  r.post(A('/products/import'), needAdmin, async (ctx) => {
    const rows = v.obj(ctx.body).rows
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 300) throw new HttpError(400, 'بین ۱ تا ۳۰۰ ردیف بفرستید.')
    const catBy = async (x) => {
      const t = String(x ?? '').trim()
      return (await db.prepare('SELECT slug FROM categories WHERE slug = ? OR name = ?').get(t, t))?.slug
    }
    const result = { created: 0, updated: 0, errors: [] }
    for (const [i, row] of rows.entries()) {
      try {
        const b = { ...v.obj(row) }
        b.category = (await catBy(b.category)) ?? b.category
        for (const k of ['price', 'oldPrice', 'stock', 'priceUsd', 'oldPriceUsd']) if (typeof b[k] === 'string') b[k] = b[k].replace(/[,٬،\s]/g, '')
        if (!b.slug) b.slug = String(b.name ?? '').trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '')
        if (typeof b.images === 'string') b.images = b.images.split('|').map((s) => s.trim()).filter(Boolean)
        const p = await parseProduct(b)
        await tx(db, async () => {
          const ex = await db.prepare('SELECT id FROM products WHERE slug = ?').get(p.slug)
          if (ex) { await updateProduct(ex.id, p, { userId: ctx.user.id }); result.updated++ } else { await insertProduct(p, { userId: ctx.user.id }); result.created++ }
        })
      } catch (e) {
        if (!(e instanceof HttpError)) throw e
        result.errors.push({ row: i + 1, error: e.message })
      }
    }
    return result
  })

  r.put(A('/products/:id'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    if (!(await db.prepare('SELECT 1 AS x FROM products WHERE id = ?').get(id))) throw new HttpError(404, 'محصول پیدا نشد.')
    const p = await parseProduct(ctx.body)
    try {
      await tx(db, () => updateProduct(id, p, { userId: ctx.user.id }))
      return await loadProduct(id)
    } catch (e) { uniqueGuard(e) }
  })

  // ویرایش سریع موجودی (از لیست محصولات): {stock: عدد|null, variantId?} یا {delta: ±عدد, variantId?}
  // با delta تغییر نسبت به مقدار «فعلی» دیتابیس اعمال می‌شود، پس با سفارش‌های همزمان تداخل نمی‌کند.
  r.patch(A('/products/:id/stock'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const b = v.obj(ctx.body)
    const variantId = b.variantId == null || b.variantId === '' ? null : v.int(b.variantId, 'variantId', { min: 1 })
    let arg
    if (b.delta !== undefined) arg = { delta: v.int(b.delta, 'delta', { min: -1_000_000, max: 1_000_000, label: 'تغییر موجودی' }) }
    else if ('stock' in b) arg = { stock: b.stock == null || b.stock === '' ? null : v.int(b.stock, 'stock', { min: 0, max: 1_000_000, label: 'موجودی' }) }
    else throw new HttpError(400, 'stock یا delta را بفرستید.')
    await tx(db, () => setStockValue(db, id, variantId, arg, { userId: ctx.user.id }))
    return loadProduct(id)
  })

  r.del(A('/products/:id'), needAdmin, async (ctx) => {
    const n = (await db.prepare('DELETE FROM products WHERE id = ?').run(v.int(ctx.params.id, 'id', { min: 1 }))).changes
    if (!n) throw new HttpError(404, 'محصول پیدا نشد.')
    ctx.status = 204
  })

  /* ---------- دسته‌ها و برندها ---------- */
  r.post(A('/categories'), needAdmin, async (ctx) => {
    const b = v.obj(ctx.body)
    const parent = b.parent ? await db.prepare('SELECT id FROM categories WHERE slug = ?').get(String(b.parent)) : null
    if (b.parent && !parent) throw new HttpError(400, 'دسته والد وجود ندارد.')
    try {
      const id = Number((await db.prepare('INSERT INTO categories (slug, name, parent_id, confirmed, sort, image) VALUES (?, ?, ?, ?, ?, ?)')
        .run(v.slug(b.slug), v.str(b.name, 'name', { max: 80 }), parent?.id ?? null, v.bool(b.confirmed) ? 1 : 0, v.int(b.sort ?? 0, 'sort'), v.url(b.image, 'image', { required: false }) || '')).lastInsertRowid)
      ctx.status = 201
      return await db.prepare('SELECT * FROM categories WHERE id = ?').get(id)
    } catch (e) { uniqueGuard(e) }
  })
  r.put(A('/categories/:id'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const b = v.obj(ctx.body)
    const n = (await db.prepare('UPDATE categories SET name = ?, sort = ?, image = ? WHERE id = ?').run(v.str(b.name, 'name', { max: 80 }), v.int(b.sort ?? 0, 'sort'), v.url(b.image, 'image', { required: false }) || '', id)).changes
    if (!n) throw new HttpError(404, 'دسته پیدا نشد.')
    return db.prepare('SELECT * FROM categories WHERE id = ?').get(id)
  })
  r.del(A('/categories/:id'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    if (await db.prepare('SELECT 1 AS x FROM products WHERE category_id = ? LIMIT 1').get(id)) throw new HttpError(409, 'این دسته محصول دارد و حذف نمی‌شود.')
    if (!(await db.prepare('DELETE FROM categories WHERE id = ?').run(id)).changes) throw new HttpError(404, 'دسته پیدا نشد.')
    ctx.status = 204
  })
  r.post(A('/brands'), needAdmin, async (ctx) => {
    const b = v.obj(ctx.body)
    try {
      const id = Number((await db.prepare('INSERT INTO brands (name, logo) VALUES (?, ?)').run(v.str(b.name, 'name', { max: 80 }), v.url(b.logo, 'logo', { required: false }))).lastInsertRowid)
      ctx.status = 201
      return await db.prepare('SELECT * FROM brands WHERE id = ?').get(id)
    } catch (e) { if (isUnique(e)) throw new HttpError(409, 'این برند قبلاً ثبت شده است.'); throw e }
  })
  r.put(A('/brands/:id'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const b = v.obj(ctx.body)
    try {
      if (!(await db.prepare('UPDATE brands SET name = ?, logo = ? WHERE id = ?').run(v.str(b.name, 'name', { max: 80 }), v.url(b.logo, 'logo', { required: false }), id)).changes) throw new HttpError(404, 'برند پیدا نشد.')
    } catch (e) { if (isUnique(e)) throw new HttpError(409, 'این نام برند قبلاً ثبت شده است.'); throw e }
    return db.prepare('SELECT * FROM brands WHERE id = ?').get(id)
  })
  r.del(A('/brands/:id'), needAdmin, async (ctx) => {
    if (!(await db.prepare('DELETE FROM brands WHERE id = ?').run(v.int(ctx.params.id, 'id', { min: 1 }))).changes) throw new HttpError(404, 'برند پیدا نشد.')
    ctx.status = 204
  })

  /* ---------- اسلایدها (آنونس‌ها) ---------- */
  const parseSlide = (b) => {
    v.obj(b)
    const end = b.countdownEnd ? new Date(b.countdownEnd) : null
    if (end && Number.isNaN(end.getTime())) throw new HttpError(400, 'زمان پایان نامعتبر است.', { countdownEnd: 'نامعتبر' })
    return [v.url(b.image, 'image'), v.url(b.mobileImage, 'mobileImage', { required: false }), v.str(b.alt, 'alt', { max: 160, label: 'متن جایگزین' }),
      v.optStr(b.title, 'title', { max: 120 }) || null, v.optStr(b.text, 'text', { max: 200 }) || null, v.optStr(b.cta, 'cta', { max: 40 }) || null,
      v.url(b.to, 'to', { required: false }), end ? end.toISOString() : null, v.bool(b.mock) ? 1 : 0, b.active === undefined ? 1 : (v.bool(b.active) ? 1 : 0), v.int(b.sort ?? 0, 'sort')]
  }
  r.get(A('/slides'), needAdmin, async () => (await db.prepare('SELECT * FROM slides ORDER BY sort, id').all()).map(serializeSlide))
  r.post(A('/slides'), needAdmin, async (ctx) => {
    const id = Number((await db.prepare('INSERT INTO slides (image, mobile_image, alt, title, text, cta, link, countdown_end, is_mock, active, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(...parseSlide(ctx.body))).lastInsertRowid)
    ctx.status = 201
    return serializeSlide(await db.prepare('SELECT * FROM slides WHERE id = ?').get(id))
  })
  r.put(A('/slides/:id'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const n = (await db.prepare('UPDATE slides SET image=?, mobile_image=?, alt=?, title=?, text=?, cta=?, link=?, countdown_end=?, is_mock=?, active=?, sort=? WHERE id=?').run(...parseSlide(ctx.body), id)).changes
    if (!n) throw new HttpError(404, 'اسلاید پیدا نشد.')
    return serializeSlide(await db.prepare('SELECT * FROM slides WHERE id = ?').get(id))
  })
  r.del(A('/slides/:id'), needAdmin, async (ctx) => {
    if (!(await db.prepare('DELETE FROM slides WHERE id = ?').run(v.int(ctx.params.id, 'id', { min: 1 }))).changes) throw new HttpError(404, 'اسلاید پیدا نشد.')
    ctx.status = 204
  })

  /* ---------- بنرها ---------- */
  const parseBanner = (b) => {
    v.obj(b)
    const tone = b.tone ?? 'light'
    if (!['light', 'dark', 'brand'].includes(tone)) throw new HttpError(400, 'سبک بنر نامعتبر است.', { tone: 'نامعتبر' })
    return [v.str(b.title, 'title', { max: 120, label: 'عنوان' }), v.optStr(b.text, 'text', { max: 200 }) || null, v.optStr(b.cta, 'cta', { max: 40 }) || null,
      v.url(b.to, 'to', { required: false }), v.url(b.image, 'image', { required: false }), tone, b.active === undefined ? 1 : (v.bool(b.active) ? 1 : 0), v.int(b.sort ?? 0, 'sort')]
  }
  r.get(A('/banners'), needAdmin, async () => (await db.prepare('SELECT * FROM banners ORDER BY sort, id').all()).map(serializeBanner))
  r.post(A('/banners'), needAdmin, async (ctx) => {
    const id = Number((await db.prepare('INSERT INTO banners (title, text, cta, link, image, tone, active, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(...parseBanner(ctx.body))).lastInsertRowid)
    ctx.status = 201
    return serializeBanner(await db.prepare('SELECT * FROM banners WHERE id = ?').get(id))
  })
  r.put(A('/banners/:id'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    if (!(await db.prepare('UPDATE banners SET title=?, text=?, cta=?, link=?, image=?, tone=?, active=?, sort=? WHERE id=?').run(...parseBanner(ctx.body), id)).changes) throw new HttpError(404, 'بنر پیدا نشد.')
    return serializeBanner(await db.prepare('SELECT * FROM banners WHERE id = ?').get(id))
  })
  r.del(A('/banners/:id'), needAdmin, async (ctx) => {
    if (!(await db.prepare('DELETE FROM banners WHERE id = ?').run(v.int(ctx.params.id, 'id', { min: 1 }))).changes) throw new HttpError(404, 'بنر پیدا نشد.')
    ctx.status = 204
  })

  /* ---------- آپلود تصویر ----------
     فقط PNG/JPEG/WebP/GIF با بررسی امضای فایل (نه نوع اعلام‌شده)؛ SVG عمداً ممنوع است (خطر XSS). */
  const sniff = (b) => {
    if (b.length > 12 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png'
    if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg'
    if (b.length > 12 && b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return 'webp'
    if (b.length > 6 && ['GIF87a', 'GIF89a'].includes(b.subarray(0, 6).toString())) return 'gif'
    return null
  }
  r.post(A('/upload'), needAdmin, (ctx) => {
    const ext = ctx.rawBody?.length ? sniff(ctx.rawBody) : null
    if (!ext) throw new HttpError(400, 'فقط تصویر PNG، JPG، WebP یا GIF مجاز است.')
    fs.mkdirSync(config.uploadDir, { recursive: true })
    const name = `${crypto.randomBytes(16).toString('hex')}.${ext}`
    fs.writeFileSync(path.join(config.uploadDir, name), ctx.rawBody)
    ctx.status = 201
    return { url: `/uploads/${name}` }
  })
  r.routes[r.routes.length - 1].raw = true
  // کاتالوگ/دیتاشیت: فقط PDF (با بررسی امضای %PDF-)
  r.post(A('/upload-doc'), needAdmin, (ctx) => {
    const b = ctx.rawBody
    if (!b?.length || b.length < 8 || b.subarray(0, 5).toString() !== '%PDF-') throw new HttpError(400, 'فقط فایل PDF مجاز است.')
    fs.mkdirSync(config.uploadDir, { recursive: true })
    const name = `${crypto.randomBytes(16).toString('hex')}.pdf`
    fs.writeFileSync(path.join(config.uploadDir, name), b)
    ctx.status = 201
    return { url: `/uploads/${name}` }
  })
  r.routes[r.routes.length - 1].raw = 'doc'

  /* ---------- سفارش‌ها، پیام‌ها، نظرها ---------- */
  const withItems = async (orders) => {
    if (!orders.length) return []
    const items = await db.prepare(`SELECT * FROM order_items WHERE order_id IN (${orders.map(() => '?').join(',')}) ORDER BY id`).all(...orders.map((o) => o.id))
    return orders.map((o) => serializeOrder(o, items.filter((i) => i.order_id === o.id)))
  }
  r.get(A('/orders'), needAdmin, async ({ query }) => {
    const status = STATUSES.includes(query.status) ? query.status : null
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 200, 1), 2000)
    const q = String(query.q || '').trim().slice(0, 60)
    const where = [status && 'status = ?', q && "(code ILIKE ? ESCAPE '\\' OR name ILIKE ? ESCAPE '\\' OR phone ILIKE ? ESCAPE '\\')"].filter(Boolean)
    const like = `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`
    const rows = await db.prepare(`SELECT * FROM orders ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`).all(...(status ? [status] : []), ...(q ? [like, like, like] : []), limit)
    return withItems(rows)
  })
  r.patch(A('/orders/:id'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const status = v.obj(ctx.body).status
    if (!STATUSES.includes(status)) throw new HttpError(400, 'وضعیت نامعتبر است.', { status: `یکی از: ${STATUSES.join(', ')}` })
    const cur = await db.prepare('SELECT * FROM orders WHERE id = ?').get(id)
    if (!cur) throw new HttpError(404, 'سفارش پیدا نشد.')
    await tx(db, () => setOrderStatus(db, cur, status)) // لغو → برگشت موجودی عددی
    const o = await db.prepare('SELECT * FROM orders WHERE id = ?').get(id)
    if (cur.status !== status) fire(notifyOrderStatus({ db, config, providers }, o, status))
    return (await withItems([o]))[0]
  })
  // گزارش پیامک/ایمیل‌های ارسالی (با ارائه‌دهندهٔ فیک: فقط ثبت می‌شود)
  r.get(A('/notifications'), needAdmin, async () => db.prepare('SELECT id, kind, channel, recipient, subject, body, status, error, created_at AS "createdAt" FROM notifications ORDER BY id DESC LIMIT 200').all())
  r.get(A('/messages'), needAdmin, () => db.prepare('SELECT * FROM contact_messages ORDER BY id DESC LIMIT 200').all())
  r.patch(A('/messages/:id'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    if (!(await db.prepare('UPDATE contact_messages SET handled = ? WHERE id = ?').run(v.bool(v.obj(ctx.body).handled) ? 1 : 0, id)).changes) throw new HttpError(404, 'پیام پیدا نشد.')
    return db.prepare('SELECT * FROM contact_messages WHERE id = ?').get(id)
  })
  r.get(A('/reviews'), needAdmin, ({ query }) =>
    db.prepare(`SELECT r.*, p.name AS product, u.name AS "user" FROM reviews r JOIN products p ON p.id = r.product_id JOIN users u ON u.id = r.user_id ${query.pending === '1' ? 'WHERE r.approved = 0' : ''} ORDER BY r.id DESC LIMIT 200`).all())
  r.patch(A('/reviews/:id'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    if (!(await db.prepare('UPDATE reviews SET approved = ? WHERE id = ?').run(v.bool(v.obj(ctx.body).approved) ? 1 : 0, id)).changes) throw new HttpError(404, 'نظر پیدا نشد.')
    return db.prepare('SELECT * FROM reviews WHERE id = ?').get(id)
  })
  r.del(A('/reviews/:id'), needAdmin, async (ctx) => {
    if (!(await db.prepare('DELETE FROM reviews WHERE id = ?').run(v.int(ctx.params.id, 'id', { min: 1 }))).changes) throw new HttpError(404, 'نظر پیدا نشد.')
    ctx.status = 204
  })
  /* ---------- کد تخفیف ---------- */
  const serializeCoupon = (c) => ({ id: c.id, code: c.code, type: c.type, value: c.value, minTotal: c.min_total, maxUses: c.max_uses ?? undefined, used: c.used, expiresAt: c.expires_at ?? undefined, active: !!c.active })
  const parseCoupon = (b) => {
    v.obj(b)
    const code = normCode(b.code)
    if (!/^[A-Z0-9_-]{3,30}$/.test(code)) throw new HttpError(400, 'کد باید ۳ تا ۳۰ نویسه انگلیسی/عدد باشد.', { code: 'کد نامعتبر' })
    if (!['percent', 'fixed'].includes(b.type)) throw new HttpError(400, 'نوع تخفیف نامعتبر است.', { type: 'نامعتبر' })
    const value = v.int(b.value, 'value', { min: 1, max: b.type === 'percent' ? 100 : 1_000_000_000, label: 'مقدار تخفیف' })
    const exp = b.expiresAt ? new Date(b.expiresAt) : null
    if (exp && Number.isNaN(exp.getTime())) throw new HttpError(400, 'تاریخ انقضا نامعتبر است.', { expiresAt: 'نامعتبر' })
    return [code, b.type, value, b.minTotal == null || b.minTotal === '' ? 0 : v.int(b.minTotal, 'minTotal', { label: 'حداقل خرید' }), b.maxUses == null || b.maxUses === '' ? null : v.int(b.maxUses, 'maxUses', { min: 1, label: 'سقف استفاده' }), exp ? exp.toISOString() : null, b.active === undefined ? 1 : (v.bool(b.active) ? 1 : 0)]
  }
  const dupCoupon = (e) => { if (isUnique(e)) throw new HttpError(409, 'این کد قبلاً ثبت شده است.', { code: 'تکراری' }); throw e }
  r.get(A('/coupons'), needAdmin, async () => (await db.prepare('SELECT * FROM coupons ORDER BY id DESC').all()).map(serializeCoupon))
  r.post(A('/coupons'), needAdmin, async (ctx) => {
    try {
      const id = Number((await db.prepare('INSERT INTO coupons (code, type, value, min_total, max_uses, expires_at, active) VALUES (?, ?, ?, ?, ?, ?, ?)').run(...parseCoupon(ctx.body))).lastInsertRowid)
      ctx.status = 201
      return serializeCoupon(await db.prepare('SELECT * FROM coupons WHERE id = ?').get(id))
    } catch (e) { dupCoupon(e) }
  })
  r.put(A('/coupons/:id'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    try {
      if (!(await db.prepare('UPDATE coupons SET code=?, type=?, value=?, min_total=?, max_uses=?, expires_at=?, active=? WHERE id=?').run(...parseCoupon(ctx.body), id)).changes) throw new HttpError(404, 'کد تخفیف پیدا نشد.')
    } catch (e) { dupCoupon(e) }
    return serializeCoupon(await db.prepare('SELECT * FROM coupons WHERE id = ?').get(id))
  })
  r.del(A('/coupons/:id'), needAdmin, async (ctx) => {
    if (!(await db.prepare('DELETE FROM coupons WHERE id = ?').run(v.int(ctx.params.id, 'id', { min: 1 }))).changes) throw new HttpError(404, 'کد تخفیف پیدا نشد.')
    ctx.status = 204
  })

  /* ---------- تنظیمات سایت (نام، لوگو، تماس، متن‌ها) ---------- */
  r.get(A('/settings'), needAdmin, () => getSettings(db))
  r.put(A('/settings'), needAdmin, (ctx) => saveSettings(db, ctx.body))

  /* ---------- نرخ دلار ---------- */
  r.get(A('/rate'), needAdmin, () => getRate(db))
  r.put(A('/rate'), needAdmin, (ctx) => saveRateConfig(db, ctx.body, { userId: ctx.user.id }))
  r.post(A('/rate/refresh'), needAdmin, async () => { const out = await fetchRate(db); return { ...out, rate: await getRate(db) } })
  // پیش‌نمایش تغییر قیمت‌ها پیش از اعمال گروهی (فقط خواندن؛ هیچ چیزی نوشته نمی‌شود)
  r.get(A('/rate/preview'), needAdmin, (ctx) => previewRate(db, { value: ctx.query.value, step: ctx.query.step }))
  // تاریخچهٔ نرخ و قیمت + وضعیت بازگردانی هر رویداد
  r.get(A('/rate/history'), needAdmin, (ctx) => listRateHistory(db, { limit: ctx.query.limit }))
  r.get(A('/rate/history/:id'), needAdmin, (ctx) => getRateHistory(db, v.int(ctx.params.id, 'id', { min: 1 })))
  // بازگردانی منطقی: فقط آخرین رویداد، فقط ردیف‌هایی که از آن زمان دست نخورده‌اند، با قفل هم‌زمانی
  r.post(A('/rate/history/:id/rollback'), needAdmin, async (ctx) => rollbackRate(db, v.int(ctx.params.id, 'id', { min: 1 }), { userId: ctx.user.id }))

  /* ---------- اینستاگرام ---------- */
  r.get(A('/instagram'), needAdmin, () => getInstagram(db))
  r.put(A('/instagram'), needAdmin, (ctx) => saveInstagram(db, ctx.body))
  r.post(A('/instagram/refresh'), needAdmin, async () => { const out = await refreshInstagram(db); return { ...out, instagram: await getInstagram(db) } })

  /* ---------- کاربران ---------- */
  r.get(A('/users'), needAdmin, () => db.prepare('SELECT u.id, u.name, u.phone, u.role, u.created_at AS "createdAt", (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id) AS orders FROM users u ORDER BY u.id DESC LIMIT 500').all())
  // بازنشانی رمز (جایگزین «فراموشی رمز» تا زمان وجود پیامک): رمز موقت یک‌بار نمایش داده می‌شود.
  r.post(A('/users/:id/reset-password'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const pw = crypto.randomBytes(9).toString('base64url')
    if (!(await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(pw), id)).changes) throw new HttpError(404, 'کاربر پیدا نشد.')
    return { password: pw }
  })
  const stockCount = async () => {
    const th = (await getSettings(db)).lowStockThreshold
    if (!(th > 0)) return 0
    const simple = (await db.prepare('SELECT COUNT(*) n FROM products p WHERE p.stock IS NOT NULL AND p.stock > 0 AND p.stock <= ? AND NOT EXISTS (SELECT 1 FROM product_variants x WHERE x.product_id = p.id)').get(th)).n
    const vars = (await db.prepare('SELECT COUNT(*) n FROM product_variants WHERE stock IS NOT NULL AND stock > 0 AND stock <= ?').get(th)).n
    return simple + vars
  }
  const count = async (sql) => (await db.prepare(sql).get()).n
  r.get(A('/stats'), needAdmin, async () => {
    // هشدار مدیر دربارهٔ سلامت منبع نرخ (کارت ۴.۱۰): شکست پیاپی یا نرخِ قدیمی
    const rate = await getRate(db)
    return {
      products: await count('SELECT COUNT(*) n FROM products'),
      orders: await count('SELECT COUNT(*) n FROM orders'),
      pendingOrders: await count("SELECT COUNT(*) n FROM orders WHERE status = 'pending'"),
      unhandledMessages: await count('SELECT COUNT(*) n FROM contact_messages WHERE handled = 0'),
      pendingReviews: await count('SELECT COUNT(*) n FROM reviews WHERE approved = 0'),
      users: await count('SELECT COUNT(*) n FROM users'),
      // کالاهای کم‌موجودی/ناموجود (فقط کالاهایی که موجودی عددی دارند؛ مدل‌ها هم حساب می‌شوند)
      lowStock: await stockCount(),
      outOfStock: await count('SELECT COUNT(*) n FROM products WHERE in_stock = 0'),
      rateFailStreak: rate.failStreak,
      rateProblem: rate.failStreak >= 3
        ? `دریافت خودکار نرخ ${rate.failStreak} بار پیاپی ناموفق بوده است؛ آخرین نرخ موفق نگه داشته شده و قیمت‌ها ثابت مانده‌اند.`
        : rate.stale ? 'نرخ دلار بیش از حد مجاز به‌روز نشده است؛ قیمت‌ها با آخرین نرخ موفق نمایش داده می‌شوند.' : null,
    }
  })
  // گزارش فروش و سفارش‌ها برای داشبورد (کارت ۴.۱)؛ فقط مدیر. پارامترها: from و to (YYYY-MM-DD، به وقت تهران)
  r.get(A('/dashboard'), needAdmin, (ctx) => getDashboard(db, ctx.query))
  // گزارش موجودی و هشدار کمبود (کارت ۴.۲)؛ فقط مدیر. filter: all|low|out|untracked
  r.get(A('/inventory'), needAdmin, (ctx) => getInventory(db, ctx.query))
  // تاریخچه تغییرات موجودی (کارت ۴.۲)؛ فقط مدیر. productId برای دیدن تاریخچهٔ یک کالا
  r.get(A('/stock-movements'), needAdmin, (ctx) => getStockMovements(db, ctx.query))
}
