// کارت ۴.۷ — محاسبهٔ هزینهٔ ارسال و لایهٔ ارائه‌دهنده (پست/تیپاکس/باربری).
//
// اصل طراحی: همهٔ سفارش‌ها و نقل‌وانتقال‌های آینده از همین یک جا قیمت می‌گیرند؛ این لایه روی
// یک «ارائه‌دهندهٔ قابل تعویض» (src/providers/shipping/<نام>.js) سوار است و اگر آن سرویس از دسترس
// خارج شد، بی‌صدا به هزینهٔ پایهٔ تنظیمات فروشگاه برمی‌گردد تا ثبت سفارش هرگز از کار نیفتد.
// تحویل حضوری (pickup) و آستانهٔ «ارسال رایگان» سیاست خودِ فروشگاه است و همیشه بر نرخ ارائه‌دهنده مقدم است.
import { getSettings } from './settings.js'
import { shippingFor } from './pricing.js'

export const SHIP_METHODS = ['post', 'tipax', 'barbari', 'pickup']
export const SHIP_LABELS = {
  post: 'ارسال به نشانی (پست)',
  tipax: 'تیپاکس',
  barbari: 'باربری',
  pickup: 'تحویل حضوری از فروشگاه',
}
const DELIVERY_METHODS = SHIP_METHODS.filter((m) => m !== 'pickup')

// خروجی ارائه‌دهنده قبل از اعتماد اعتبارسنجی می‌شود؛ روش ناشناخته یا مبلغ خوب دور ریخته می‌شود.
const validOffer = (o) => !!o && DELIVERY_METHODS.includes(o.method) && Number.isInteger(o.cost) && o.cost >= 0 && o.cost <= 1_000_000_000

/**
 * پیش‌نمایش همهٔ روش‌های ارسال برای یک مقصد/مبلغ.
 * خروجی: { provider: { name, test, label }, free, fallback, offers: [{ method, label, cost, eta, available }] }
 *  • free: آستانهٔ ارسال رایگانِ تنظیمات برقرار است (هزینهٔ همهٔ روش‌ها صفر می‌شود)
 *  • fallback: ارائه‌دهنده در دسترس نبود و از هزینهٔ پایهٔ تنظیمات استفاده شد (برای بررسی در UI/Admin)
 */
export async function quoteShipping({ db, providers }, { subtotal = 0, shipMethod = 'post', province = '', city = '' } = {}) {
  const st = await getSettings(db)
  const free = st.freeShippingFrom > 0 && subtotal >= st.freeShippingFrom
  const p = providers?.shipping
  const provider = { name: p?.name || 'none', test: !p ? false : !!p.test, label: p?.label || null }
  if (shipMethod === 'pickup') {
    return { provider, free, fallback: false, offers: [{ method: 'pickup', label: SHIP_LABELS.pickup, cost: 0, eta: null, available: true }] }
  }
  let offers = null
  let fallback = false
  try {
    const raw = await p?.quote({ subtotal, province, city, baseFee: st.shippingFee })
    if (Array.isArray(raw)) offers = raw.filter(validOffer)
  } catch {
    console.error('[shipping] quote failed; falling back to settings shippingFee')
  }
  if (!offers || !offers.length) {
    // سرویس در دسترس نیست/خروجی خراب داد → هزینهٔ پایهٔ تنظیمات (رفتار قدیمی فروشگاه) برای همهٔ روش‌ها
    fallback = true
    const flat = shippingFor(st, subtotal, 'post')
    offers = DELIVERY_METHODS.map((m) => ({ method: m, label: SHIP_LABELS[m], cost: flat, eta: null, available: true }))
  }
  const all = [...offers.map((o) => ({ ...o, label: o.label || SHIP_LABELS[o.method] }))]
  if (!all.some((o) => o.method === 'pickup')) all.push({ method: 'pickup', label: SHIP_LABELS.pickup, cost: 0, eta: null, available: true })
  if (free) for (const o of all) o.cost = 0
  return { provider, free, fallback, offers: all }
}

/** هزینهٔ نهاییِ یک روش مشخص (همان چیزی که در سفارش ثبت می‌شود). */
export async function shippingCostFor(deps, { subtotal, shipMethod, province = '', city = '' } = {}) {
  if (shipMethod === 'pickup') return 0
  const q = await quoteShipping(deps, { shipMethod, subtotal, province, city })
  const hit = q.offers.find((o) => o.method === shipMethod && o.available !== false)
  if (hit) return hit.cost
  return shippingFor(await getSettings(deps.db), subtotal, shipMethod)
}

// کارت ۴.۸ — رهگیری مرسوله: فقط ارائه‌دهنده‌ای که «track» پیاده کرده باشد وضعیت برمی‌گرداند.
// خروجی ارائه‌دهنده هرگز بی‌اعتبار اعتماد نمی‌شود؛ خطای سرویس هم صرفاً «در دسترس نیست» است
// و هرگز پاسخ پیگیری سفارش را نمی‌شکند. برچسب test صادقانه به کلاینت می‌رسد.
const cleanEvent = (e) => {
  if (!e || typeof e.title !== 'string' || !e.title.trim() || typeof e.at !== 'string' || Number.isNaN(Date.parse(e.at))) return null
  const out = { title: e.title.trim().slice(0, 200), at: e.at }
  if (typeof e.note === 'string' && e.note.trim()) out.note = e.note.trim().slice(0, 200)
  return out
}

/**
 * وضعیت مرسوله برای یک کد رهگیری.
 * خروجی: null (ارائه‌دهنده رهگیری ندارد/کد ثبت نشده) یا
 * { code, provider: { name, test, label }, events: [{ title, at, note? }], unavailable }
 */
export async function trackShipment(providers, { code, shipMethod = '', status = '', shippedAt = '' } = {}) {
  const p = providers?.shipping
  if (!code || typeof p?.track !== 'function') return null
  const provider = { name: p.name || 'unknown', test: !!p.test, ...(p.label ? { label: p.label } : {}) }
  try {
    const raw = await p.track({ code, method: shipMethod, status, shippedAt })
    const list = Array.isArray(raw) ? raw : raw?.events
    return { code, provider, events: (Array.isArray(list) ? list : []).map(cleanEvent).filter(Boolean).slice(0, 20), unavailable: false }
  } catch (e) {
    console.error('[shipping] track failed:', e?.message || e)
    return { code, provider, events: [], unavailable: true }
  }
}
