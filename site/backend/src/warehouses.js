// کارت ۴.۹ — «مدیریت چند انبار»: تعریف انبار، موجودی هر انبار، جابه‌جایی و رویداد آن، و قواعد تخصیص.
//
// اصل سازگاری (شرط پایان کارت): «موجودی کل» همچنان products.stock / product_variants.stock است
// (فروشگاه، سفارش، گزارش‌ها و تست‌های قبلی دست‌نخورده می‌مانند) و warehouse_stock فقط «دفتر»
// تفکیکی همان موجودی است؛ بنابراین همیشه باید برقرار باشد:
//     products.stock  ==  SUM(warehouse_stock.qty برای همان محصول/مدل)
// این برابری با سه جا نگه داشته می‌شود:
//   ۱) هر تغییر موجودی (adjustStock / setStockValue) همان لحظه در دفتر هم اعمال می‌شود (داخل همان tx)
//   ۲) syncWarehouseLedger دادهٔ قدیمی/seed را ترمیم می‌کند (موقع راه‌اندازی و خواندن فهرست انبارها)
//   ۳) خودِ توابع قبل از اعمال، دفترِ همان کلید را با مقدار مرجع هم‌تراز می‌کنند (ensureLedgerKey)
//
// قواعد تخصیص:
//   • افزایش موجودی → در «انبار پیش‌فرض» ثبت می‌شود.
//   • کاهش موجودی (سفارش/برگشت/ویرایش) → به‌ترتیب sort انبارها (پیش‌فرض معمولاً اول) مصرف می‌شود؛
//     بنابراین اگر کالایی فقط در انبار دیگری باشد، همان‌جا کم می‌شود و موجودی کل عوض نمی‌شود.
//   • جابه‌جایی بین دو انبار فقط دفتر را جابه‌جا می‌کند، هرگز موجودی کل را.
import { HttpError } from './http.js'

export const W_COLS = 'id, slug, name, address, active, is_default, sort'

const serialize = (w) => ({
  id: w.id, slug: w.slug, name: w.name, address: w.address || '',
  active: !!w.active, isDefault: !!w.is_default, sort: w.sort ?? 0,
  totalQty: w.total_qty == null ? 0 : Number(w.total_qty), productCount: w.product_count == null ? 0 : Number(w.product_count),
})

/** انبار پیش‌فرض (برای افزایش موجودی و جبران ناهماهنگی)؛ نبودِ هر انباری جبران می‌شود. */
export async function defaultWarehouse(db) {
  const w = await db.prepare('SELECT * FROM warehouses WHERE is_default = 1 AND active = 1 LIMIT 1').get()
    || await db.prepare('SELECT * FROM warehouses WHERE active = 1 ORDER BY sort, id LIMIT 1').get()
    || await db.prepare('SELECT * FROM warehouses ORDER BY sort, id LIMIT 1').get()
  if (w) return w
  const ins = await db.prepare("INSERT INTO warehouses (slug, name, active, is_default) VALUES ('main', 'انبار مرکزی', 1, 1) RETURNING id").get()
  return await db.prepare('SELECT * FROM warehouses WHERE id = ?').get(Number(ins.id))
}

/** ردیف‌های دفترِ یک کالا/مدل، قفل‌شده و به‌ترتیب انبار (برای مصرف ترتیبی). */
const rowsOf = (db, productId, variantId) =>
  db.prepare(`SELECT ws.warehouse_id, ws.qty, w.sort, w.name FROM warehouse_stock ws
    JOIN warehouses w ON w.id = ws.warehouse_id
    WHERE ws.product_id = ? AND ws.variant_id = ? ORDER BY w.sort, ws.warehouse_id FOR UPDATE`).all(productId, variantId)

const sumOf = (rows) => rows.reduce((s, r) => s + Number(r.qty), 0)

const putQty = (db, warehouseId, productId, variantId, qty) =>
  db.prepare(`INSERT INTO warehouse_stock (warehouse_id, product_id, variant_id, qty) VALUES (?, ?, ?, ?)
    ON CONFLICT (warehouse_id, product_id, variant_id) DO UPDATE SET qty = EXCLUDED.qty, updated_at = now()`)
    .run(warehouseId, productId, variantId, qty)

/**
 * هم‌ترازی دفترِ یک کالا/مدل با موجودیِ مرجع (`before`).
 * ناهماهنگی فقط وقتی رخ می‌دهد که داده بیرون از مسیرهای عادی ساخته شده باشد (مثلاً seed)؛
 * در آن صورت کسری/اضافی در انبار پیش‌فرض جبران می‌شود تا این برابری همیشه برقرار باشد.
 */
