import { HttpError } from './http.js'
import { normDigits } from './validate.js'
import { getSettings } from './settings.js'
import { likeEsc } from './search.js'

// گزارش داشبورد مدیریتی (کارت ۴.۱). همهٔ اعداد از جدول‌های orders / order_items خوانده می‌شوند.
//
// تعریف‌ها:
// - «فروش» = جمع مبلغ نهایی (orders.total) سفارش‌های غیرلغوشده؛ پرداخت‌شده‌ها جداگانه هم گزارش می‌شوند.
// - مرجوعی‌ها در این گزارش از فروش کم نمی‌شوند (گزارش جدا در کارت‌های بعدی).
// - روزها و بازه‌ها به وقت تهران حساب می‌شوند (نه UTC)؛ ورودی/خروجی تاریخ میلادی YYYY-MM-DD است.

export const REPORT_TZ = 'Asia/Tehran'
export const MAX_RANGE_DAYS = 366
export const TOP_LIMIT = 10
const DAY_MS = 86_400_000

// بازهٔ سفارش‌ها به‌صورت نیمه‌باز [from 00:00, to+1 00:00) به وقت تهران؛ $1 = from و $2 = to
const IN_RANGE = `o.created_at >= ($1::date)::timestamp AT TIME ZONE '${REPORT_TZ}' AND o.created_at < (($2::date) + 1)::timestamp AT TIME ZONE '${REPORT_TZ}'`

/** تاریخ YYYY-MM-DD (ارقام فارسی هم پذیرفته می‌شود) را اعتبارسنجی می‌کند؛ تاریخ ناموجود (مثل 2026-02-30) رد می‌شود. */
export function parseDay(x, field) {
  const s = normDigits(String(x ?? '')).trim()
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  const d = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  const ok = d && d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]
  if (!ok || +m[1] < 2000 || +m[1] > 2100) throw new HttpError(400, 'تاریخ نامعتبر است (قالب: 2026-12-31).', { [field]: 'تاریخ نامعتبر است.' })
  return s
}

const dayMs = (s) => Date.parse(`${s}T00:00:00Z`)
const dayStr = (ms) => new Date(ms).toISOString().slice(0, 10)
export const daysBetween = (from, to) => Math.round((dayMs(to) - dayMs(from)) / DAY_MS) + 1

/** بازهٔ مقایسه: به همان طول، بلافاصله قبل از بازهٔ فعلی */
export function previousRange(from, to) {
  const n = daysBetween(from, to)
  return { from: dayStr(dayMs(from) - n * DAY_MS), to: dayStr(dayMs(from) - DAY_MS) }
}

/** اعتبارسنجی ورودی؛ اگر from/to نیامده باشد ۳۰ روز اخیر (تا امروز تهران) برمی‌گردد. */
export async function resolveRange(db, query = {}) {
  const hasFrom = query.from != null && query.from !== ''
  const hasTo = query.to != null && query.to !== ''
  if (hasFrom !== hasTo) throw new HttpError(400, 'هر دو تاریخ شروع و پایان لازم است.', { [hasFrom ? 'to' : 'from']: 'الزامی است.' })
  let from, to
  if (hasFrom) {
    from = parseDay(query.from, 'from'); to = parseDay(query.to, 'to')
  } else {
    to = (await db.query(`SELECT to_char((now() AT TIME ZONE '${REPORT_TZ}')::date, 'YYYY-MM-DD') AS d`)).rows[0].d
    from = dayStr(dayMs(to) - 29 * DAY_MS)
  }
  if (from > to) throw new HttpError(400, 'تاریخ شروع نباید بعد از پایان باشد.', { from: 'بعد از تاریخ پایان است.' })
  if (daysBetween(from, to) > MAX_RANGE_DAYS) throw new HttpError(400, `بازه حداکثر ${MAX_RANGE_DAYS} روز است.`, { to: 'بازه بیش از حد بزرگ است.' })
  return { from, to }
}

