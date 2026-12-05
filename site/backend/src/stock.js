import { HttpError } from './http.js'
import { applyWarehouseDelta, clearLedgerKey } from './warehouses.js'
import { earnForOrder, settleRedemptionOnStatusChange, settleReferral } from './loyalty.js'
import { settleWalletOnStatusChange } from './wallet.js'

// موجودی عددی فقط برای محصول/مدلی پیگیری می‌شود که ستون stock آن خالی نیست (خالی = فقط «موجود/ناموجود»).
// - محصول ساده: products.stock
// - محصول چندمدلی: product_variants.stock برای هر مدل (موجودی خود محصول نادیده گرفته می‌شود)
// sign = -1 کم کردن (ثبت سفارش) ، +1 برگرداندن (لغو سفارش)
//
// هم‌زمانی: ردیف‌ها با SELECT ... FOR UPDATE قفل می‌شوند (باید داخل tx() صدا زده شوند) تا دو سفارش هم‌زمان
// موجودی را بیش از حد کم نکنند. قفل‌ها همیشه به ترتیب شناسهٔ محصول گرفته می‌شوند تا deadlock پیش نیاید.

// وضعیت «موجود» محصول چندمدلی = حداقل یک مدل موجود
export async function syncProductInStock(db, productId) {
  const n = await db.prepare('SELECT COUNT(*) AS n, SUM(in_stock) AS ok FROM product_variants WHERE product_id = ?').get(productId)
  if (n.n > 0) await db.prepare('UPDATE products SET in_stock = ? WHERE id = ?').run(n.ok > 0 ? 1 : 0, productId)
}

const soldOutMsg = (name, left) => (left === 0 ? `«${name}» ناموجود است.` : `از «${name}» فقط ${left.toLocaleString('fa-IR')} عدد موجود است.`)