export async function ensureLedgerKey(db, productId, variantId = 0, before = 0) {
  const rows = await rowsOf(db, productId, variantId)
  const diff = Number(before ?? 0) - sumOf(rows)
  if (!diff) return
  if (diff > 0) {
    const w = await defaultWarehouse(db)
    const own = rows.find((r) => Number(r.warehouse_id) === w.id)
    await putQty(db, w.id, productId, variantId, Number(own?.qty ?? 0) + diff)
    return
  }
  // اضافیِ دفتر → از پُرترین انبارها کم می‌شود (هرگز منفی نمی‌شود چون before مرجع است)
  let need = -diff
  for (const r of [...rows].sort((a, b) => Number(b.qty) - Number(a.qty))) {
    if (!need) break
    const take = Math.min(need, Number(r.qty))
    if (take > 0) { await putQty(db, r.warehouse_id, productId, variantId, Number(r.qty) - take); need -= take }
  }
  if (need > 0) { const w = await defaultWarehouse(db); await putQty(db, w.id, productId, variantId, need) }
}

/**
 * اعمالِ تغییر موجودی روی دفتر (داخل tx). `before` مقدارِ موجودیِ کل پیش از تغییر است تا
 * دفتر (اگر ناقص بود) هم‌تراز شود؛ بعد `delta` اعمال می‌شود. هرگز موجودی کل را عوض نمی‌کند.
 */
export async function applyWarehouseDelta(db, { productId, variantId = 0, delta = 0, before = 0 } = {}) {
  await ensureLedgerKey(db, productId, variantId, before)
  if (!delta) return
  if (delta > 0) {
    const w = await defaultWarehouse(db)
    const own = (await rowsOf(db, productId, variantId)).find((r) => Number(r.warehouse_id) === w.id)
    await putQty(db, w.id, productId, variantId, Number(own?.qty ?? 0) + delta)
    return
  }
  let need = -delta
  for (const r of await rowsOf(db, productId, variantId)) {
    if (!need) break
    const take = Math.min(need, Number(r.qty))
    if (take > 0) { await putQty(db, r.warehouse_id, productId, variantId, Number(r.qty) - take); need -= take }
  }
  // غیرممکن است وقتی before درست باشد (before + delta ≥ 0 تضمین شده)؛ با این حال سفارش را نمی‌شکنیم.
  if (need > 0) throw new HttpError(409, 'موجودی دفتر انبار کافی نیست؛ با پشتیبانی تماس بگیرید.')
}

/** پاک‌سازی دفترِ یک کلید وقتی پیگیری عددی محصول/مدل خاموش می‌شود (stock = null). */
export async function clearLedgerKey(db, productId, variantId = 0) {
  await db.prepare('DELETE FROM warehouse_stock WHERE product_id = ? AND variant_id = ?').run(productId, variantId)
}

/**
 * آیا دفتر با موجودی مرجع ناسازگار است؟ یک کوئری تجمیعی (نه یک‌به‌یک) تا فراخوانیِ مکرر صفحه‌ها
 * در فروشگاه بزرگ هم ارزان باشد. ردیفِ یتیم (کالا/مدلِ خاموش یا حذف‌شده) هم ناسازگاری است.
 */
async function ledgerNeedsRepair(db) {
  const bad = await db.prepare(`SELECT 1 AS x FROM (
      SELECT p.id FROM products p
      LEFT JOIN warehouse_stock ws ON ws.product_id = p.id AND ws.variant_id = 0
      WHERE p.stock IS NOT NULL
      GROUP BY p.id, p.stock HAVING p.stock <> COALESCE(SUM(ws.qty), 0)
      UNION ALL
      SELECT v.id FROM product_variants v
      LEFT JOIN warehouse_stock ws ON ws.product_id = v.product_id AND ws.variant_id = v.id
      WHERE v.stock IS NOT NULL
      GROUP BY v.id, v.stock HAVING v.stock <> COALESCE(SUM(ws.qty), 0)
      UNION ALL
      SELECT ws.product_id FROM warehouse_stock ws
      JOIN products p ON p.id = ws.product_id
      WHERE ws.variant_id = 0 AND p.stock IS NULL
      UNION ALL
      SELECT ws.product_id FROM warehouse_stock ws
      LEFT JOIN product_variants v ON v.id = ws.variant_id AND v.product_id = ws.product_id
      WHERE ws.variant_id <> 0 AND (v.id IS NULL OR v.stock IS NULL)
    ) bad LIMIT 1`).get()
  return !!bad
}

