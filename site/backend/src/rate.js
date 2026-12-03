import { HttpError } from './http.js'
import { v, normDigits } from './validate.js'
import { tx } from './db.js'

// نرخ دلار (تومان). قیمت محصولاتِ دلاری = قیمت دلاری × نرخ، گردشده به «پله» (پیش‌فرض ۱٬۰۰۰ تومان).
// قیمت تومانی در ستون‌های price/old_price کش می‌شود تا فیلتر، مرتب‌سازی و سفارش مثل قبل کار کنند؛
// با هر تغییر نرخ، همه ردیف‌های دلاری در یک تراکنش دوباره محاسبه می‌شوند.
export const DEFAULT_SOURCE = { url: 'https://nerkh.jahankhahan.shop/data/live.json', path: 'rates.dollar', unit: 'toman', name: 'نرخ‌سنج' }
const KEYS = { attemptAt: 'rate.attemptAt', value: 'rate.value', mode: 'rate.mode', url: 'rate.url', path: 'rate.path', unit: 'rate.unit', interval: 'rate.interval', maxJump: 'rate.maxJump', step: 'rate.step', updatedAt: 'rate.updatedAt', error: 'rate.error' }
// پیش‌فرض: خودکار، هر ۶۰ دقیقه، از API رایگان و بدون کلید «نرخ‌سنج» (به‌روزرسانی هر دقیقه، حداکثر یک درخواست در دقیقه).
const DEF = { value: '0', mode: 'auto', url: DEFAULT_SOURCE.url, path: DEFAULT_SOURCE.path, unit: DEFAULT_SOURCE.unit, interval: '60', maxJump: '20', step: '1000', updatedAt: '', error: '', attemptAt: '' }

const get = async (db, k) => (await db.prepare('SELECT value FROM settings WHERE key = ?').get(KEYS[k]))?.value ?? DEF[k]
const put = (db, k, val) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(KEYS[k], String(val))

export const toToman = (usd, rate, step) => Math.round((usd * rate) / step) * step

export async function getRate(db) {
  // همهٔ کلیدهای نرخ با یک پرسش خوانده می‌شوند
  const rows = await db.prepare("SELECT key, value FROM settings WHERE key LIKE 'rate.%'").all()
  const m = new Map(rows.map((r) => [r.key, r.value]))
  const g = (k) => m.get(KEYS[k]) ?? DEF[k]
  const linked = await db.prepare('SELECT COUNT(*) n FROM products WHERE price_usd IS NOT NULL').get()
  return {
    value: Number(g('value')) || 0, mode: g('mode'), url: g('url'), path: g('path'), unit: g('unit'),
    interval: Number(g('interval')), maxJump: Number(g('maxJump')), step: Number(g('step')) || 1000,
    updatedAt: g('updatedAt') || null, error: g('error') || null,
    stale: !!(g('mode') === 'auto' && g('updatedAt') && Date.now() - Date.parse(g('updatedAt')) > Math.max(Number(g('interval')), 5) * 3 * 60_000),
    sourceName: g('url') === DEFAULT_SOURCE.url ? DEFAULT_SOURCE.name : null,
    attemptAt: Number(g('attemptAt')) || 0,
    linkedProducts: linked.n,
  }
}
export const publicRate = async (db) => { const r = await getRate(db); return { usdRate: r.value || undefined, rateUpdatedAt: r.updatedAt || undefined, rateSource: r.sourceName || undefined } }

// ثبت نرخ جدید و محاسبه‌ی دوباره‌ی قیمت همه‌ی کالاهای دلاری (اتمی).
export async function applyRate(db, value, { step } = {}) {
  if (!Number.isFinite(value) || value < 1000 || value > 100_000_000) throw new HttpError(400, 'نرخ دلار نامعتبر است (به تومان، بین ۱٬۰۰۰ تا ۱۰۰٬۰۰۰٬۰۰۰).', { value: 'نامعتبر' })
  const st = step ?? (Number(await get(db, 'step')) || 1000)
  await tx(db, async () => {
    await put(db, 'value', value); await put(db, 'step', st); await put(db, 'updatedAt', new Date().toISOString()); await put(db, 'error', '')
    // پارامترها صریحاً float8 هستند تا PostgreSQL نوع آن‌ها را حدس نزند
    await db.prepare('UPDATE products SET price = CAST(ROUND(price_usd * ?::float8 / ?::float8) AS BIGINT) * ?::bigint WHERE price_usd IS NOT NULL').run(value, st, st)
    await db.prepare('UPDATE products SET old_price = CAST(ROUND(old_price_usd * ?::float8 / ?::float8) AS BIGINT) * ?::bigint WHERE old_price_usd IS NOT NULL').run(value, st, st)
    await db.prepare('UPDATE product_variants SET price = CAST(ROUND(price_usd * ?::float8 / ?::float8) AS BIGINT) * ?::bigint WHERE price_usd IS NOT NULL').run(value, st, st)
  })
}

// ---- دریافت خودکار از یک API ----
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
  const fail = async (msg) => { await put(db, 'error', `${new Date().toISOString()} — ${msg}`); return { ok: false, error: msg } }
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
    await applyRate(db, Math.round(toman))
    return { ok: true, value: Math.round(toman) }
  } catch (e) { return await fail(e instanceof HttpError ? e.message : 'اتصال به سرویس نرخ ناموفق بود.') }
}

export async function saveRateConfig(db, b) {
  v.obj(b)
  if (b.mode !== undefined) { if (!['manual', 'auto'].includes(b.mode)) throw new HttpError(400, 'حالت نامعتبر است.', { mode: 'نامعتبر' }); await put(db, 'mode', b.mode) }
  if (b.url !== undefined) { const u = String(b.url).trim(); if (u) checkUrl(u); await put(db, 'url', u) }
  if (b.path !== undefined) await put(db, 'path', v.optStr(b.path, 'path', { max: 120 }))
  if (b.unit !== undefined) { if (!['toman', 'rial'].includes(b.unit)) throw new HttpError(400, 'واحد نامعتبر است.', { unit: 'نامعتبر' }); await put(db, 'unit', b.unit) }
  if (b.interval !== undefined) await put(db, 'interval', v.int(b.interval, 'interval', { min: 5, max: 1440, label: 'فاصله به‌روزرسانی (دقیقه)' }))
  if (b.maxJump !== undefined) await put(db, 'maxJump', v.int(b.maxJump, 'maxJump', { min: 0, max: 100, label: 'سقف جهش' }))
  if (b.mode === 'auto' && !(await get(db, 'url'))) throw new HttpError(400, 'برای حالت خودکار، آدرس API لازم است.', { url: 'لازم است' })
  // ثبت دستی نرخ (و تغییر پله‌ی گرد کردن) → قیمت‌ها فوراً دوباره محاسبه می‌شوند.
  const step = b.step !== undefined ? v.int(b.step, 'step', { min: 1, max: 100000, label: 'پله گرد کردن' }) : undefined
  if (b.value !== undefined && b.value !== '' && b.value !== null) await applyRate(db, v.num(b.value, 'value', { min: 0, label: 'نرخ دلار' }), { step })
  else if (step !== undefined) { await put(db, 'step', step); const cur = await getRate(db); if (cur.value) await applyRate(db, cur.value, { step }) }
  return getRate(db)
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
