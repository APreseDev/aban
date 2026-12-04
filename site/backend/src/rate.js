import { HttpError } from './http.js'
import { v, normDigits } from './validate.js'
import { tx } from './db.js'

// نرخ دلار (تومان). قیمت محصولاتِ دلاری = قیمت دلاری × نرخ × (۱ + حاشیه سود/۱۰۰)، گردشده به «پله» (پیش‌فرض ۱٬۰۰۰ تومان).
// قیمت تومانی در ستون‌های price/old_price کش می‌شود تا فیلتر، مرتب‌سازی و سفارش مثل قبل کار کنند؛
// با هر تغییر نرخ، همه ردیف‌های دلاریِ «قفل‌نشده» در یک تراکنش دوباره محاسبه می‌شوند و در price_history ثبت می‌شوند.
export const DEFAULT_SOURCE = { url: 'https://nerkh.jahankhahan.shop/data/live.json', path: 'rates.dollar', unit: 'toman', name: 'نرخ‌سنج' }
const KEYS = { attemptAt: 'rate.attemptAt', value: 'rate.value', mode: 'rate.mode', url: 'rate.url', path: 'rate.path', unit: 'rate.unit', interval: 'rate.interval', maxJump: 'rate.maxJump', step: 'rate.step', updatedAt: 'rate.updatedAt', error: 'rate.error', failStreak: 'rate.failStreak' }
// پیش‌فرض: خودکار، هر ۶۰ دقیقه، از API رایگان و بدون کلید «نرخ‌سنج» (به‌روزرسانی هر دقیقه، حداکثر یک درخواست در دقیقه).
const DEF = { value: '0', mode: 'auto', url: DEFAULT_SOURCE.url, path: DEFAULT_SOURCE.path, unit: DEFAULT_SOURCE.unit, interval: '60', maxJump: '20', step: '1000', updatedAt: '', error: '', attemptAt: '', failStreak: '0' }

// قفل مشورتی تراکنشی: دو اعمال/بازگردانی هم‌زمان قیمت هرگز روی هم نمی‌روند.
const PRICING_LOCK = 881210

const get = async (db, k) => (await db.prepare('SELECT value FROM settings WHERE key = ?').get(KEYS[k]))?.value ?? DEF[k]
const put = (db, k, val) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(KEYS[k], String(val))

/** قیمت = دلاری × نرخ × (۱ + سود/۱۰۰) گردشده به پله. سودِ صفر دقیقاً همان فرمول قبلی است. */
export const calcPrice = (usd, rate, step, margin = 0) => Math.round((Number(usd) * Number(rate) * (1 + Number(margin || 0) / 100)) / Number(step)) * Number(step)
export const toToman = (usd, rate, step) => calcPrice(usd, rate, step, 0)

const normRate = (x) => {
  const n = typeof x === 'string' && x.trim() !== '' ? Number(normDigits(x).replace(/[,٬\s]/g, '')) : x
  if (!Number.isFinite(n) || n < 1000 || n > 100_000_000) throw new HttpError(400, 'نرخ دلار نامعتبر است (به تومان، بین ۱٬۰۰۰ تا ۱۰۰٬۰۰۰٬۰۰۰).', { value: 'نامعتبر' })
  return n
}
const normStep = (x) => (x === undefined || x === null || x === '' ? undefined : v.int(x, 'step', { min: 1, max: 100000, label: 'پله گرد کردن' }))