/** ترمیم کل دفتر با موجودیِ مرجع (موقع راه‌اندازی و پیش از نمایش فهرست انبارها). */
export async function syncWarehouseLedger(db) {
  await defaultWarehouse(db)
  if (!(await ledgerNeedsRepair(db))) return { products: 0, variants: 0, changed: false }
  // ردیف‌های یتیم (کالا/مدلِ خاموش یا حذف‌شده) پاک می‌شوند؛ هیچ موجودیِ مرجعی تغییر نمی‌کند.
  await db.prepare(`DELETE FROM warehouse_stock ws USING products p
    WHERE p.id = ws.product_id AND ws.variant_id = 0 AND p.stock IS NULL`).run()
  await db.prepare(`DELETE FROM warehouse_stock ws USING product_variants v
    WHERE v.id = ws.variant_id AND v.product_id = ws.product_id AND v.stock IS NULL`).run()
  await db.prepare(`DELETE FROM warehouse_stock ws
    WHERE ws.variant_id <> 0 AND NOT EXISTS (
      SELECT 1 FROM product_variants v WHERE v.id = ws.variant_id AND v.product_id = ws.product_id)`).run()
  const prods = await db.prepare('SELECT id, stock FROM products WHERE stock IS NOT NULL').all()
  for (const p of prods) await ensureLedgerKey(db, p.id, 0, Number(p.stock))
  const vars = await db.prepare('SELECT id, product_id, stock FROM product_variants WHERE stock IS NOT NULL').all()
  for (const v of vars) await ensureLedgerKey(db, v.product_id, v.id, Number(v.stock))
  return { products: prods.length, variants: vars.length, changed: true }
}

/** فهرست انبارها با جمع موجودی و تعداد ردیف دفتر (دفتر قبل از نمایش ترمیم می‌شود). */
export async function listWarehouses(db) {
  await syncWarehouseLedger(db)
  const rows = await db.prepare(`SELECT w.*, COALESCE(s.total_qty, 0) AS total_qty, COALESCE(s.product_count, 0) AS product_count
    FROM warehouses w
    LEFT JOIN (SELECT warehouse_id, SUM(qty) AS total_qty, COUNT(*) AS product_count FROM warehouse_stock GROUP BY warehouse_id) s
      ON s.warehouse_id = w.id
    ORDER BY w.sort, w.id`).all()
  return rows.map(serialize)
}

/** موجودی یک انبار؛ کالای بدون ردیف در این انبار با صفر نمایش داده می‌شود. */
export async function warehouseStock(db, warehouseId, q = '') {
  const wh = await db.prepare(`SELECT ${W_COLS} FROM warehouses WHERE id = ?`).get(warehouseId)
  if (!wh) throw new HttpError(404, 'انبار پیدا نشد.')
  await syncWarehouseLedger(db)
  const like = `%${String(q).replace(/[\\%_]/g, (c) => '\\' + c)}%`
  const items = await db.prepare(`SELECT p.id AS product_id, p.name, p.sku, p.stock, COALESCE(ws.qty, 0) AS qty
    FROM products p
    LEFT JOIN warehouse_stock ws ON ws.warehouse_id = ? AND ws.product_id = p.id AND ws.variant_id = 0
    WHERE p.stock IS NOT NULL ${q ? "AND (p.name ILIKE ? ESCAPE '\\' OR p.sku ILIKE ? ESCAPE '\\')" : ''}
    ORDER BY p.name, p.id LIMIT 500`).all(...(q ? [warehouseId, like, like] : [warehouseId]))
  const variants = await db.prepare(`SELECT v.id AS variant_id, v.product_id, v.name AS variant_name, p.name, p.sku, v.stock, COALESCE(ws.qty, 0) AS qty
    FROM product_variants v
    JOIN products p ON p.id = v.product_id
    LEFT JOIN warehouse_stock ws ON ws.warehouse_id = ? AND ws.product_id = v.product_id AND ws.variant_id = v.id
    WHERE v.stock IS NOT NULL ${q ? "AND (p.name ILIKE ? ESCAPE '\\' OR p.sku ILIKE ? ESCAPE '\\' OR v.name ILIKE ? ESCAPE '\\')" : ''}
    ORDER BY p.name, v.name LIMIT 500`).all(...(q ? [warehouseId, like, like, like] : [warehouseId]))
  return {
    warehouse: serialize(wh),
    items: items.map((r) => ({ productId: r.product_id, name: r.name, sku: r.sku || '', qty: Number(r.qty), total: Number(r.stock) })),
    variants: variants.map((r) => ({ productId: r.product_id, variantId: r.variant_id, name: r.name, variant: r.variant_name, sku: r.sku || '', qty: Number(r.qty), total: Number(r.stock) })),
  }
}