async function summary(db, { from, to }) {
  const s = (await db.query(
    `SELECT COUNT(*) FILTER (WHERE o.status <> 'cancelled') AS orders,
            COALESCE(SUM(o.total) FILTER (WHERE o.status <> 'cancelled'), 0) AS sales,
            COUNT(*) FILTER (WHERE o.status <> 'cancelled' AND o.payment_status = 'paid') AS paid_orders,
            COALESCE(SUM(o.total) FILTER (WHERE o.status <> 'cancelled' AND o.payment_status = 'paid'), 0) AS paid_sales,
            COUNT(*) FILTER (WHERE o.status = 'cancelled') AS cancelled_orders
       FROM orders o WHERE ${IN_RANGE}`, [from, to])).rows[0]
  return {
    orders: s.orders, sales: s.sales, avgOrder: s.orders ? Math.round(s.sales / s.orders) : 0,
    paidOrders: s.paid_orders, paidSales: s.paid_sales, cancelledOrders: s.cancelled_orders,
  }
}

const STATUSES = ['pending', 'confirmed', 'shipped', 'delivered', 'cancelled']

export async function getDashboard(db, query = {}) {
  const range = await resolveRange(db, query)
  const { from, to } = range
  const prev = previousRange(from, to)

  const [current, previous, byStatus, daily, top] = await Promise.all([
    summary(db, range),
    summary(db, prev),
    db.query(`SELECT o.status, COUNT(*) AS n, COALESCE(SUM(o.total), 0) AS amount FROM orders o WHERE ${IN_RANGE} GROUP BY o.status`, [from, to]),
    // یک ردیف برای هر روز بازه (روزهای بدون سفارش صفر)
    db.query(
      `SELECT to_char($1::date + g, 'YYYY-MM-DD') AS day, COALESCE(x.orders, 0) AS orders, COALESCE(x.sales, 0) AS sales
         FROM generate_series(0, $2::date - $1::date) g
         LEFT JOIN (SELECT (o.created_at AT TIME ZONE '${REPORT_TZ}')::date AS day, COUNT(*) AS orders, SUM(o.total) AS sales
                      FROM orders o WHERE o.status <> 'cancelled' AND ${IN_RANGE} GROUP BY 1) x ON x.day = $1::date + g
        ORDER BY g`, [from, to]),
    // پرفروش‌ترین: بر اساس تعداد فروخته‌شده در سفارش‌های غیرلغوشده (محصول حذف‌شده با نام ثبت‌شده در سفارش نگه داشته می‌شود)
    db.query(
      `SELECT MAX(oi.product_id) AS product_id, MIN(oi.name) AS name, SUM(oi.qty) AS qty, SUM(oi.price * oi.qty) AS revenue
         FROM order_items oi JOIN orders o ON o.id = oi.order_id
        WHERE o.status <> 'cancelled' AND ${IN_RANGE}
        GROUP BY COALESCE(oi.product_id::text, 'n:' || oi.name)
        ORDER BY qty DESC, revenue DESC, name LIMIT ${TOP_LIMIT}`, [from, to]),
  ])

  const st = new Map(byStatus.rows.map((r) => [r.status, r]))
  return {
    range: { from, to, days: daysBetween(from, to), timezone: REPORT_TZ },
    previousRange: prev,
    totals: current,
    previousTotals: previous,
    statuses: STATUSES.map((status) => ({ status, count: st.get(status)?.n ?? 0, amount: st.get(status)?.amount ?? 0 })),
    daily: daily.rows.map((r) => ({ day: r.day, orders: r.orders, sales: r.sales })),
    topProducts: top.rows.map((r) => ({ productId: r.product_id, name: r.name, qty: r.qty, revenue: r.revenue })),
    hasData: current.orders + current.cancelledOrders > 0,
  }
}

/* ================= کارت ۴.۲ — گزارش موجودی و هشدار کمبود =================
   هر ردیف یک «واحد شمارش‌پذیر» است: محصول ساده (بدون مدل) یا یک مدل.
   محصول چندمدلی در سطح خودش گزارش نمی‌شود چون موجودی روی مدل‌هایش ثبت می‌شود.
   فقط موجودی عددی ردیابی می‌شود؛ stock = NULL یعنی «موجود/ناموجود» بیشتر. */