export async function getRate(db) {
  // همهٔ کلیدهای نرخ با یک پرسش خوانده می‌شوند
  const rows = await db.prepare("SELECT key, value FROM settings WHERE key LIKE 'rate.%'").all()
  const m = new Map(rows.map((r) => [r.key, r.value]))
  const g = (k) => m.get(KEYS[k]) ?? DEF[k]
  const linked = await db.prepare('SELECT COUNT(*) n FROM products WHERE price_usd IS NOT NULL').get()
  return {
    value: Number(g('value')) || 0, mode: g('mode'), url: g('url'), path: g('path'), unit: g('unit'),
    interval: Number(g('interval')), maxJump: Number(g('maxJump')), step: Number(g('step')) || 1000,
    updatedAt: g('updatedAt') || null, error: g('error') || null, failStreak: Number(g('failStreak')) || 0,
    stale: !!(g('mode') === 'auto' && g('updatedAt') && Date.now() - Date.parse(g('updatedAt')) > Math.max(Number(g('interval')), 5) * 3 * 60_000),
    sourceName: g('url') === DEFAULT_SOURCE.url ? DEFAULT_SOURCE.name : null,
    attemptAt: Number(g('attemptAt')) || 0,
    linkedProducts: linked.n,
  }
}
export const publicRate = async (db) => { const r = await getRate(db); return { usdRate: r.value || undefined, rateUpdatedAt: r.updatedAt || undefined, rateSource: r.sourceName || undefined } }

/* ---------- خواندن ردیف‌های قابل محاسبه (قفل‌ها رعایت می‌شوند) ----------
   هم پیش‌نمایش و هم اعمال، قفل‌ها را دقیقاً یکسان حذف می‌کنند تا «پیش‌نمایش» با «اعمال» مو به مو یکی باشد؛
   پارامتر فقط FOR UPDATE (قفل سطری در تراکنش اعمال) را کنترل می‌کند. */
const PRODUCT_ROWS = (forUpdate) => `SELECT id, name, price, old_price, price_usd, old_price_usd, profit_percent
  FROM products WHERE (price_usd IS NOT NULL OR old_price_usd IS NOT NULL) AND NOT price_locked ORDER BY id${forUpdate ? ' FOR UPDATE' : ''}`
const VARIANT_ROWS = (forUpdate) => `SELECT v.id, v.product_id, v.name, v.price, v.price_usd, v.profit_percent, p.profit_percent AS parent_margin
  FROM product_variants v JOIN products p ON p.id = v.product_id
  WHERE v.price_usd IS NOT NULL AND NOT v.price_locked AND NOT p.price_locked ORDER BY v.id${forUpdate ? ' FOR UPDATE OF v' : ''}`
const LOCKED_COUNTS = `SELECT
  (SELECT COUNT(*) FROM products WHERE (price_usd IS NOT NULL OR old_price_usd IS NOT NULL) AND price_locked) AS products,
  (SELECT COUNT(*) FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.price_usd IS NOT NULL AND (v.price_locked OR p.price_locked)) AS variants`

const effMargin = (own, parent) => (own == null ? Number(parent) || 0 : Number(own) || 0)

// قیمتِ پیش‌بینی‌شده برای یک ردیف محصول (بدون تغییر دیتابیس)
function planProduct(r, value, step) {
  const margin = Number(r.profit_percent) || 0
  return {
    price: r.price_usd != null ? calcPrice(r.price_usd, value, step, margin) : Number(r.price),
    oldPrice: r.old_price_usd != null ? calcPrice(r.old_price_usd, value, step, margin) : (r.old_price == null ? null : Number(r.old_price)),
  }
}
function planVariant(r, value, step) {
  return { price: calcPrice(r.price_usd, value, step, effMargin(r.profit_percent, r.parent_margin)) }
}
const samePrice = (a, b) => (a == null ? null : Number(a)) === (b == null ? null : Number(b))

/* ---------- اعمال نرخ (اتمی، با ثبت تاریخچه) ---------- */
/**
 * ثبت نرخ و دوباره‌محاسبهٔ قیمت همهٔ کالاهای دلاریِ قفل‌نشده.
 * @param {'auto'|'manual'|'step'} opts.event
 * @returns خلاصهٔ اعمال: تعداد تغییرات و شناسهٔ رویداد در rate_history (اگر چیزی عوض شده باشد).
 */