/** ایجاد انبار (داخل tx). slug از روی شناسه ساخته می‌شود تا تکراری نشود. */
export async function createWarehouse(db, { name, address = '', sort = 0 }) {
  const r = await db.prepare('INSERT INTO warehouses (slug, name, address, sort) VALUES (?, ?, ?, ?) RETURNING id')
    .get(`wh-${Date.now().toString(36)}`, name, address, sort)
  const id = Number(r.id)
  await db.prepare('UPDATE warehouses SET slug = ? WHERE id = ?').run(`wh-${id}`, id)
  return serialize(await db.prepare(`SELECT ${W_COLS} FROM warehouses WHERE id = ?`).get(id))
}

/** ویرایش انبار: نام/نشانی/ترتیب/فعال؛ «پیش‌فرض» فقط با انتقال به انبار دیگر عوض می‌شود. */
export async function updateWarehouse(db, id, patch) {
  const cur = await db.prepare(`SELECT ${W_COLS} FROM warehouses WHERE id = ?`).get(id)
  if (!cur) throw new HttpError(404, 'انبار پیدا نشد.')
  const fields = []
  const args = []
  if (patch.name !== undefined) { fields.push('name = ?'); args.push(patch.name) }
  if (patch.address !== undefined) { fields.push('address = ?'); args.push(patch.address) }
  if (patch.sort !== undefined) { fields.push('sort = ?'); args.push(patch.sort) }
  if (patch.active !== undefined) {
    if (!patch.active && cur.is_default) throw new HttpError(400, 'انبار پیش‌فرض را نمی‌توان غیرفعال کرد؛ اول انبار دیگری را پیش‌فرض کنید.', { active: 'انبار پیش‌فرض باید فعال بماند' })
    fields.push('active = ?'); args.push(patch.active ? 1 : 0)
  }
  if (patch.isDefault !== undefined) {
    if (patch.isDefault && !cur.is_default) {
      // انبار پیش‌فرض باید فعال باشد؛ در غیر این صورت کسر/افزایش موجودی به انبار غیرفعال می‌رود.
      if (patch.active === false) throw new HttpError(400, 'انبار پیش‌فرض باید فعال بماند.', { isDefault: 'ابتدا انبار را فعال کنید' })
      if (!cur.active) throw new HttpError(400, 'انبار غیرفعال را نمی‌توان پیش‌فرض کرد؛ ابتدا فعالش کنید.', { isDefault: 'انبار غیرفعال است' })
      await db.prepare('UPDATE warehouses SET is_default = 0').run()
      fields.push('is_default = 1')
    } else if (!patch.isDefault && cur.is_default) {
      throw new HttpError(400, 'باید اول انبار دیگری را پیش‌فرض کنید تا این انبار از پیش‌فرض خارج شود.', { isDefault: 'انبار پیش‌فرض الزامی است' })
    }
  }
  if (fields.length) { args.push(id); await db.prepare(`UPDATE warehouses SET ${fields.join(', ')} WHERE id = ?`).run(...args) }
  return serialize(await db.prepare(`SELECT ${W_COLS} FROM warehouses WHERE id = ?`).get(id))
}

/**
 * جابه‌جایی موجودی بین دو انبار (داخل tx): جمع کل محصول هرگز عوض نمی‌شود؛ رویداد ثبت می‌شود.
 * قواعد: قفل ردیف‌ها به ترتیب شناسهٔ انبار (جلوگیری از deadlock)، ردیفِ نبودِ انبار = صفر.
 */
