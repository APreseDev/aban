import { HttpError, limiter } from '../http.js'
import { v } from '../validate.js'
import { priceCart } from '../pricing.js'

// اشتراک «موجود شد» و «کاهش قیمت» + ذخیرهٔ سبد کاربر واردشده (برای یادآوری سبد رها شده).
// اعلان فقط یک بار ارسال می‌شود (alerts.js)؛ برای هر شماره حداکثر ۲۰ اشتراک باز.
export function registerAlerts(r, { db, config, needUser }) {
  const aLimit = limiter(config.limits.alerts, 'alerts')
  const cLimit = limiter(config.limits.cart, 'cart')

  r.post('/api/products/:slug/alerts', aLimit, async (ctx) => {
    const b = v.obj(ctx.body)
    if (!['stock', 'price'].includes(b.kind)) throw new HttpError(400, 'نوع اعلان نامعتبر است.', { kind: 'stock یا price' })
    const p = await db.prepare('SELECT id, price, in_stock, stock FROM products WHERE slug = ?').get(ctx.params.slug)
    if (!p) throw new HttpError(404, 'محصول پیدا نشد.')
    const phone = v.phone(b.phone ?? ctx.user?.phone)
    let variantId = null, price = p.price, avail = p.in_stock === 1 && (p.stock == null || p.stock > 0)
    const variants = await db.prepare('SELECT * FROM product_variants WHERE product_id = ?').all(p.id)
    if (variants.length) {
      variantId = v.int(b.variantId, 'variantId', { min: 1, label: 'مدل' })
      const vr = variants.find((x) => x.id === variantId)
      if (!vr) throw new HttpError(400, 'مدل نامعتبر است.', { variantId: 'مدل نامعتبر است.' })
      price = vr.price; avail = vr.in_stock === 1 && (vr.stock == null || vr.stock > 0)
    }
    if (b.kind === 'stock' && avail) throw new HttpError(409, 'این کالا الان موجود است.')
    if (b.kind === 'price' && !avail) throw new HttpError(409, 'برای کالای ناموجود، اعلان «موجود شد» را فعال کنید.')
    const open = (await db.prepare('SELECT COUNT(*) AS n FROM product_alerts WHERE phone = ? AND notified_at IS NULL').get(phone)).n
    if (open >= 20) throw new HttpError(429, 'برای این شماره بیش از حد اعلان فعال است.')
    try {
      await db.prepare('INSERT INTO product_alerts (product_id, variant_id, kind, phone, user_id, base_price) VALUES (?, ?, ?, ?, ?, ?)').run(p.id, variantId, b.kind, phone, ctx.user?.id ?? null, price)
    } catch (e) { if (e.code === '23505') { ctx.status = 200; return { ok: true, message: 'این اعلان قبلاً برای شما فعال شده است.' } } throw e }
    ctx.status = 201
    return { ok: true, message: b.kind === 'stock' ? 'وقتی موجود شد پیامک می‌شود.' : 'اگر قیمت کاهش یابد پیامک می‌شود.' }
  })

  // سبد کاربر واردشده؛ هر تغییر واقعی زمان آخرین فعالیت را تازه می‌کند (همگام‌سازی تکراریِ بدون تغییر نه)
  r.put('/api/cart', needUser, cLimit, async (ctx) => {
    const b = v.obj(ctx.body)
    if (!Array.isArray(b.items) || !b.items.length) { await db.prepare('DELETE FROM carts WHERE user_id = ?').run(ctx.user.id); return { ok: true } }
    const items = b.items.slice(0, 50).map((i, k) => ({ productId: v.int(i?.productId, `items.${k}.productId`, { min: 1 }), variantId: i?.variantId == null ? undefined : v.int(i.variantId, `items.${k}.variantId`, { min: 1 }), qty: v.int(i?.qty, `items.${k}.qty`, { min: 1, max: 99 }) }))
    let total = 0
    try { total = (await priceCart(db, items, { requireStock: false })).subtotal } catch { await db.prepare('DELETE FROM carts WHERE user_id = ?').run(ctx.user.id); return { ok: true } }
    await db.prepare('INSERT INTO carts (user_id, items, total) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET items = excluded.items, total = excluded.total, updated_at = now(), reminded_at = NULL WHERE carts.items <> excluded.items').run(ctx.user.id, JSON.stringify(items), total)
    return { ok: true }
  })
  r.del('/api/cart', needUser, async (ctx) => { await db.prepare('DELETE FROM carts WHERE user_id = ?').run(ctx.user.id) })
}