const BASE_ITEMS = `
  SELECT p.id AS product_id, NULL::integer AS variant_id, ''::text AS variant_name,
         p.name, p.sku, p.image, p.slug, p.stock, p.in_stock
    FROM products p
   WHERE NOT EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id)
  UNION ALL
  SELECT v.product_id, v.id, v.name, p.name, p.sku, p.image, p.slug, v.stock, v.in_stock
    FROM product_variants v JOIN products p ON p.id = v.product_id`

export const INVENTORY_FILTERS = ['all', 'low', 'out', 'untracked']
export const INVENTORY_SORTS = ['priority', 'stock_asc', 'stock_desc', 'name']

/** وضعیت یک ردیف: out (ناموجود) | low (کم‌موجودی) | ok | untracked (بدون ردیابی عددی) */
export function inventoryStatus(stock, inStock, threshold) {
  if (stock == null) return inStock ? 'untracked' : 'out'
  if (stock === 0) return 'out'
  return threshold > 0 && stock <= threshold ? 'low' : 'ok'
}

const clampInt = (x, dflt, min, max) => {
  const n = Number(normDigits(String(x ?? '').trim()))
  return Number.isInteger(n) && n >= min && n <= max ? n : dflt
}

/** گزارش موجودی؛ پارامترها: filter (all|low|out|untracked)، q، sort، limit، page */
export async function getInventory(db, query = {}) {
  const st = await getSettings(db)
  const threshold = Number(st.lowStockThreshold) || 0
  const thParam = threshold > 0 ? threshold : -1 // آستانهٔ ۰ یعنی هشدار کمبود خاموش است

  const filter = INVENTORY_FILTERS.includes(String(query.filter ?? '')) ? String(query.filter) : 'all'
  const sort = INVENTORY_SORTS.includes(String(query.sort ?? '')) ? String(query.sort) : 'priority'
  const q = String(query.q ?? '').trim().slice(0, 60)
  const limit = clampInt(query.limit, 100, 1, 500)
  const page = clampInt(query.page, 1, 1, 100_000)

  // شمارش کل (روی همهٔ ردیف‌ها، مستقل از فیلتر)
  const counts = (await db.query(
    `SELECT COUNT(*)::int AS all_rows, COUNT(*) FILTER (WHERE x.stock IS NOT NULL)::int AS tracked,
            COUNT(*) FILTER (WHERE x.stock IS NOT NULL AND x.stock > 0 AND x.stock <= $1)::int AS low,
            COUNT(*) FILTER (WHERE x.stock = 0 OR (x.stock IS NULL AND x.in_stock = 0))::int AS out,
            COUNT(*) FILTER (WHERE x.stock IS NULL AND x.in_stock = 1)::int AS untracked
       FROM (${BASE_ITEMS}) x`, [thParam])).rows[0]

  // پارامترها به‌ترتیب ظاهر شدن در SQL شماره‌گذاری می‌شوند؛ $1 فقط وقتی اضافه می‌شود که واقعاً استفاده شود
  const params = []
  let thRef = null
  const useTh = () => { if (!thRef) { params.push(thParam); thRef = `$${params.length}` } return thRef }

  const where = []
  if (filter === 'low') where.push(`x.stock IS NOT NULL AND x.stock > 0 AND x.stock <= ${useTh()}`)
  else if (filter === 'out') where.push('(x.stock = 0 OR (x.stock IS NULL AND x.in_stock = 0))')
  else if (filter === 'untracked') where.push('x.stock IS NULL AND x.in_stock = 1')
  if (q) {
    params.push(`%${likeEsc(q)}%`)
    const p = `$${params.length}`
    where.push(`(x.name ILIKE ${p} ESCAPE '\\' OR x.sku ILIKE ${p} ESCAPE '\\' OR x.slug ILIKE ${p} ESCAPE '\\' OR x.variant_name ILIKE ${p} ESCAPE '\\')`)
  }
  const cond = where.length ? ` WHERE ${where.join(' AND ')}` : ''
  const filtered = (await db.query(`SELECT COUNT(*)::int AS n FROM (${BASE_ITEMS}) x${cond}`, params)).rows[0].n

  const ORDERS = {
    priority: `CASE WHEN x.stock = 0 OR (x.stock IS NULL AND x.in_stock = 0) THEN 0
                     WHEN x.stock IS NOT NULL AND x.stock <= ${useTh()} THEN 1
                     WHEN x.stock IS NOT NULL THEN 2 ELSE 3 END, x.stock ASC NULLS LAST, x.name ASC`,
    stock_asc: 'x.stock ASC NULLS LAST, x.name ASC',
    stock_desc: 'x.stock DESC NULLS LAST, x.name ASC',
    name: 'x.name ASC, x.variant_name ASC',
  }
  params.push(limit, (page - 1) * limit)
  const rows = (await db.query(
    `SELECT x.* FROM (${BASE_ITEMS}) x${cond} ORDER BY ${ORDERS[sort]} LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params)).rows

  return {
    threshold,
    counts: { all: counts.all_rows, tracked: counts.tracked, low: counts.low, out: counts.out, untracked: counts.untracked },
    filter, sort, q, page, limit, total: filtered, pages: Math.max(1, Math.ceil(filtered / limit)),
    hasAlert: counts.low > 0,
    items: rows.map((r) => ({
      productId: r.product_id, variantId: r.variant_id, variantName: r.variant_name || null,
      name: r.name, sku: r.sku || '', image: r.image || undefined, slug: r.slug,
      stock: r.stock, inStock: r.in_stock === 1, status: inventoryStatus(r.stock, r.in_stock === 1, threshold),
    })),
  }
}

const parseId = (x, field) => {
  if (x == null || x === '') return null
  const n = Number(normDigits(String(x).trim()))
  if (!Number.isInteger(n) || n < 1) throw new HttpError(400, 'شناسه نامعتبر است.', { [field]: 'شناسه نامعتبر است.' })
  return n
}

const REASONS = ['order', 'order_cancel', 'manual']

/** تاریخچه تغییرات موجودی؛ پارامترها: productId، variantId، reason، limit، offset */
export async function getStockMovements(db, query = {}) {
  const productId = parseId(query.productId, 'productId')
  const variantId = parseId(query.variantId, 'variantId')
  const reason = REASONS.includes(String(query.reason ?? '')) ? String(query.reason) : null
  const limit = clampInt(query.limit, 50, 1, 200)
  const offset = clampInt(query.offset, 0, 0, 1_000_000)

  const where = []
  const params = []
  const add = (col, val) => { params.push(val); where.push(`${col} = $${params.length}`) }
  if (productId != null) add('m.product_id', productId)
  if (variantId != null) add('m.variant_id', variantId)
  if (reason) add('m.reason', reason)
  const cond = where.length ? ` WHERE ${where.join(' AND ')}` : ''

  const total = (await db.query(`SELECT COUNT(*)::int AS n FROM stock_movements m${cond}`, params)).rows[0].n
  params.push(limit, offset)
  const rows = (await db.query(
    `SELECT m.id, m.product_id, m.variant_id, m.variant_name, p.name AS product_name, p.sku,
            m.old_stock, m.new_stock, m.delta, m.reason, m.note, m.created_at,
            m.order_id, o.code AS order_code, m.user_id, u.name AS user_name
       FROM stock_movements m
       JOIN products p ON p.id = m.product_id
       LEFT JOIN orders o ON o.id = m.order_id
       LEFT JOIN users u ON u.id = m.user_id
      ${cond}
      ORDER BY m.id DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}`, params)).rows

  return {
    total, limit, offset,
    items: rows.map((r) => ({
      id: r.id, productId: r.product_id, variantId: r.variant_id, variantName: r.variant_name || null,
      productName: r.product_name, sku: r.sku || '',
      oldStock: r.old_stock, newStock: r.new_stock, delta: r.delta,
      reason: r.reason, note: r.note, createdAt: r.created_at,
      orderId: r.order_id, orderCode: r.order_code || null,
      userId: r.user_id, userName: r.user_name || null,
    })),
  }
}