export async function transferStock(db, { fromId, toId, productId, variantId = 0, qty, note = '', userId = null }) {
  if (fromId === toId) throw new HttpError(400, 'مبدأ و مقصد جابه‌جایی باید دو انبار متفاوت باشند.', { toId: 'انبار دیگری انتخاب کنید' })
  const from = await db.prepare(`SELECT ${W_COLS} FROM warehouses WHERE id = ?`).get(fromId)
  const to = await db.prepare(`SELECT ${W_COLS} FROM warehouses WHERE id = ?`).get(toId)
  if (!from || !to) throw new HttpError(404, 'انبار پیدا نشد.')
  if (!from.active || !to.active) throw new HttpError(400, 'جابه‌جایی فقط بین انبارهای فعال ممکن است.')
  const p = await db.prepare('SELECT id, name, stock FROM products WHERE id = ?').get(productId)
  if (!p) throw new HttpError(404, 'محصول پیدا نشد.')
  if (!Number.isInteger(qty) || qty <= 0 || qty > 1_000_000) throw new HttpError(400, 'تعداد جابه‌جایی نامعتبر است.', { qty: ' عدد صحیح بزرگ‌تر از صفر' })

  // دفترِ این کالا را اول با موجودی کل هم‌تراز می‌کنیم تا جابه‌جایی روی دادهٔ ناقص تصمیم نگیرد
  const tracked = variantId ? (await db.prepare('SELECT id, name, stock FROM product_variants WHERE id = ? AND product_id = ?').get(variantId, productId)) : null
  if (variantId && !tracked) throw new HttpError(404, 'مدل پیدا نشد.')
  const before = variantId ? Number(tracked.stock ?? 0) : Number(p.stock ?? 0)
  if (variantId && tracked.stock == null) throw new HttpError(400, 'این مدل پیگیری عددی ندارد.')
  if (!variantId && p.stock == null) throw new HttpError(400, 'این محصول پیگیری عددی ندارد.', { productId: 'موجودی عددی خاموش است' })
  await ensureLedgerKey(db, productId, variantId, before)

  // قفل ردیف‌های دو انبار به ترتیب شناسه (همیشه یک ترتیب → بدون deadlock)
  const ids = [from.id, to.id].sort((a, b) => a - b)
  for (const wid of ids) await db.prepare('SELECT warehouse_id, qty FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ? AND variant_id = ? FOR UPDATE').get(wid, productId, variantId)
  const src = await db.prepare('SELECT qty FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ? AND variant_id = ?').get(from.id, productId, variantId)
  const have = Number(src?.qty ?? 0)
  if (have < qty) throw new HttpError(409, `در «${from.name}» فقط ${have.toLocaleString('fa-IR')} عدد موجود است.`, { qty: `حداکثر ${have}` })

  await putQty(db, from.id, productId, variantId, have - qty)
  const dst = await db.prepare('SELECT qty FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ? AND variant_id = ?').get(to.id, productId, variantId)
  await putQty(db, to.id, productId, variantId, Number(dst?.qty ?? 0) + qty)
  const ev = await db.prepare(`INSERT INTO warehouse_transfers (from_warehouse_id, to_warehouse_id, product_id, variant_id, qty, note, user_id)
    VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`).get(from.id, to.id, productId, variantId, qty, String(note ?? '').slice(0, 200), userId)
  return {
    id: Number(ev.id), productId, variantId, product: p.name, variantName: tracked?.name ?? '', qty,
    note: String(note ?? '').slice(0, 200),
    from: serialize(from), to: serialize(to),
    sourceQty: have - qty, destQty: Number(dst?.qty ?? 0) + qty,
  }
}

/** رویدادهای جابه‌جایی (برای نمایش در پنل). */
export async function listTransfers(db, { productId = null, limit = 100 } = {}) {
  const rows = await db.prepare(`SELECT t.*, p.name AS product, v.name AS variant_name, fw.name AS from_name, tw.name AS to_name
    FROM warehouse_transfers t
    JOIN products p ON p.id = t.product_id
    LEFT JOIN product_variants v ON v.id = t.variant_id AND v.product_id = t.product_id
    JOIN warehouses fw ON fw.id = t.from_warehouse_id
    JOIN warehouses tw ON tw.id = t.to_warehouse_id
    ${productId ? 'WHERE t.product_id = ?' : ''}
    ORDER BY t.id DESC LIMIT ${Math.min(Math.max(Number(limit) || 100, 1), 500)}`).all(...(productId ? [productId] : []))
  return rows.map((t) => ({
    id: t.id, productId: t.product_id, variantId: t.variant_id, product: t.product, variantName: t.variant_name || '',
    qty: Number(t.qty), note: t.note,
    from: t.from_name, to: t.to_name, userId: t.user_id, createdAt: t.created_at,
  }))
}