export async function applyRate(db, value, { step, event = 'manual', source = '', userId = null, detail = {} } = {}) {
  const val = normRate(value)
  const st = step === undefined ? Number(await get(db, 'step')) || 1000 : normStep(step)
  return tx(db, async () => {
    await db.query('SELECT pg_advisory_xact_lock(?)', [PRICING_LOCK])
    const prevValue = Number(await get(db, 'value')) || 0
    const prevStep = Number(await get(db, 'step')) || 1000

    const products = await db.prepare(PRODUCT_ROWS(true)).all()
    const variants = await db.prepare(VARIANT_ROWS(true)).all()
    const rawLocked = (await db.prepare(LOCKED_COUNTS).get())
    const locked = { products: Number(rawLocked.products), variants: Number(rawLocked.variants) }

    const pCh = []
    for (const r of products) {
      const np = planProduct(r, val, st)
      if (np.price !== Number(r.price) || !samePrice(np.oldPrice, r.old_price)) {
        pCh.push({ id: r.id, name: r.name, priceBefore: Number(r.price), priceAfter: np.price, oldBefore: r.old_price == null ? null : Number(r.old_price), oldAfter: np.oldPrice, usd: r.price_usd })
      }
    }
    const vCh = []
    for (const r of variants) {
      const np = planVariant(r, val, st)
      if (np.price !== Number(r.price)) vCh.push({ id: r.id, name: r.name, productId: r.product_id, priceBefore: Number(r.price), priceAfter: np.price, usd: r.price_usd })
    }

    // تنظیمات همیشه به‌روز می‌شوند (آخرین تلاش موفق/ناموفق و زمان آن)؛ تاریخچه فقط وقتی ثبت می‌شود که واقعاً چیزی عوض شده باشد.
    await put(db, 'value', val); await put(db, 'step', st); await put(db, 'updatedAt', new Date().toISOString()); await put(db, 'error', '')

    const changed = pCh.length + vCh.length
    const valueChanged = val !== prevValue || st !== prevStep
    if (!changed && !valueChanged) return { historyId: null, productsChanged: 0, variantsChanged: 0, productsTotal: products.length, variantsTotal: variants.length, locked: locked, changed: false, value: val, step: st }

    if (pCh.length) {
      // آرایه‌ها هیچ null ندارند (old_price با پرچم has_old جدا می‌شود) تا تبدیل نوع درایور قابل‌اتکا بماند.
      await db.prepare(`UPDATE products p SET price = x.price, old_price = CASE WHEN x.has_old THEN x.old_price ELSE NULL END
        FROM unnest(?::bigint[], ?::bigint[], ?::bigint[], ?::boolean[]) AS x(id, price, old_price, has_old) WHERE p.id = x.id`)
        .run(pCh.map((c) => c.id), pCh.map((c) => c.priceAfter), pCh.map((c) => c.oldAfter ?? 0), pCh.map((c) => c.oldAfter != null))
    }
    if (vCh.length) {
      await db.prepare(`UPDATE product_variants v SET price = x.price
        FROM unnest(?::bigint[], ?::bigint[]) AS x(id, price) WHERE v.id = x.id`)
        .run(vCh.map((c) => c.id), vCh.map((c) => c.priceAfter))
    }

    const historyId = Number((await db.prepare(`INSERT INTO rate_history (event, value, value_before, step, step_before, source, user_id, products_changed, variants_changed, products_total, variants_total, locked_count, detail)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
      .run(event, val, prevValue || null, st, prevStep, source, userId, pCh.length, vCh.length, products.length, variants.length, Number(locked.products) + Number(locked.variants), JSON.stringify(detail || {}))).lastInsertRowid)

    const hist = [
      ...pCh.map((c) => ({ entity: 'product', id: c.id, label: c.name, pb: c.priceBefore, pa: c.priceAfter, ob: c.oldBefore, oa: c.oldAfter, usd: c.usd })),
      ...vCh.map((c) => ({ entity: 'variant', id: c.id, label: c.name, pb: c.priceBefore, pa: c.priceAfter, ob: null, oa: null, usd: c.usd })),
    ]
    for (let i = 0; i < hist.length; i += 100) {
      const part = hist.slice(i, i + 100)
      const sql = `INSERT INTO price_history (rate_history_id, entity, entity_id, label, price_before, price_after, old_price_before, old_price_after, price_usd, reason, note)
        VALUES ${part.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')} RETURNING id`
      await db.prepare(sql).run(...part.flatMap((x) => [historyId, x.entity, x.id, x.label, x.pb, x.pa, x.ob, x.oa, x.usd, 'rate', '']))
    }
    return { historyId, productsChanged: pCh.length, variantsChanged: vCh.length, productsTotal: products.length, variantsTotal: variants.length, locked, changed: true, value: val, step: st }
  })
}

/* ---------- پیش‌نمایش (فقط خواندن؛ هیچ چیزی نوشته نمی‌شود) ---------- */
export async function previewRate(db, { value, step } = {}) {
  const cur = await getRate(db)
  const val = value === undefined || value === null || value === '' ? cur.value : normRate(value)
  const st = step === undefined || step === null || step === '' ? cur.step : normStep(step)
  const products = await db.prepare(PRODUCT_ROWS(false)).all()
  const variants = await db.prepare(VARIANT_ROWS(false)).all()
  const rawLocked = await db.prepare(LOCKED_COUNTS).get()
  const locked = { products: Number(rawLocked.products), variants: Number(rawLocked.variants) }
  const rows = []
  for (const r of products) {
    const np = planProduct(r, val, st)
    if (np.price !== Number(r.price) || !samePrice(np.oldPrice, r.old_price)) {
      rows.push({ entity: 'product', id: r.id, label: r.name, priceBefore: Number(r.price), priceAfter: np.price, oldBefore: r.old_price == null ? null : Number(r.old_price), oldAfter: np.oldPrice, priceUsd: r.price_usd, margin: Number(r.profit_percent) || 0 })
    }
  }
  for (const r of variants) {
    const np = planVariant(r, val, st)
    if (np.price !== Number(r.price)) rows.push({ entity: 'variant', id: r.id, productId: r.product_id, label: r.name, priceBefore: Number(r.price), priceAfter: np.price, priceUsd: r.price_usd, margin: effMargin(r.profit_percent, r.parent_margin) })
  }
  return {
    value: val, step: st, valueBefore: cur.value, stepBefore: cur.step,
    productsTotal: products.length, variantsTotal: variants.length,
    productsChanged: rows.filter((x) => x.entity === 'product').length,
    variantsChanged: rows.filter((x) => x.entity === 'variant').length,
    locked, changed: rows.length, rows: rows.slice(0, 300), truncated: rows.length > 300,
  }
}

/* ---------- تاریخچه ---------- */
const serRateEvent = (r) => ({
  id: Number(r.id), createdAt: r.created_at, event: r.event, value: Number(r.value), valueBefore: r.value_before == null ? null : Number(r.value_before),
  step: Number(r.step), stepBefore: r.step_before == null ? null : Number(r.step_before), source: r.source || '', user: r.user_name || null,
  productsChanged: r.products_changed, variantsChanged: r.variants_changed, productsTotal: r.products_total, variantsTotal: r.variants_total,
  lockedCount: r.locked_count, detail: typeof r.detail === 'string' ? JSON.parse(r.detail || '{}') : (r.detail || {}),
})
const serPriceEvent = (r) => ({
  id: Number(r.id), createdAt: r.created_at, entity: r.entity, entityId: Number(r.entity_id), label: r.label,
  priceBefore: r.price_before == null ? null : Number(r.price_before), priceAfter: r.price_after == null ? null : Number(r.price_after),
  oldPriceBefore: r.old_price_before == null ? null : Number(r.old_price_before), oldPriceAfter: r.old_price_after == null ? null : Number(r.old_price_after),
  priceUsd: r.price_usd ?? undefined, reason: r.reason, note: r.note || '',
})

export async function listRateHistory(db, { limit = 30 } = {}) {
  const rows = await db.prepare(`SELECT h.*, u.name AS user_name FROM rate_history h LEFT JOIN users u ON u.id = h.user_id ORDER BY h.id DESC LIMIT ?`).all(Math.min(Math.max(Number(limit) || 30, 1), 200))
  const latest = (await db.prepare('SELECT MAX(id) AS n FROM rate_history').get()).n
  return { latestId: latest == null ? null : Number(latest), items: rows.map(serRateEvent) }
}

// وضعیت بازگردانیِ یک رویداد (فقط خواندن) تا پنل پیش از تأیید نشان دهد چه چیزی برمی‌گردد و چه چیزی دست‌خورده است.
async function planRollback(db, rows) {
  const pIds = rows.filter((r) => r.entity === 'product').map((r) => Number(r.entity_id))
  const vIds = rows.filter((r) => r.entity === 'variant').map((r) => Number(r.entity_id))
  // تغییرِ جدیدتر = هر ردیف price_history که برای همان موجودیت «بعد از» ردیفِ همین رویداد ثبت شده باشد
  // (دستی، قفل، بازگردانی یا رویداد نرخِ بعدی). price_history.id ترتیب زمانی واحد دارد؛
  // ردیف‌های دستی rate_history_id ندارند، پس مقایسه باید داخل خود price_history انجام شود (نه با شناسهٔ نرخ).
  const own = new Map(rows.map((r) => [`${r.entity}:${r.entity_id}`, Number(r.id)]))
  const later = new Set()
  const clauses = [], params = []
  if (pIds.length) { clauses.push(`(entity = 'product' AND entity_id IN (${pIds.map(() => '?').join(',')}))`); params.push(...pIds) }
  if (vIds.length) { clauses.push(`(entity = 'variant' AND entity_id IN (${vIds.map(() => '?').join(',')}))`); params.push(...vIds) }
  if (clauses.length && own.size) {
    const minId = Math.min(...own.values())
    const q = await db.prepare(`SELECT id, entity, entity_id FROM price_history WHERE id > ? AND (${clauses.join(' OR ')})`).all(minId, ...params)
    for (const r of q) {
      const key = `${r.entity}:${r.entity_id}`
      if (Number(r.id) > (own.get(key) ?? Infinity)) later.add(key)
    }
  }
  const cur = new Map()
  const load = async (sql, ids, prefix) => { if (ids.length) for (const r of await db.prepare(`${sql} (${ids.map(() => '?').join(',')})`).all(...ids)) cur.set(`${prefix}:${r.id}`, r) }
  await load('SELECT id, price, old_price FROM products WHERE id IN', pIds, 'product')
  await load('SELECT id, price FROM product_variants WHERE id IN', vIds, 'variant')

  const restorable = [], conflicts = []
  for (const r of rows) {
    const key = `${r.entity}:${r.entity_id}`
    const c = cur.get(key)
    const brief = { entity: r.entity, entityId: Number(r.entity_id), label: r.label, priceAfter: r.price_after == null ? null : Number(r.price_after), priceBefore: r.price_before == null ? null : Number(r.price_before) }
    if (!c) { conflicts.push({ ...brief, conflict: 'deleted' }); continue }
    if (later.has(key)) { conflicts.push({ ...brief, conflict: 'changed' }); continue }
    if (!samePrice(c.price, r.price_after) || !samePrice(c.old_price, r.old_price_after)) { conflicts.push({ ...brief, conflict: 'changed' }); continue }
    restorable.push(r)
  }
  return { restorable, conflicts }
}

export async function getRateHistory(db, id) {
  const row = await db.prepare(`SELECT h.*, u.name AS user_name FROM rate_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.id = ?`).get(id)
  if (!row) throw new HttpError(404, 'رویداد قیمت‌گذاری پیدا نشد.')
  const items = await db.prepare('SELECT * FROM price_history WHERE rate_history_id = ? ORDER BY id LIMIT 500').all(id)
  const latest = (await db.prepare('SELECT MAX(id) AS n FROM rate_history').get()).n
  const priceItems = items.filter((x) => ['rate', 'manual', 'rollback'].includes(x.reason))
  const plan = await planRollback(db, priceItems)
  const canConfig = row.value_before != null && Number(row.value_before) >= 1000
  return {
    ...serRateEvent(row),
    latest: Number(latest) === Number(id),
    items: items.map(serPriceEvent),
    rollback: {
      total: priceItems.length, restorable: plan.restorable.length, conflicts: plan.conflicts.length,
      conflictRows: plan.conflicts, canConfig, possible: plan.restorable.length > 0 || canConfig,
    },
  }
}

/* ---------- بازگردانی منطقی (فقط آخرین رویداد، با کنترل هم‌زمانی) ---------- */
export async function rollbackRate(db, id, { userId = null } = {}) {
  return tx(db, async () => {
    await db.query('SELECT pg_advisory_xact_lock(?)', [PRICING_LOCK])
    const t = await db.prepare('SELECT * FROM rate_history WHERE id = ?').get(id)
    if (!t) throw new HttpError(404, 'رویداد قیمت‌گذاری پیدا نشد.')
    const latest = (await db.prepare('SELECT MAX(id) AS n FROM rate_history').get()).n
    if (Number(latest) !== Number(id)) throw new HttpError(409, 'فقط آخرین رویداد قیمت‌گذاری قابل بازگردانی است؛ پس از آن تغییرات دیگری ثبت شده است.')

    const items = await db.prepare("SELECT * FROM price_history WHERE rate_history_id = ? AND reason IN ('rate','manual','rollback') ORDER BY id").all(id)
    const { restorable, conflicts } = await planRollback(db, items)
    // بازگردانی: (الف) همهٔ قیمت‌هایی که این رویداد نوشته و از آن زمان دست نخورده‌اند؛ (ب) نرخ قبل از این رویداد.
    // ردیف‌هایی که بعداً دستکاری شده‌اند دست نمی‌خورند تا تغییرِ جدیدترِ مدیر از بین نرود.
    const canConfig = t.value_before != null && Number(t.value_before) >= 1000
    if (!restorable.length && !canConfig) {
      throw new HttpError(409, items.length ? 'همهٔ این قیمت‌ها بعد از این رویداد تغییر کرده‌اند و نرخ قبلی هم ثبت نشده است؛ بازگردانی ممکن نیست.' : 'این رویداد قیمتی برای بازگردانی نداشت.')
    }

    let configReverted = false
    if (canConfig) {
      await put(db, 'value', Number(t.value_before))
      if (t.step_before != null && Number(t.step_before) >= 1 && Number(t.step_before) <= 100000) await put(db, 'step', Number(t.step_before))
      await put(db, 'updatedAt', new Date().toISOString())
      configReverted = true
    }

    const evId = Number((await db.prepare(`INSERT INTO rate_history (event, value, value_before, step, step_before, source, user_id, products_changed, variants_changed, products_total, variants_total, locked_count, detail)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
      .run('rollback', configReverted ? Number(t.value_before) : Number(t.value), Number(t.value), configReverted && t.step_before != null ? Number(t.step_before) : Number(t.step), Number(t.step), '', userId,
        restorable.filter((r) => r.entity === 'product').length, restorable.filter((r) => r.entity === 'variant').length, t.products_total, t.variants_total, t.locked_count,
        JSON.stringify({ of: Number(t.id), restored: restorable.length, conflicts: conflicts.length, configReverted }))).lastInsertRowid)

    const done = []
    for (const r of restorable) {
      if (r.entity === 'product') await db.prepare('UPDATE products SET price = ?, old_price = ? WHERE id = ?').run(r.price_before, r.old_price_before, r.entity_id)
      else await db.prepare('UPDATE product_variants SET price = ? WHERE id = ?').run(r.price_before, r.entity_id)
      done.push(r)
    }
    for (let i = 0; i < done.length; i += 100) {
      const part = done.slice(i, i + 100)
      const sql = `INSERT INTO price_history (rate_history_id, entity, entity_id, label, price_before, price_after, old_price_before, old_price_after, price_usd, reason, note)
        VALUES ${part.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')} RETURNING id`
      // برای رویداد بازگردانی، «قبل» مقدارِ پیش از بازگردانی و «بعد» مقدارِ بازگردانی‌شده است تا بازگردانیِ بازگردانی هم ممکن باشد.
      await db.prepare(sql).run(...part.flatMap((r) => [evId, r.entity, r.entity_id, r.label, r.price_after, r.price_before, r.old_price_after, r.old_price_before, r.price_usd, 'rollback', `بازگردانی رویداد ${t.id}`]))
    }
    return {
      historyId: evId, of: Number(t.id), restored: restorable.length, conflicts: conflicts.length, conflictRows: conflicts,
      configReverted, value: configReverted ? Number(t.value_before) : Number(t.value),
      note: conflicts.length ? 'قیمت‌هایی که بعد از این رویداد تغییر کرده بودند دست نخوردند.' : (configReverted ? '' : 'نرخ فعلی تغییر نکرد؛ قیمت‌ها در اعمال بعدی دوباره از نرخ فعلی محاسبه می‌شوند.'),
    }
  })
}

/* ---------- دریافت خودکار از یک API ---- */
function checkUrl(u) {
  let x
  try { x = new URL(u) } catch { throw new HttpError(400, 'آدرس API نامعتبر است.', { url: 'نامعتبر' }) }
  const h = x.hostname
  if (x.protocol !== 'https:') throw new HttpError(400, 'آدرس API باید با https شروع شود.', { url: 'فقط https' })
  if (h === 'localhost' || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/.test(h) || h.endsWith('.local') || h.endsWith('.internal')) throw new HttpError(400, 'آدرس داخلی مجاز نیست.', { url: 'آدرس داخلی مجاز نیست' })
  return x.toString()
}

export function extract(body, path) {
  let x = body
  if (typeof body === 'string') { const t = body.trim(); try { x = JSON.parse(t) } catch { x = t } }
  if (path && typeof x === 'object' && x) for (const seg of path.split('.').filter(Boolean)) x = x?.[seg]
  if (typeof x === 'object' && x) x = x.value ?? x.price ?? x.p ?? x.last
  const n = Number(normDigits(String(x ?? '')).replace(/[,٬\s]/g, ''))
  return Number.isFinite(n) && n > 0 ? n : null
}

export async function fetchRate(db, fetchFn = fetch) {
  const r = await getRate(db)
  await put(db, 'attemptAt', Date.now())
  // شکست پیاپی شمارش می‌شود تا پنل بتواند هشدار دهد؛ نرخ آخرین بارِ موفق دست‌نخورده می‌ماند (بدون محاسبهٔ قیمتِ خراب).
  const fail = async (msg) => {
    const streak = (Number(await get(db, 'failStreak')) || 0) + 1
    await put(db, 'error', `${new Date().toISOString()} — ${msg}`); await put(db, 'failStreak', streak)
    return { ok: false, error: msg, failStreak: streak }
  }
  if (!r.url) return await fail('آدرس API تنظیم نشده است.')
  try {
    const res = await fetchFn(checkUrl(r.url), { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json, text/plain' }, redirect: 'error' })
    if (!res.ok) return await fail(`پاسخ سرویس نرخ: ${res.status}`)
    const text = (await res.text()).slice(0, 200_000)
    let raw = extract(text, r.path)
    if (raw === null) return await fail('عدد نرخ در پاسخ پیدا نشد؛ «مسیر فیلد» را بررسی کنید.')
    const toman = r.unit === 'rial' ? raw / 10 : raw
    if (!(toman >= 1000 && toman <= 100_000_000)) return await fail(`نرخ دریافتی غیرمنطقی است (${Math.round(toman)}).`)
    // محافظ: جهش ناگهانی مشکوک پذیرفته نمی‌شود (برای قبول آن، نرخ را دستی ثبت کنید).
    if (r.value && r.maxJump > 0 && Math.abs(toman - r.value) / r.value * 100 > r.maxJump) return await fail(`تغییر نرخ از ${r.value} به ${Math.round(toman)} بیش از ${r.maxJump}٪ است و اعمال نشد؛ در صورت درستی، دستی ثبت کنید.`)
    await applyRate(db, Math.round(toman), { event: 'auto', source: r.url })
    await put(db, 'failStreak', 0) // خودکارِ سالم دوباره ادامه می‌دهد
    return { ok: true, value: Math.round(toman) }
  } catch (e) { return await fail(e instanceof HttpError ? e.message : 'اتصال به سرویس نرخ ناموفق بود.') }
}

export async function saveRateConfig(db, b, { userId = null } = {}) {
  v.obj(b)
  if (b.mode !== undefined) { if (!['manual', 'auto'].includes(b.mode)) throw new HttpError(400, 'حالت نامعتبر است.', { mode: 'نامعتبر' }); await put(db, 'mode', b.mode) }
  if (b.url !== undefined) { const u = String(b.url).trim(); if (u) checkUrl(u); await put(db, 'url', u) }
  if (b.path !== undefined) await put(db, 'path', v.optStr(b.path, 'path', { max: 120 }))
  if (b.unit !== undefined) { if (!['toman', 'rial'].includes(b.unit)) throw new HttpError(400, 'واحد نامعتبر است.', { unit: 'نامعتبر' }); await put(db, 'unit', b.unit) }
  if (b.interval !== undefined) await put(db, 'interval', v.int(b.interval, 'interval', { min: 5, max: 1440, label: 'فاصله به‌روزرسانی (دقیقه)' }))
  if (b.maxJump !== undefined) await put(db, 'maxJump', v.int(b.maxJump, 'maxJump', { min: 0, max: 100, label: 'سقف جهش' }))
  if (b.mode === 'auto' && !(await get(db, 'url'))) throw new HttpError(400, 'برای حالت خودکار، آدرس API لازم است.', { url: 'لازم است' })
  // ثبت دستی نرخ (و تغییر پله‌ی گرد کردن) → قیمت‌ها فوراً دوباره محاسبه می‌شوند.
  const step = normStep(b.step)
  let applied = null
  if (b.value !== undefined && b.value !== '' && b.value !== null) applied = await applyRate(db, v.num(b.value, 'value', { min: 0, label: 'نرخ دلار' }), { step, event: 'manual', source: 'دستی', userId })
  else if (step !== undefined) { await put(db, 'step', step); const cur = await getRate(db); if (cur.value) applied = await applyRate(db, cur.value, { step, event: 'step', source: 'پله گرد کردن', userId }) }
  return { ...(await getRate(db)), applied }
}

// زمان‌بند: هر دقیقه بررسی می‌کند و در حالت خودکار پس از گذشت فاصله، نرخ را می‌گیرد.
export function startRateScheduler(db, log = console) {
  const tick = async () => {
    try {
      const r = await getRate(db)
      if (r.mode !== 'auto' || !r.url) return
      if (r.updatedAt && Date.now() - Date.parse(r.updatedAt) < r.interval * 60_000) return
      if (Date.now() - r.attemptAt < 5 * 60_000) return // پس از خطا هر ۵ دقیقه یک‌بار تلاش مجدد
      const out = await fetchRate(db)
      if (!out.ok) log.warn('[rate]', out.error)
    } catch (e) { log.error('[rate]', e) }
  }
  const t = setInterval(tick, 60_000)
  t.unref()
  setTimeout(tick, 5000).unref() // بلافاصله پس از راه‌اندازی هم بررسی کن
  return t
}
