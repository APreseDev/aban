import { notify } from './notify.js'
import { getSettings } from './settings.js'

// اعلان «موجود شد» و «کاهش قیمت» + یادآوری سبد رها شده. کارگر دوره‌ای (هر دقیقه) و تابع‌های قابل‌تست.
// هر اعلان با یک UPDATE اتمیک «ادعا» می‌شود، پس چند نمونهٔ سرور یا اجرای هم‌زمان هرگز دوبار پیامک نمی‌دهند.
const link = (config, slug) => (config.siteUrl ? `\n${config.siteUrl}/product/${encodeURIComponent(slug)}/` : '')

export async function runAlerts(deps) {
  const { db, config } = deps
  const st = await getSettings(db)
  const rows = await db.prepare(`SELECT a.id, a.kind, a.phone, a.base_price, p.name, p.slug, p.price, p.in_stock, p.stock, v.name AS vname, v.price AS vprice, v.in_stock AS vin, v.stock AS vstock, a.variant_id
    FROM product_alerts a JOIN products p ON p.id = a.product_id LEFT JOIN product_variants v ON v.id = a.variant_id WHERE a.notified_at IS NULL ORDER BY a.id LIMIT 500`).all()
  const out = { stock: 0, price: 0 }
  for (const a of rows) {
    const hasV = a.variant_id != null
    const price = hasV ? a.vprice : a.price
    const avail = hasV ? a.vin === 1 && (a.vstock == null || a.vstock > 0) : a.in_stock === 1 && (a.stock == null || a.stock > 0)
    const name = a.name + (a.vname ? ` — ${a.vname}` : '')
    let text
    if (a.kind === 'stock' && avail) text = `${st.name}: «${name}» دوباره موجود شد.${link(config, a.slug)}`
    else if (a.kind === 'price' && price != null && price < a.base_price) text = `${st.name}: قیمت «${name}» کاهش یافت (${Number(price).toLocaleString('fa-IR')} تومان).${link(config, a.slug)}`
    else continue
    const claimed = await db.prepare('UPDATE product_alerts SET notified_at = now() WHERE id = ? AND notified_at IS NULL RETURNING id').get(a.id)
    if (!claimed) continue
    await notify(deps, { kind: `alert-${a.kind}`, phone: a.phone, text })
    out[a.kind]++
  }
  return out
}

export async function runCartReminders(deps) {
  const { db, config } = deps
  const st = await getSettings(db)
  if (!st.cartReminderHours) return 0
  const rows = await db.prepare(`SELECT c.user_id, c.items, c.updated_at, u.phone, u.email FROM carts c JOIN users u ON u.id = c.user_id
    WHERE c.reminded_at IS NULL AND c.total > 0 AND c.updated_at < now() - (? * interval '1 hour') AND c.updated_at > now() - interval '7 days'
      AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.user_id = c.user_id AND o.created_at > c.updated_at) LIMIT 200`).all(st.cartReminderHours)
  let n = 0
  for (const c of rows) {
    // شرط زمان دوباره بررسی می‌شود (نه مقایسهٔ برابری timestamp: درایور میکروثانیه را به میلی‌ثانیه گرد می‌کند)؛ سبدی که در این فاصله تغییر کرده ادعا نمی‌شود
    const claimed = await db.prepare("UPDATE carts SET reminded_at = now() WHERE user_id = ? AND reminded_at IS NULL AND updated_at < now() - (? * interval '1 hour') RETURNING user_id").get(c.user_id, st.cartReminderHours)
    if (!claimed) continue
    let count = 0
    try { count = JSON.parse(c.items).reduce((s, x) => s + (x.qty || 0), 0) } catch { /* */ }
    await notify(deps, { kind: 'cart-reminder', phone: c.phone, email: c.email, subject: `${st.name}: سبد خرید شما`, text: `${st.name}: ${count ? `${count.toLocaleString('fa-IR')} کالا` : 'کالاهایی'} در سبد خرید شما منتظر است.${config.siteUrl ? `\n${config.siteUrl}/cart/` : ''}` })
    n++
  }
  return n
}

export function startAlertScheduler(deps) {
  let busy = false
  const tick = async () => {
    if (busy) return
    busy = true
    try { await runAlerts(deps); await runCartReminders(deps) } catch (e) { console.error('[alerts]', e) } finally { busy = false }
  }
  const t = setInterval(tick, 60_000)
  t.unref()
  return () => clearInterval(t)
}
