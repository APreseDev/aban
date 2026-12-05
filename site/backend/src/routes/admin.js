import { hashPassword } from '../auth.js'
import { HttpError } from '../http.js'
import { getDashboard, getInventory, getStockMovements } from '../reports.js'
import { v, normDigits } from '../validate.js'
import { tx, isUnique } from '../db.js'
import { normCode } from '../coupons.js'
import { setOrderStatus, setStockValue, logStockMove } from '../stock.js'
import { applyWarehouseDelta, clearLedgerKey, syncWarehouseLedger, listWarehouses, warehouseStock, createWarehouse, updateWarehouse, transferStock, listTransfers } from '../warehouses.js'
import { getSettings, saveSettings } from '../settings.js'
import { getInstagram, saveInstagram, refreshInstagram } from '../instagram.js'
import { getRate, saveRateConfig, fetchRate, calcPrice, previewRate, listRateHistory, getRateHistory, rollbackRate } from '../rate.js'
import { parseSpreadsheet, SheetError } from '../spreadsheet.js'
import { mapProductRows, PRODUCT_COLUMNS } from '../product-file.js'
import { xlsxOfRows } from '../xlsx.js'
import { PRODUCT_SELECT, variantsFor, serializeProduct, serializeOrder, serializeSlide, serializeBanner } from '../serialize.js'
import { can, canTransition, projectOrder, projectUser, maskContact, ROLES, FORBIDDEN } from '../permissions.js'
import { syncSpecs } from '../search.js'
import { fire, notifyOrderStatus } from '../notify.js'
import { sendCampaign, parseSendBody } from '../marketing.js'
import { broadcast, parseBroadcast } from '../push.js'
import * as wallet from '../wallet.js'
import * as tax from '../tax.js'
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
    // کارت ۴.۳: اگر «مدل‌ها» یا «مشخصات» در ورودی نبود (مثلاً ورود از CSV/اکسل که این ستون‌ها را ندارد)،
    // دادهٔ موجود نباید حذف شود — وگرنه ورود یک فایل ساده، محصول چندمدلی یا دارای مشخصه را خراب می‌کرد.
    const keepVariants = !Array.isArray(b.variants)
    const keepSpecs = !Array.isArray(b.specs)
    return {
      images, stock, description: v.optStr(b.description, 'description', { max: 5000, label: 'توضیحات' }), sku: v.optStr(b.sku, 'sku', { max: 60, label: 'کد محصول' }),
      name: v.str(b.name, 'name', { max: 160, label: 'نام' }),
      slug: v.slug(b.slug),
      categoryId: cat.id,
      brand: v.optStr(b.brand, 'brand', { max: 80 }),
      price, oldPrice, priceUsd, oldPriceUsd, inStock: hasVariants ? variants.some((x) => x.inStock) : stock !== null ? stock > 0 : (b.inStock === undefined ? true : v.bool(b.inStock)),
      priceLocked, profitPercent,
      short: v.optStr(b.short, 'short', { max: 500 }), specs, variants,
      keepVariants, keepSpecs,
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
      await clearLedgerKey(db, pid, id) // کارت ۴.۹ — ردیف دفتر انبار (بدون FK به مدل) باید دستی پاک شود
      await db.prepare('DELETE FROM product_variants WHERE id = ?').run(id)
    }
    for (const v of saved) {
      const b = before.get(v.id)
      // کارت ۴.۹ — دفتر انبارها هم‌زمان با موجودی مدل به‌روز می‌شود
      if (v.stock == null) await clearLedgerKey(db, pid, v.id)
      else await applyWarehouseDelta(db, { productId: pid, variantId: v.id, delta: Number(v.stock) - Number(b?.stock ?? 0), before: Number(b?.stock ?? 0) })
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
    if (p.stock != null) await applyWarehouseDelta(db, { productId: id, variantId: 0, delta: Number(p.stock), before: 0 }) // کارت ۴.۹
    await saveVariants(id, p.variants, by)
    await syncSpecs(db, id, p.specs)
    return id
  }
  const updateProduct = async (id, p, by = {}) => {
    const before = await db.prepare('SELECT stock, price, old_price, price_usd, price_locked, profit_percent FROM products WHERE id = ?').get(id)
    await db.prepare('UPDATE products SET slug=?, name=?, category_id=?, brand_id=?, price=?, old_price=?, price_usd=?, old_price_usd=?, in_stock=?, short=?, specs=?, image=?, is_mock=?, images=?, description=?, sku=?, stock=?, price_locked=?, profit_percent=? WHERE id=?')
      .run(p.slug, p.name, p.categoryId, await brandId(p.brand), p.price, p.oldPrice, p.priceUsd, p.oldPriceUsd, p.inStock ? 1 : 0, p.short, JSON.stringify(p.specs), p.image, p.isMock ? 1 : 0, JSON.stringify(p.images), p.description, p.sku, p.stock, !!p.priceLocked, p.profitPercent, id)
    await logStockMove(db, { productId: id, from: before.stock, to: p.stock, reason: 'manual', userId: by.userId ?? null, note: 'ویرایش محصول' })
    // کارت ۴.۹ — دفتر انبارها با موجودی جدید هم‌تراز می‌شود (خاموش‌شدن → پاک‌سازی ردیف‌ها)
    if (p.stock == null && before.stock != null) await clearLedgerKey(db, id, 0)
    else if (p.stock != null) await applyWarehouseDelta(db, { productId: id, variantId: 0, delta: Number(p.stock) - Number(before.stock ?? 0), before: Number(before.stock ?? 0) })
    // تاریخچه قیمت/قفل (کارت ۴.۱۰) — پیش از ذخیرهٔ مدل‌ها تا ترتیب شناسه‌ها درست بماند
    await logPriceMove({ entity: 'product', id, label: p.name, before, after: { price: p.price, old_price: p.oldPrice }, reason: 'manual', note: 'ویرایش محصول', priceUsd: p.priceUsd })
    if (!!before.price_locked !== !!p.priceLocked) await logPriceMove({ entity: 'product', id, label: p.name, before: { price: before.price, old_price: before.old_price }, after: { price: before.price, old_price: before.old_price }, reason: 'lock', note: p.priceLocked ? 'قفل قیمت دستی فعال شد' : 'قفل قیمت دستی برداشته شد', priceUsd: p.priceUsd })
    // ورود فایل (کارت ۴.۳): نبودِ ستون «مدل‌ها» یعنی دست نزن؛ مدل‌های موجود حذف نمی‌شوند
    if (!p.keepVariants) await saveVariants(id, p.variants, by)
    if (!p.keepSpecs) await syncSpecs(db, id, p.specs) // ورود فایل (کارت ۴.۳): مشخصات موجود پاک نمی‌شود
  }

  r.post(A('/products'), needAdmin, async (ctx) => {
    const p = await parseProduct(ctx.body)
    try {
      const id = await tx(db, () => insertProduct(p, { userId: ctx.user.id }))
      ctx.status = 201
      return await loadProduct(id)
    } catch (e) { uniqueGuard(e) }
  })

  // ورود گروهی محصولات (CSV/اکسل در پنل): بر اساس slug به‌روزرسانی یا ساخته می‌شود؛ خطای هر ردیف جداگانه گزارش می‌شود.
  // کارت ۴.۳: dryRun فقط «برنامه» را می‌سازد (پیش‌نمایش) و هیچ‌چیزی نمی‌نویسد؛ اعمال فقط با اجرای بدون dryRun.
  const planImportRow = async (i, row) => {
    const b = { ...v.obj(row) }
    const cat = String(b.category ?? '').trim()
    if (cat) {
      const found = await db.prepare('SELECT slug FROM categories WHERE slug = ? OR name = ?').get(cat, cat)
      if (found) b.category = found.slug
    }
    for (const k of ['price', 'oldPrice', 'stock', 'priceUsd', 'oldPriceUsd']) if (typeof b[k] === 'string') b[k] = b[k].replace(/[,٬،\s]/g, '')
    if (!b.slug) b.slug = String(b.name ?? '').trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '')
    if (typeof b.images === 'string') b.images = b.images.split('|').map((s) => s.trim()).filter(Boolean)
    // کارت ۴.۳ — «ستون غایب = دست نزن»: فیلدهایی که در ردیف نیستند از رکورد موجود پر می‌شوند.
    // وگرنه ورود یک ردیف جزئی (مثلاً فقط نام+قیمت) قفل قیمت، حاشیه سود، قیمت دلاری، موجودی و تصویر کالا را صفر می‌کرد.
    const ex = await db.prepare(`${PRODUCT_SELECT} WHERE p.slug = ?`).get(b.slug)
    if (ex) {
      const has = (k) => b[k] === undefined
      if (has('name')) b.name = ex.name
      if (has('category')) b.category = ex.category_slug
      if (has('price')) b.price = Number(ex.price)
      if (has('oldPrice')) b.oldPrice = ex.old_price == null ? null : Number(ex.old_price)
      if (has('priceUsd')) b.priceUsd = ex.price_usd == null ? null : Number(ex.price_usd)
      if (has('oldPriceUsd')) b.oldPriceUsd = ex.old_price_usd == null ? null : Number(ex.old_price_usd)
      if (has('stock')) b.stock = ex.stock == null ? null : Number(ex.stock)
      if (has('inStock')) b.inStock = !!ex.in_stock
      if (has('isMock')) b.isMock = !!ex.is_mock
      if (has('priceLocked')) b.priceLocked = !!ex.price_locked
      if (has('profitPercent')) b.profitPercent = Number(ex.profit_percent ?? 0)
      if (has('brand')) b.brand = ex.brand_name ?? ''
      if (has('short')) b.short = ex.short ?? ''
      if (has('description')) b.description = ex.description ?? ''
      if (has('sku')) b.sku = ex.sku ?? ''
      if (has('images')) { try { b.images = JSON.parse(ex.images || '[]') } catch { b.images = [] } }
      if (has('image') && ex.image) b.image = ex.image
    }
    const p = await parseProduct(b)
    return { row: i + 1, action: ex ? 'update' : 'create', slug: p.slug, name: p.name, id: ex?.id ?? null, p }
  }
  r.post(A('/products/import'), needAdmin, async (ctx) => {
    const rows = v.obj(ctx.body).rows
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 300) throw new HttpError(400, 'بین ۱ تا ۳۰۰ ردیف بفرستید.')
    const dryRun = ctx.body.dryRun === true
    const result = { created: 0, updated: 0, errors: [], ...(dryRun ? { items: [] } : {}) }
    for (const [i, row] of rows.entries()) {
      try {
        const plan = await planImportRow(i, row)
        if (dryRun) {
          if (plan.action === 'create') result.created++; else result.updated++
          result.items.push({ row: plan.row, action: plan.action, slug: plan.slug, name: plan.name })
        } else {
          await tx(db, async () => {
            if (plan.id) { await updateProduct(plan.id, plan.p, { userId: ctx.user.id }); result.updated++ } else { await insertProduct(plan.p, { userId: ctx.user.id }); result.created++ }
          })
        }
      } catch (e) {
        if (!(e instanceof HttpError)) throw e
        result.errors.push({ row: i + 1, error: e.message })
      }
    }
    return result
  })

  // خواندن فایل خام (xlsx یا csv) → ردیف‌های محصول با نگاشت سرستون‌ها. هر دو نوع فایل از همین مسیر می‌روند تا رفتارشان یکی باشد.
  r.post(A('/products/import/parse'), needAdmin, async (ctx) => {
    let raw
    try { raw = parseSpreadsheet(ctx.rawBody) } catch (e) { if (e instanceof SheetError) throw new HttpError(400, e.message); throw e }
    const mapped = mapProductRows(raw)
    if (!mapped.rows.length) throw new HttpError(400, 'در فایل هیچ ردیف داده‌ای پیدا نشد. ردیف اول باید عنوان ستون‌ها باشد.', { file: 'ردیف داده ندارد' })
    return { columns: mapped.columns, rows: mapped.rows }
  })
  r.routes[r.routes.length - 1].raw = true

  // خروجی اکسل واقعی (xlsx) همان ستون‌های CSV — کارت ۴.۳
  r.get(A('/products/export.xlsx'), needAdmin, async (ctx) => {
    const rows = await db.prepare(`${PRODUCT_SELECT} ORDER BY p.id`).all()
    const data = [PRODUCT_COLUMNS, ...rows.map((p) => {
      let images = []
      try { images = JSON.parse(p.images || '[]') } catch { /* تصویر خراب: ستون خالی */ }
      return [p.name, p.slug, p.category_slug, p.brand_name ?? '', Number(p.price), p.old_price == null ? '' : Number(p.old_price),
        p.price_usd == null ? '' : Number(p.price_usd), p.stock == null ? '' : Number(p.stock), p.sku ?? '', p.short ?? '', p.description ?? '',
        images.join('|'), p.in_stock ? '1' : '0', p.price_locked ? 'true' : 'false', Number(p.profit_percent ?? 0)]
    })]
    ctx.rawType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    ctx.rawResponse = xlsxOfRows(data, 'محصولات')
  })

  // ویرایش گروهی محصولات (کارت ۴.۳): دسته/برند/وضعیت + قیمت درصدی یا ثابت، با پیش‌نمایش dryRun.
  // قواعد قیمت (سازگار با کارت ۴.۱۰): قفل‌شده‌ها دست نمی‌خورند؛ «درصد» هم پایهٔ تومانی را هم پایهٔ دلاری را (با بازمحاسبه از نرخ و سود) جابه‌جا می‌کند؛
  // «مبلغ ثابت» روی کالای دلاری از فرمول برمی‌گردد (priceUsd = مبلغ ÷ (نرخ × (۱+سود)))؛ هر تغییر قیمت در price_history ثبت می‌شود.
  r.post(A('/products/bulk-edit'), needAdmin, async (ctx) => {
    const b = v.obj(ctx.body)
    const dryRun = b.dryRun === true
    if (!Array.isArray(b.ids) || b.ids.length < 1 || b.ids.length > 300) throw new HttpError(400, 'بین ۱ تا ۳۰۰ محصول را انتخاب کنید.', { ids: 'انتخاب لازم است' })
    const ids = [...new Set(b.ids.map((x, i) => v.int(x, `ids.${i}`, { min: 1, label: 'شناسه محصول' })))]
    const c = v.obj(b.changes)
    const changes = {}
    if (c.category !== undefined && c.category !== '') {
      const t = String(c.category).trim()
      const cat = await db.prepare('SELECT id FROM categories WHERE slug = ? OR name = ?').get(t, t)
      if (!cat) throw new HttpError(400, 'دسته‌بندی وجود ندارد.', { category: 'دسته‌بندی وجود ندارد.' })
      changes.categoryId = cat.id
    }
    if (c.brand !== undefined && c.brand !== '') changes.brand = v.str(c.brand, 'changes.brand', { max: 80, label: 'برند' })
    if (c.inStock !== undefined) changes.inStock = v.bool(c.inStock)
    if (c.priceMode !== undefined && c.priceMode !== '' && c.priceMode != null) {
      const mode = v.str(c.priceMode, 'changes.priceMode', { max: 10, label: 'حالت قیمت' })
      if (!['percent', 'fixed'].includes(mode)) throw new HttpError(400, 'حالت قیمت باید «درصد» یا «مبلغ ثابت» باشد.', { priceMode: 'نامعتبر' })
      if (c.priceValue === undefined || c.priceValue === '') throw new HttpError(400, 'مقدار تغییر قیمت را وارد کنید.', { priceValue: 'الزامی' })
      changes.priceMode = mode
      changes.priceValue = v.num(c.priceValue, 'changes.priceValue', { min: mode === 'percent' ? -90 : 0, max: mode === 'percent' ? 1000 : 1_000_000_000, label: 'مقدار قیمت' })
    }
    if (!Object.keys(changes).length) throw new HttpError(400, 'هیچ تغییری انتخاب نشده است.')

    const ph = ids.map(() => '?').join(',')
    const cols = 'id, name, category_id, brand_id, price, old_price, price_usd, old_price_usd, price_locked, profit_percent, in_stock, stock'
    // نرخ فقط برای ردیف‌های دلاری لازم است؛ اگر هیچ‌کدام دلاری نیستند نباید جلوی کار ایستاد
    let rate = null
    if (changes.priceMode) {
      const anyUsd = await db.prepare(`SELECT 1 x FROM products WHERE id IN (${ph}) AND price_usd IS NOT NULL LIMIT 1`).get(...ids)
      if (anyUsd) {
        rate = await getRate(db)
        if (!rate.value) throw new HttpError(400, 'ابتدا نرخ دلار را در بخش «نرخ دلار» ثبت کنید.')
      }
    }
    const round2 = (x) => Math.round(x * 100) / 100

    // برنامهٔ تغییر هر محصول (بدون نوشتن)؛ اجرا (یا پیش‌نمایش) در حلقهٔ جدا
    const planFor = async (row) => {
      const upd = {}, notes = []
      let brandIdVal
      if (changes.brand !== undefined) {
        const found = await db.prepare('SELECT id FROM brands WHERE name = ?').get(changes.brand)
        brandIdVal = dryRun ? (found?.id ?? 'NEW') : await brandId(changes.brand)
        if (row.brand_id !== brandIdVal) upd.brand_id = brandIdVal
      }
      if (changes.categoryId !== undefined && row.category_id !== changes.categoryId) upd.category_id = changes.categoryId
      if (changes.inStock !== undefined) {
        const hasVars = await db.prepare('SELECT 1 x FROM product_variants WHERE product_id = ? LIMIT 1').get(row.id)
        if (hasVars) notes.push('has_variants')
        else if (row.stock != null) notes.push('tracked_stock')
        else if ((row.in_stock ? 1 : 0) !== (changes.inStock ? 1 : 0)) upd.in_stock = changes.inStock ? 1 : 0
      }
      const variantPlans = []
      if (changes.priceMode) {
        if (row.price_locked) notes.push('locked')
        else if (changes.priceMode === 'percent') {
          const f = 1 + changes.priceValue / 100
          if (row.price_usd != null) {
            const newUsd = round2(row.price_usd * f)
            upd.price_usd = newUsd
            upd.price = calcPrice(newUsd, rate.value, rate.step, row.profit_percent || 0)
            if (row.old_price_usd != null) {
              const newOldUsd = round2(row.old_price_usd * f)
              upd.old_price_usd = newOldUsd
              upd.old_price = calcPrice(newOldUsd, rate.value, rate.step, row.profit_percent || 0)
            } else if (row.old_price != null) upd.old_price = Math.round(row.old_price * f)
          } else {
            upd.price = Math.round(row.price * f)
            if (row.old_price != null) upd.old_price = Math.round(row.old_price * f)
          }
          // مدل‌ها: با «درصد» هم‌راه محصول جابه‌جا می‌شوند (قفلِ مدل دست نمی‌خورد)
          const vs = await db.prepare('SELECT id, name, price, price_usd, price_locked, profit_percent FROM product_variants WHERE product_id = ? ORDER BY id').all(row.id)
          for (const vr of vs) {
            if (vr.price_locked) { notes.push('variant_locked'); continue }
            const vu = {}
            if (vr.price_usd != null) {
              const newUsd = round2(vr.price_usd * f)
              vu.price_usd = newUsd
              vu.price = calcPrice(newUsd, rate.value, rate.step, vr.profit_percent ?? row.profit_percent ?? 0)
            } else vu.price = Math.round(vr.price * f)
            if (vu.price !== vr.price || vu.price_usd !== vr.price_usd) variantPlans.push({ vr, vu })
          }
        } else { // fixed
          const finalPrice = changes.priceValue
          if (row.price_usd != null) {
            const margin = 1 + (row.profit_percent || 0) / 100
            const newUsd = round2(finalPrice / (rate.value * margin))
            upd.price_usd = newUsd
            upd.price = calcPrice(newUsd, rate.value, rate.step, row.profit_percent || 0)
          } else upd.price = finalPrice
          // قیمت قبلِ نامعتبر (کمتر از قیمت جدید) حذف می‌شود تا قاعدهٔ فرم حفظ شود
          const fp = upd.price
          if (row.old_price != null && row.old_price < fp) { upd.old_price = null; if (row.price_usd != null) upd.old_price_usd = null }
        }
      }
      const changed = Object.keys(upd).length > 0 || variantPlans.length > 0
      return { upd, notes, variantPlans, changed }
    }

    const items = []
    const stats = { found: 0, changed: 0, unchanged: 0, notFound: 0, priceChanged: 0, lockedSkipped: 0 }
    const execute = async (row, plan) => {
      if (Object.keys(plan.upd).length) {
        const keys = Object.keys(plan.upd)
        await db.prepare(`UPDATE products SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => plan.upd[k]), row.id)
        if (changes.priceMode && ('price' in plan.upd || 'old_price' in plan.upd || 'price_usd' in plan.upd || 'old_price_usd' in plan.upd)) {
          await logPriceMove({ entity: 'product', id: row.id, label: row.name, before: { price: row.price, old_price: row.old_price }, after: { price: 'price' in plan.upd ? plan.upd.price : row.price, old_price: 'old_price' in plan.upd ? plan.upd.old_price : row.old_price }, reason: 'manual', note: 'ویرایش گروهی قیمت', priceUsd: 'price_usd' in plan.upd ? plan.upd.price_usd : row.price_usd })
          stats.priceChanged++
        }
      }
      for (const vp of plan.variantPlans) {
        const keys = Object.keys(vp.vu)
        await db.prepare(`UPDATE product_variants SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => vp.vu[k]), vp.vr.id)
        await logPriceMove({ entity: 'variant', id: vp.vr.id, label: vp.vr.name, before: { price: vp.vr.price }, after: { price: vp.vu.price }, reason: 'manual', note: 'ویرایش گروهی قیمت', priceUsd: 'price_usd' in vp.vu ? vp.vu.price_usd : vp.vr.price_usd })
      }
    }

    const work = async () => {
      const rows = await db.prepare(`SELECT ${cols} FROM products WHERE id IN (${ph}) ORDER BY id${dryRun ? '' : ' FOR UPDATE'}`).all(...ids)
      const foundIds = new Set(rows.map((r) => r.id))
      for (const id of ids) if (!foundIds.has(id)) { stats.notFound++; items.push({ id, action: 'not_found', notes: [] }) }
      for (const row of rows) {
        stats.found++
        const plan = await planFor(row)
        if (changes.priceMode && plan.notes.includes('locked')) stats.lockedSkipped++
        if (!plan.changed) stats.unchanged++
        else { stats.changed++; if (!dryRun) await execute(row, plan) }
        items.push({
          id: row.id, name: row.name, action: plan.changed ? 'changed' : 'unchanged', notes: plan.notes,
          ...(changes.priceMode && !plan.notes.includes('locked') ? { priceBefore: Number(row.price), priceAfter: Number(plan.upd.price ?? row.price) } : {}),
        })
      }
    }
    if (dryRun) await work()
    else await tx(db, work)
    return { dryRun, total: ids.length, ...stats, items }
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

  // کارت ۵.۳ — وبلاگ و مقالات آموزشی (مهاجرت فقط افزودنی 012_articles)
  const ARTICLE_COLS = 'id, slug, title, excerpt, body, cover, category, author, seo_title AS "seoTitle", seo_description AS "seoDescription", active::boolean AS active, published_at AS "publishedAt", created_at AS "createdAt", updated_at AS "updatedAt"'
  const parseArticle = (b) => {
    const body = v.obj(b)
    let publishedAt = null
    if (body.publishedAt != null && body.publishedAt !== '') {
      publishedAt = new Date(body.publishedAt)
      if (Number.isNaN(publishedAt.getTime())) throw new HttpError(400, 'تاریخ انتشار نامعتبر است.', { publishedAt: 'تاریخ انتشار نامعتبر است.' })
    }
    return {
      slug: v.slug(body.slug, 'slug'),
      title: v.str(body.title, 'title', { min: 2, max: 160, label: 'عنوان' }),
      excerpt: v.optStr(body.excerpt, 'excerpt', { max: 500, label: 'خلاصه' }),
      body: v.optStr(body.body, 'body', { max: 100_000, label: 'متن مقاله' }),
      cover: v.optStr(body.cover, 'cover', { max: 500 }),
      category: v.optStr(body.category, 'category', { max: 80, label: 'دسته' }),
      author: v.optStr(body.author, 'author', { max: 80, label: 'نویسنده' }),
      seoTitle: v.optStr(body.seoTitle, 'seoTitle', { max: 160, label: 'عنوان سئو' }),
      seoDescription: v.optStr(body.seoDescription, 'seoDescription', { max: 300, label: 'توضیح سئو' }),
      active: v.bool(body.active) ? 1 : 0,
      publishedAt,
    }
  }
  r.get(A('/articles'), needAdmin, async ({ query }) => {
    const limit = Math.min(Math.max(Number.parseInt(query.limit, 10) || 50, 1), 100)
    const page = Math.max(Number.parseInt(query.page, 10) || 1, 1)
    const where = []
    const args = []
    if (String(query.q || '').trim()) {
      const q = '%' + String(query.q).trim().replace(/[\\%_]/g, (c) => '\\' + c) + '%'
      where.push('(title ILIKE ? OR slug ILIKE ?)'); args.push(q, q)
    }
    const w = where.length ? ` WHERE ${where.join(' AND ')}` : ''
    const total = (await db.prepare(`SELECT count(*) AS n FROM articles${w}`).get(...args)).n
    const items = await db.prepare(`SELECT id, slug, title, excerpt, cover, category, author, active::boolean AS active, published_at AS "publishedAt", updated_at AS "updatedAt" FROM articles${w} ORDER BY COALESCE(published_at, created_at) DESC, id DESC LIMIT ? OFFSET ?`).all(...args, limit, (page - 1) * limit)
    return { items, total, page }
  })
  r.post(A('/articles'), needAdmin, async (ctx) => {
    const a = parseArticle(ctx.body)
    let id
    try { id = Number((await db.prepare('INSERT INTO articles (slug, title, excerpt, body, cover, category, author, seo_title, seo_description, active, published_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(a.slug, a.title, a.excerpt, a.body, a.cover, a.category, a.author, a.seoTitle, a.seoDescription, a.active, a.publishedAt)).lastInsertRowid) }
    catch (e) { if (isUnique(e)) throw new HttpError(409, 'این نامک قبلاً استفاده شده است.', { slug: 'تکراری' }); throw e }
    ctx.status = 201
    return (await db.prepare(`SELECT ${ARTICLE_COLS} FROM articles WHERE id = ?`).get(id))
  })
  r.put(A('/articles/:id'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const a = parseArticle(ctx.body)
    const n = (await db.prepare('UPDATE articles SET slug=?, title=?, excerpt=?, body=?, cover=?, category=?, author=?, seo_title=?, seo_description=?, active=?, published_at=?, updated_at=now() WHERE id=?').run(a.slug, a.title, a.excerpt, a.body, a.cover, a.category, a.author, a.seoTitle, a.seoDescription, a.active, a.publishedAt, id)).changes
    if (!n) throw new HttpError(404, 'مقاله پیدا نشد.')
    return (await db.prepare(`SELECT ${ARTICLE_COLS} FROM articles WHERE id = ?`).get(id))
  })
  r.del(A('/articles/:id'), needAdmin, async (ctx) => {
    if (!(await db.prepare('DELETE FROM articles WHERE id = ?').run(v.int(ctx.params.id, 'id', { min: 1 }))).changes) throw new HttpError(404, 'مقاله پیدا نشد.')
    ctx.status = 204
  })

  // کارت ۶.۳ — کمپین و فروش ویژه. دستهٔ خالی = همهٔ کالاها؛ بازهٔ زمانی اختیاری.
  const CAMPAIGN_COLS = 'id, title, discount_percent AS "discountPercent", category_slug AS "categorySlug", starts_at AS "startsAt", ends_at AS "endsAt", active::boolean AS active, created_at AS "createdAt", updated_at AS "updatedAt"'
  const parseCampaign = async (b) => {
    const body = v.obj(b)
    const date = (key, label) => {
      if (body[key] == null || body[key] === '') return null
      const d = new Date(body[key])
      if (Number.isNaN(d.getTime())) throw new HttpError(400, `${label} نامعتبر است.`, { [key]: `${label} نامعتبر است.` })
      return d
    }
    const startsAt = date('startsAt', 'زمان شروع')
    const endsAt = date('endsAt', 'زمان پایان')
    if (startsAt && endsAt && endsAt <= startsAt) throw new HttpError(400, 'زمان پایان باید بعد از زمان شروع باشد.', { endsAt: 'زمان پایان باید بعد از زمان شروع باشد.' })
    const categorySlug = v.optStr(body.categorySlug, 'categorySlug', { max: 80 })
    if (categorySlug) {
      const cat = await db.prepare('SELECT id FROM categories WHERE slug = ?').get(categorySlug)
      if (!cat) throw new HttpError(400, 'دستهٔ انتخابی پیدا نشد.', { categorySlug: 'دستهٔ انتخابی پیدا نشد.' })
    }
    return {
      title: v.str(body.title, 'title', { min: 2, max: 120, label: 'عنوان' }),
      discountPercent: v.int(body.discountPercent, 'discountPercent', { min: 1, max: 90, label: 'درصد تخفیف' }),
      categorySlug: categorySlug || null,
      startsAt,
      endsAt,
      active: v.bool(body.active) ? 1 : 0,
    }
  }
  r.get(A('/campaigns'), needAdmin, async () => ({ items: await db.prepare(`SELECT ${CAMPAIGN_COLS} FROM campaigns ORDER BY active DESC, COALESCE(ends_at, 'infinity') ASC, id DESC`).all() }))
  r.post(A('/campaigns'), needAdmin, async (ctx) => {
    const c = await parseCampaign(ctx.body)
    const id = Number((await db.prepare('INSERT INTO campaigns (title, discount_percent, category_slug, starts_at, ends_at, active) VALUES (?, ?, ?, ?, ?, ?)').run(c.title, c.discountPercent, c.categorySlug, c.startsAt, c.endsAt, c.active)).lastInsertRowid)
    ctx.status = 201
    return (await db.prepare(`SELECT ${CAMPAIGN_COLS} FROM campaigns WHERE id = ?`).get(id))
  })
  r.put(A('/campaigns/:id'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const c = await parseCampaign(ctx.body)
    const n = (await db.prepare('UPDATE campaigns SET title=?, discount_percent=?, category_slug=?, starts_at=?, ends_at=?, active=?, updated_at=now() WHERE id=?').run(c.title, c.discountPercent, c.categorySlug, c.startsAt, c.endsAt, c.active, id)).changes
    if (!n) throw new HttpError(404, 'کمپین پیدا نشد.')
    return (await db.prepare(`SELECT ${CAMPAIGN_COLS} FROM campaigns WHERE id = ?`).get(id))
  })
  r.del(A('/campaigns/:id'), needAdmin, async (ctx) => {
    if (!(await db.prepare('DELETE FROM campaigns WHERE id = ?').run(v.int(ctx.params.id, 'id', { min: 1 }))).changes) throw new HttpError(404, 'کمپین پیدا نشد.')
    ctx.status = 204
  })

  // کارت ۶.۴ — پیامک/ایمیل تبلیغاتی: ارسال فقط با رضایت گیرنده و سوییچ تنظیمات؛ ثبت نتیجهٔ تک‌تک گیرنده‌ها
  r.get(A('/marketing/sends'), needAdmin, async () => ({
    items: await db.prepare(`SELECT id, subject, channels, audience, total, sent, failed, created_at AS "createdAt" FROM marketing_sends ORDER BY id DESC LIMIT 100`).all(),
  }))
  r.post(A('/marketing/sends'), needAdmin, async (ctx) => {
    const parsed = await parseSendBody(db, ctx.body)
    return sendCampaign({ db, config, providers }, { ...parsed, createdBy: ctx.user.id })
  })
  r.get(A('/marketing/sends/:id'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const send = await db.prepare(`SELECT id, subject, body, channels, audience, total, sent, failed, created_at AS "createdAt" FROM marketing_sends WHERE id = ?`).get(id)
    if (!send) throw new HttpError(404, 'ارسال پیدا نشد.')
    return { ...send, recipients: await db.prepare(`SELECT channel, recipient, subject, body, status, error, created_at AS "createdAt" FROM notifications WHERE kind = ? ORDER BY id DESC LIMIT 500`).all(`marketing-${id}`) }
  })

  // کارت ۶.۵ — اعلان وب: ارسال گروهی فقط به اشتراک‌های دارای اجازهٔ صریح
  r.post(A('/push/send'), needAdmin, async (ctx) => broadcast({ db, providers }, parseBroadcast(ctx.body)))

  // کارت ۶.۷ — کیف پول و کارت هدیه: مانده فقط از دفتر؛ اصلاح دستی همیشه با ردیف دفتر
  r.get(A('/users/:id/wallet'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const u = await db.prepare('SELECT id, phone, name FROM users WHERE id = ?').get(id)
    if (!u) throw new HttpError(404, 'کاربر پیدا نشد.')
    const balance = await wallet.balanceFor(db, id)
    const transactions = await db.prepare(`SELECT id, order_id AS "orderId", delta, reason, note, code, created_at AS "createdAt" FROM wallet_transactions WHERE user_id = ? ORDER BY id DESC LIMIT 200`).all(id)
    return { user: u, balance, transactions }
  })
  r.post(A('/users/:id/wallet'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const b = v.obj(ctx.body)
    const delta = v.int(b.delta, 'delta', { min: -1_000_000_000, max: 1_000_000_000, label: 'مبلغ تغییر' })
    const note = v.optStr(b.note, 'note', { max: 300, label: 'یادداشت' })
    if (!(await db.prepare('SELECT 1 AS x FROM users WHERE id = ?').get(id))) throw new HttpError(404, 'کاربر پیدا نشد.')
    const balance = await wallet.adminAdjust(db, id, delta, note)
    return { ok: true, balance }
  })
  r.get(A('/gift-cards'), needAdmin, async () => ({
    items: await db.prepare(`SELECT id, code, amount, expires_at AS "expiresAt", redeemed_by AS "redeemedBy", redeemed_at AS "redeemedAt", created_at AS "createdAt" FROM gift_cards ORDER BY id DESC LIMIT 200`).all(),
  }))
  r.post(A('/gift-cards'), needAdmin, async (ctx) => {
    const b = v.obj(ctx.body)
    const amount = v.int(b.amount, 'amount', { min: 10_000, max: 100_000_000, label: 'مبلغ کارت' })
    const count = v.int(b.count ?? 1, 'count', { min: 1, max: 100, label: 'تعداد' })
    let expiresAt = null
    if (b.expiresAt != null && b.expiresAt !== '') {
      expiresAt = new Date(b.expiresAt)
      if (Number.isNaN(expiresAt.getTime())) throw new HttpError(400, 'تاریخ انقضا نامعتبر است.', { expiresAt: 'تاریخ انقضا نامعتبر است.' })
    }
    const codes = await wallet.generateGiftCards(db, { amount, count, expiresAt })
    ctx.status = 201
    return { codes, amount, count }
  })
  r.del(A('/gift-cards/:id'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    // فقط کارتِ استفاده‌نشده قابل حذف است؛ کارت استفاده‌شده سابقهٔ مالی دارد
    const n = (await db.prepare('DELETE FROM gift_cards WHERE id = ? AND redeemed_by IS NULL').run(id)).changes
    if (!n) throw new HttpError(404, 'کارت هدیهٔ استفاده‌نشده‌ای با این شناسه پیدا نشد.')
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
  // پاسخ سفارش‌ها بر اساس نقش پروژه می‌شود: بدون «pii.customer» تلفن ماسک و نشانی/کدپستی/یادداشت حذف می‌شود.
  const withItems = async (orders, user) => {
    if (!orders.length) return []
    const items = await db.prepare(`SELECT * FROM order_items WHERE order_id IN (${orders.map(() => '?').join(',')}) ORDER BY id`).all(...orders.map((o) => o.id))
    return orders.map((o) => projectOrder(serializeOrder(o, items.filter((i) => i.order_id === o.id)), user))
  }
  r.get(A('/orders'), needAdmin, async (ctx) => {
    const { query } = ctx
    const status = STATUSES.includes(query.status) ? query.status : null
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 200, 1), 2000)
    const q = String(query.q || '').trim().slice(0, 60)
    const where = [status && 'status = ?', q && "(code ILIKE ? ESCAPE '\\' OR name ILIKE ? ESCAPE '\\' OR phone ILIKE ? ESCAPE '\\')"].filter(Boolean)
    const like = `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`
    const rows = await db.prepare(`SELECT * FROM orders ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`).all(...(status ? [status] : []), ...(q ? [like, like, like] : []), limit)
    return withItems(rows, ctx.user)
  })
  // کارت ۴.۸ — «کد رهگیری مرسوله» هم در همین مسیر ثبت می‌شود (بدون مسیر/مجوز جدید: order.status).
  const TRACK_RE = /^[A-Za-z0-9-]{4,40}$/
  r.patch(A('/orders/:id'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const body = v.obj(ctx.body)
    const status = body.status
    const hasTracking = Object.prototype.hasOwnProperty.call(body, 'trackingCode')
    if (status == null && !hasTracking) throw new HttpError(400, 'چیزی برای تغییر ارسال نشده است.', { status: 'وضعیت یا کد رهگیری لازم است' })
    if (status != null && !STATUSES.includes(status)) throw new HttpError(400, 'وضعیت نامعتبر است.', { status: `یکی از: ${STATUSES.join(', ')}` })
    const cur = await db.prepare('SELECT * FROM orders WHERE id = ?').get(id)
    if (!cur) throw new HttpError(404, 'سفارش پیدا نشد.')
    const notes = []
    if (status != null) {
      // ماتریس نقش‌ها (کارت ۴.۴): تأیید = فروش؛ ارسال = انبار؛ «تحویل» فقط مدیر کل؛ لغو = مدیر کل یا مالی (فقط سفارشِ پرداخت‌شده).
      if (!canTransition(ctx.user.staff_role, cur.status, status, cur.payment_status === 'paid')) throw new HttpError(403, FORBIDDEN)
      await tx(db, () => setOrderStatus(db, cur, status)) // لغو → برگشت موجودی عددی؛ payment_status دست نمی‌خورد
      notes.push(`وضعیت سفارش ${cur.code}: ${cur.status} → ${status}`)
    }
    if (hasTracking) {
      const code = String(body.trackingCode ?? '').trim()
      if (code && !TRACK_RE.test(code)) throw new HttpError(400, 'کد رهگیری نامعتبر است.', { trackingCode: '۴ تا ۴۰ نویسه؛ فقط حروف انگلیسی، عدد و خط تیره' })
      // کد رهگیری فقط برای مرسولهٔ ارسال‌شده معنا دارد؛ ثبتِ زودتر از ارسال، رهگیریِ دروغین می‌سازد.
      if (code && !['shipped', 'delivered'].includes(status ?? cur.status)) throw new HttpError(409, 'کد رهگیری فقط برای سفارشِ ارسال‌شده قابل ثبت است.', { status: 'سفارش باید ابتدا «ارسال شده» شود' })
      await db.prepare('UPDATE orders SET tracking_code = ?, tracking_provider = ? WHERE id = ?')
        .run(code, code ? (cur.tracking_provider || providers?.shipping?.name || '') : '', id)
      notes.push(`کد رهگیری ${cur.code}: ${code || 'حذف شد'}`)
    }
    // ثبت تغییرات (۴.۵): فقط کد سفارش و گذار وضعیت/کد رهگیری — بدون تلفن/نشانیِ مشتری.
    ctx.audit = { entity: 'order', entityId: id, summary: notes.join('؛ ') }
    const o = await db.prepare('SELECT * FROM orders WHERE id = ?').get(id)
    if (status != null && cur.status !== status) fire(notifyOrderStatus({ db, config, providers }, o, status))
    // کارت ۷.۶ — با نخستین تحویل، صورتحساب الکترونیکی به صف می‌رود (فقط با JOBS_QUEUE=1 و ارائه‌دهندهٔ فعال ارسال می‌شود)
    if (status === 'delivered' && cur.status !== 'delivered' && config.jobsQueue) await tax.enqueueInvoiceForOrder(db, { id })
    return (await withItems([o], ctx.user))[0]
  })
  // گزارش پیامک/ایمیل‌های ارسالی (با ارائه‌دهندهٔ فیک: فقط ثبت می‌شود)؛ گیرنده برای نقش‌های بدون PII ماسک می‌شود
  r.get(A('/notifications'), needAdmin, async (ctx) => (await db.prepare('SELECT id, kind, channel, recipient, subject, body, status, error, created_at AS "createdAt" FROM notifications ORDER BY id DESC LIMIT 200').all())
    .map((n) => (can(ctx.user, 'pii.customer') ? n : { ...n, recipient: maskContact(n.recipient) })))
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
  // فهرست کاربران طبق نقش پروژه می‌شود (پشتیبانی فقط نام + تلفن؛ فروش بدون نقشِ دیگران؛ مدیر کل همه‌چیز)
  r.get(A('/users'), needAdmin, async (ctx) => {
    const rows = await db.prepare('SELECT u.id, u.name, u.phone, u.role, u.staff_role AS "staffRole", u.created_at AS "createdAt", (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id) AS orders FROM users u ORDER BY u.id DESC LIMIT 500').all()
    return rows.map((u) => projectUser(u, ctx.user))
  })
  // بازنشانی رمز (جایگزین «فراموشی رمز» تا زمان وجود پیامک): رمز موقت یک‌بار نمایش داده می‌شود.
  r.post(A('/users/:id/reset-password'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const pw = crypto.randomBytes(9).toString('base64url')
    if (!(await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(pw), id)).changes) throw new HttpError(404, 'کاربر پیدا نشد.')
    ctx.audit = { entity: 'user', entityId: id, summary: `بازنشانی رمز کاربر #${id} (رمز موقت صادر شد)` }
    return { password: pw }
  })
  // مدیریت دسترسی (تکمیل کارت ۴.۴): تغییر نقش کارکنانی/ارتقای کاربر به مدیر — فقط مدیر کل.
  // هر دو ستون در یک UPDATE نوشته می‌شود تا CHECK دوطرفه همیشه برقرار بماند؛ نقشِ ناشناخته 400،
  // تنزلِ خود و تنزلِ آخرین مدیر کل مسدود است. اعمالِ مجوزها بلافاصله است چون role در هر درخواست از دیتابیس خوانده می‌شود.
  r.patch(A('/users/:id/role'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const b = v.obj(ctx.body)
    const u = await db.prepare('SELECT id, role, staff_role FROM users WHERE id = ?').get(id)
    if (!u) throw new HttpError(404, 'کاربر پیدا نشد.')
    const newRole = b.role === undefined ? u.role : b.role
    if (!['admin', 'customer'].includes(newRole)) throw new HttpError(400, 'نقش نامعتبر است.', { role: 'admin یا customer' })
    const newStaff = 'staffRole' in b ? b.staffRole : u.staff_role
    if (newRole === 'admin') {
      if (!ROLES.includes(newStaff)) throw new HttpError(400, 'برای نقشِ مدیر باید یکی از نقش‌های کارکنانی انتخاب شود.', { staffRole: ROLES.join('، ') })
    } else if (newStaff != null && newStaff !== '') {
      throw new HttpError(400, 'مشتریِ عادی نمی‌تواند نقشِ کارکنانی داشته باشد.', { staffRole: 'خالی' })
    }
    if (ctx.user.id === u.id && (newRole !== u.role || (newRole === 'admin' && newStaff !== u.staff_role))) {
      throw new HttpError(400, 'نمی‌توانید نقشِ خودتان را تغییر دهید.')
    }
    if (u.role === 'admin' && u.staff_role === 'super_admin' && (newRole !== 'admin' || newStaff !== 'super_admin')) {
      const left = (await db.prepare("SELECT COUNT(*) n FROM users WHERE role = 'admin' AND staff_role = 'super_admin' AND id <> ?").get(u.id)).n
      if (Number(left.n) === 0) throw new HttpError(409, 'آخرین «مدیر کل» را نمی‌توان تنزل داد؛ ابتدا مدیر کل دیگری بسازید.')
    }
    await db.prepare('UPDATE users SET role = ?, staff_role = ? WHERE id = ?').run(newRole, newRole === 'admin' ? newStaff : null, id)
    ctx.audit = { entity: 'user', entityId: id, summary: `نقش کاربر #${id}: ${u.role === 'admin' ? u.staff_role : 'مشتری'} → ${newRole === 'admin' ? newStaff : 'مشتری'}` }
    return db.prepare('SELECT id, name, phone, role, staff_role AS "staffRole" FROM users WHERE id = ?').get(id)
  })
  // تاریخچهٔ تغییرات (کارت ۴.۵): جست‌وجو بر اساس متن/موجودیت/کاربر/بازهٔ زمانی؛ فقط مدیر کل.
  // ردیف‌ها عمداً PII ندارند (بدنهٔ درخواست ذخیره نشده است)؛ actor متنی برای کاربرِ حذف‌شده هم می‌ماند.
  r.get(A('/audit'), needAdmin, async (ctx) => {
    const { query } = ctx
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 100, 1), 300)
    const where = [], args = []
    const q = String(query.q || '').trim().slice(0, 80)
    if (q) { const like = `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`; where.push(`(summary ILIKE ? ESCAPE '\\' OR path ILIKE ? ESCAPE '\\' OR actor ILIKE ? ESCAPE '\\')`); args.push(like, like, like) }
    if (query.entity) { where.push('entity = ?'); args.push(v.str(query.entity, 'entity', { max: 40 })) }
    if (query.user) { where.push('user_id = ?'); args.push(v.int(query.user, 'user', { min: 1 })) }
    const day = /^\d{4}-\d{2}-\d{2}$/
    if (typeof query.from === 'string' && day.test(query.from)) { where.push('created_at >= ?'); args.push(`${query.from}T00:00:00+03:30`) }
    if (typeof query.to === 'string' && day.test(query.to)) { const d = new Date(`${query.to}T00:00:00+03:30`); d.setUTCDate(d.getUTCDate() + 1); where.push('created_at < ?'); args.push(d.toISOString()) }
    return db.prepare(`SELECT id, created_at AS "createdAt", user_id AS "userId", actor, method, path, entity, entity_id AS "entityId", summary
      FROM audit_log ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`).all(...args, limit)
  })
  // پایش خطا (کارت ۷.۴): خطاهای ثبت‌شده (بدون PII — خودِ بدنهٔ درخواست هرگز ذخیره نشده). «بستن» فقط علامت resolved می‌زند.
  r.get(A('/errors'), needAdmin, async (ctx) => {
    const { query } = ctx
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 100, 1), 300)
    const where = [], args = []
    if (query.resolved === '1') where.push('resolved = 1')
    else if (query.resolved !== 'all') where.push('resolved = 0')
    if (query.scope) { where.push('scope = ?'); args.push(v.str(query.scope, 'scope', { max: 60 })) }
    return db.prepare(`SELECT id, level, scope, message, method, path, ip, user_id AS "userId", resolved,
        created_at AS "createdAt"
      FROM error_log ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`).all(...args, limit)
  })
  r.post(A('/errors/:id/resolve'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1, label: 'شناسهٔ خطا' })
    const row = await db.prepare('UPDATE error_log SET resolved = 1 WHERE id = ? RETURNING id').get(id)
    if (!row) throw new HttpError(404, 'خطا پیدا نشد.')
    ctx.audit = { entity: 'error', entityId: id, summary: `بستن خطای ثبت‌شده #${id}` }
    return { ok: true }
  })
  // کارت ۷.۶ — وضعیت صورتحساب‌های الکترونیکی (سامانهٔ مؤدیان): نتیجهٔ ارسال/خطا، بدون payload
  r.get(A('/tax-invoices'), needAdmin, async (ctx) => {
    const limit = Math.min(Math.max(parseInt(ctx.query.limit, 10) || 100, 1), 300)
    return db.prepare(`SELECT t.id, t.order_id AS "orderId", o.code AS "orderCode", t.status, t.attempts, t.receipt,
        t.last_error AS "lastError", t.created_at AS "createdAt", t.updated_at AS "updatedAt"
      FROM tax_invoices t LEFT JOIN orders o ON o.id = t.order_id ORDER BY t.id DESC LIMIT ?`).all(limit)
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

  /* ---------- انبارها (کارت ۴.۹ — چند انبار) ---------- */
  // فهرست انبارها با جمع موجودی؛ دفتر انبار قبل از نمایش با موجودیِ کل هم‌تراز می‌شود.
  r.get(A('/warehouses'), needAdmin, () => listWarehouses(db))
  // ایجاد انبار (بدون حذف؛ فقط غیرفعال‌کردن — دادهٔ موجودی هرگز از بین نمی‌رود)
  r.post(A('/warehouses'), needAdmin, async (ctx) => {
    const b = v.obj(ctx.body)
    const name = v.str(b.name, 'name', { min: 2, max: 80, label: 'نام انبار' })
    const address = v.optStr(b.address, 'address', { max: 200, label: 'نشانی' }) || ''
    const sort = b.sort == null || b.sort === '' ? 0 : v.int(b.sort, 'sort', { min: 0, max: 9999, label: 'ترتیب' })
    const w = await tx(db, () => createWarehouse(db, { name, address, sort }))
    ctx.status = 201
    ctx.audit = { entity: 'warehouse', entityId: w.id, summary: `ایجاد انبار «${w.name}»` }
    return w
  })
  r.patch(A('/warehouses/:id'), needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const b = v.obj(ctx.body)
    const patch = {}
    if ('name' in b) patch.name = v.str(b.name, 'name', { min: 2, max: 80, label: 'نام انبار' })
    if ('address' in b) patch.address = v.optStr(b.address, 'address', { max: 200, label: 'نشانی' }) ?? ''
    if ('sort' in b) patch.sort = v.int(b.sort, 'sort', { min: 0, max: 9999, label: 'ترتیب' })
    if ('active' in b) patch.active = v.bool(b.active)
    if ('isDefault' in b) patch.isDefault = v.bool(b.isDefault)
    if (!Object.keys(patch).length) throw new HttpError(400, 'چیزی برای تغییر ارسال نشده است.', { name: 'حداقل یک فیلد بفرستید' })
    const w = await tx(db, () => updateWarehouse(db, id, patch))
    ctx.audit = { entity: 'warehouse', entityId: id, summary: `ویرایش انبار «${w.name}»` }
    return w
  })
  // موجودی هر انبار (q = جست‌وجوی نام/کد کالا)
  r.get(A('/warehouses/:id/stock'), needAdmin, (ctx) =>
    warehouseStock(db, v.int(ctx.params.id, 'id', { min: 1 }), String(ctx.query.q || '').trim().slice(0, 60)))
  // جابه‌جایی موجودی بین دو انبار (جمع کل تغییر نمی‌کند؛ رویداد ثبت می‌شود)
  r.post(A('/warehouses/transfers'), needAdmin, async (ctx) => {
    const b = v.obj(ctx.body)
    const fromId = v.int(b.fromId, 'fromId', { min: 1, label: 'انبار مبدأ' })
    const toId = v.int(b.toId, 'toId', { min: 1, label: 'انبار مقصد' })
    const productId = v.int(b.productId, 'productId', { min: 1, label: 'کالا' })
    const variantId = b.variantId == null || b.variantId === '' ? 0 : v.int(b.variantId, 'variantId', { min: 0, label: 'مدل' })
    const qty = v.int(b.qty, 'qty', { min: 1, max: 1_000_000, label: 'تعداد' })
    const note = v.optStr(b.note, 'note', { max: 200, label: 'توضیح' }) || ''
    const out = await tx(db, () => transferStock(db, { fromId, toId, productId, variantId, qty, note, userId: ctx.user.id }))
    ctx.audit = { entity: 'warehouse', entityId: toId, summary: `جابه‌جایی ${qty} عدد «${out.product}${out.variantName ? ` — ${out.variantName}` : ''}»: ${out.from.name} ← ${out.to.name}` }
    return out
  })
  // رویدادهای جابه‌جایی
  r.get(A('/warehouses/transfers'), needAdmin, (ctx) => listTransfers(db, {
    productId: ctx.query.productId == null || ctx.query.productId === '' ? null : v.int(ctx.query.productId, 'productId', { min: 1 }),
    limit: ctx.query.limit,
  }))
}