// ثبت یک تغییر موجودی در تاریخچه (کارت ۴.۲). اگر مقدار عوض نشده باشد چیزی ثبت نمی‌شود.
// old/new = null یعنی در آن لحظه پیگیری عددی خاموش بوده است.
export async function logStockMove(db, { productId, variantId = null, variantName = '', from = null, to = null, reason = 'manual', orderId = null, userId = null, note = '' }) {
  if (from === to) return null
  const r = await db.prepare(
    'INSERT INTO stock_movements (product_id, variant_id, variant_name, old_stock, new_stock, delta, reason, order_id, user_id, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(productId, variantId, variantName, from, to, (to ?? 0) - (from ?? 0), reason, orderId, userId, String(note ?? '').slice(0, 200))
  return r.lastInsertRowid
}

export async function adjustStock(db, items, sign, meta = {}) {
  const { reason = sign < 0 ? 'order' : 'order_cancel', orderId = null, userId = null, note = '' } = meta
  const moved = []
  // تجمیع تعداد هر محصول/مدل (ممکن است یک کالا در چند ردیف آمده باشد)
  const need = new Map()
  for (const it of items) {
    const pid = it.product_id ?? it.productId
    if (pid == null) continue
    const vid = it.variant_id ?? it.variantId ?? null
    const key = `${pid}:${vid ?? 0}`
    const cur = need.get(key)
    if (cur) cur.qty += it.qty
    else need.set(key, { pid, vid, qty: it.qty })
  }
  const list = [...need.values()].sort((a, b) => a.pid - b.pid || (a.vid ?? 0) - (b.vid ?? 0))
  for (const { pid, vid, qty } of list) {
    const p = await db.prepare('SELECT name, stock FROM products WHERE id = ? FOR UPDATE').get(pid)
    if (!p) continue
    if (vid != null) {
      const vr = await db.prepare('SELECT name, stock FROM product_variants WHERE id = ? AND product_id = ? FOR UPDATE').get(vid, pid)
      if (!vr || vr.stock == null) continue
      const next = vr.stock + sign * qty
      if (next < 0) throw new HttpError(409, soldOutMsg(`${p.name} — ${vr.name}`, vr.stock))
      // کارت ۴.۹ — دفتر انبارها هم‌زمان و داخل همان تراکنش به‌روز می‌شود (موجودی کل = جمع انبارها)
      await applyWarehouseDelta(db, { productId: pid, variantId: vid, delta: sign * qty, before: vr.stock })
      await db.prepare('UPDATE product_variants SET stock = ?, in_stock = ? WHERE id = ?').run(next, next > 0 ? 1 : 0, vid)
      const mv = await logStockMove(db, { productId: pid, variantId: vid, variantName: vr.name, from: vr.stock, to: next, reason, orderId, userId, note })
      if (mv) moved.push(mv)
      await syncProductInStock(db, pid)
      continue
    }
    if (p.stock == null) continue
    const next = p.stock + sign * qty
    if (next < 0) throw new HttpError(409, soldOutMsg(p.name, p.stock))
    // کارت ۴.۹ — کاهش به‌ترتیب sort انبارها مصرف می‌شود (قواعد تخصیص)؛ افزایش در انبار پیش‌فرض
    await applyWarehouseDelta(db, { productId: pid, variantId: 0, delta: sign * qty, before: p.stock })
    await db.prepare('UPDATE products SET stock = ?, in_stock = ? WHERE id = ?').run(next, next > 0 ? 1 : 0, pid)
    const mv = await logStockMove(db, { productId: pid, from: p.stock, to: next, reason, orderId, userId, note })
    if (mv) moved.push(mv)
  }
  return moved
}

// تغییر دستی موجودی توسط مدیر (مقدار دقیق یا افزودن/کم‌کردن)؛ stock = null یعنی پیگیری عددی خاموش.
export async function setStockValue(db, productId, variantId, { stock, delta }, meta = {}) {
  const userId = meta.userId ?? null
  const p = await db.prepare('SELECT id, stock FROM products WHERE id = ? FOR UPDATE').get(productId)
  if (!p) throw new HttpError(404, 'محصول پیدا نشد.')
  const hasVariants = await db.prepare('SELECT 1 AS x FROM product_variants WHERE product_id = ? LIMIT 1').get(productId)
  if (hasVariants && variantId == null) throw new HttpError(400, 'این محصول چندمدلی است؛ موجودی را برای هر مدل جدا ثبت کنید.', { variantId: 'مدل را مشخص کنید' })
  if (variantId != null) {
    const vr = await db.prepare('SELECT id, name, stock FROM product_variants WHERE id = ? AND product_id = ? FOR UPDATE').get(variantId, productId)
    if (!vr) throw new HttpError(404, 'مدل پیدا نشد.')
    const next = delta !== undefined ? (vr.stock ?? 0) + delta : stock
    if (next !== null && next < 0) throw new HttpError(400, 'موجودی نمی‌تواند منفی شود.', { stock: 'منفی' })
    // کارت ۴.۹ — دفتر انبار: خاموش‌شدن پیگیری → پاک‌سازی ردیف‌ها؛ روشن/تغییر → هم‌ترازی و اعمال تفاضل
    if (next === null) await clearLedgerKey(db, productId, vr.id)
    else await applyWarehouseDelta(db, { productId, variantId: vr.id, delta: next - (vr.stock ?? 0), before: vr.stock ?? 0 })
    if (next === null) await db.prepare('UPDATE product_variants SET stock = NULL WHERE id = ?').run(vr.id)
    else await db.prepare('UPDATE product_variants SET stock = ?, in_stock = ? WHERE id = ?').run(next, next > 0 ? 1 : 0, vr.id)
    await logStockMove(db, { productId, variantId: vr.id, variantName: vr.name, from: vr.stock, to: next, reason: 'manual', userId, note: 'ویرایش دستی مدیر' })
    await syncProductInStock(db, productId)
    return
  }
  const next = delta !== undefined ? (p.stock ?? 0) + delta : stock
  if (next !== null && next < 0) throw new HttpError(400, 'موجودی نمی‌تواند منفی شود.', { stock: 'منفی' })
  if (next === null) await clearLedgerKey(db, productId, 0)
  else await applyWarehouseDelta(db, { productId, variantId: 0, delta: next - (p.stock ?? 0), before: p.stock ?? 0 })
  if (next === null) await db.prepare('UPDATE products SET stock = NULL WHERE id = ?').run(productId)
  else await db.prepare('UPDATE products SET stock = ?, in_stock = ? WHERE id = ?').run(next, next > 0 ? 1 : 0, productId)
  await logStockMove(db, { productId, from: p.stock, to: next, reason: 'manual', userId, note: 'ویرایش دستی مدیر' })
}

// تغییر وضعیت سفارش همراه با برگرداندن/کسر موجودی (داخل tx()).
// سفارش دوباره با قفل خوانده می‌شود تا دو لغوِ هم‌زمان، موجودی را دوبار برنگردانند.
export async function setOrderStatus(db, order, status) {
  const cur = await db.prepare('SELECT * FROM orders WHERE id = ? FOR UPDATE').get(order.id)
  if (!cur || cur.status === status) return
  const items = await db.prepare('SELECT product_id, variant_id, qty FROM order_items WHERE order_id = ?').all(cur.id)
  if (status === 'cancelled') await adjustStock(db, items, +1, { reason: 'order_cancel', orderId: cur.id, note: 'لغو سفارش' })
  else if (cur.status === 'cancelled') await adjustStock(db, items, -1, { reason: 'order', orderId: cur.id, note: 'فعال شدن دوباره سفارش' })
  // کد تخفیف: با لغو سفارش، یک نوبت مصرف برمی‌گردد و با فعال‌شدن دوباره سفارش دوباره کسر می‌شود.
  if (cur.coupon && (status === 'cancelled' || cur.status === 'cancelled')) {
    await db.prepare('UPDATE coupons SET used = GREATEST(used + ?, 0) WHERE code = ?').run(status === 'cancelled' ? -1 : 1, cur.coupon)
  }
  // زمان ارسال (۴.۸) هم مثل زمان تحویل فقط یک‌بار و با نخستین گذار به «ارسال شده» ثبت می‌شود.
  await db.prepare(`UPDATE orders SET status = ?,
    shipped_at = CASE WHEN ? = 'shipped' THEN COALESCE(shipped_at, now()) ELSE shipped_at END,
    delivered_at = CASE WHEN ? = 'delivered' THEN COALESCE(delivered_at, now()) ELSE delivered_at END
    WHERE id = ?`).run(status, status, status, cur.id)
  // کارت ۶.۱ — امتیاز: اعطا با نخستین تحویل (یک‌بار برای هر سفارش)؛ بازگشت/کسر دوبارهٔ امتیاز مصرف‌شده با لغو/فعال‌شدن.
  if (status === 'delivered') { await earnForOrder(db, cur); await settleReferral(db, cur) }
  await settleRedemptionOnStatusChange(db, cur, status)
  // کارت ۶.۷ — کیف پول: بازگشت/کسر دوبارهٔ مبلغ پرداخت‌شده با لغو/فعال‌شدن سفارش
  await settleWalletOnStatusChange(db, cur, status)
}
