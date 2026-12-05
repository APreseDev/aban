// کارت ۶.۱ — باشگاه مشتریان و امتیاز
// دفترکل: هر تغییر امتیاز یک ردیف point_transactions است؛ مانده = جمع دلتاها به‌جز امتیازهای منقضی‌شده.
// هیچ اصلاح دستیِ بدون ردپا وجود ندارد: کسب، مصرف، بازگشت لغو و انقضا همه ردیف دفتر می‌سازند.
import { getSettings } from './settings.js'

// ماندهٔ فعلی کاربر: مثبت‌های منقضی حذف می‌شوند؛ منفی‌ها (مصرف) همیشه می‌مانند.
export async function balanceFor(db, userId) {
  const r = await db.prepare(`SELECT COALESCE(SUM(delta), 0) AS b FROM point_transactions
    WHERE user_id = ? AND (delta < 0 OR expires_at IS NULL OR expires_at > now())`).get(userId)
  return Math.max(0, Number(r.b))
}

// قوانین از تنظیمات سایت (پنل مدیریت):
// pointsPerToman = هر چند تومانِ سفارشِ تحویل‌شده، یک امتیاز (۰ = کسب خاموش)
// pointsValue = ارزش هر امتیاز هنگام مصرف (تومان)؛ ۰ = مصرف خاموش
// pointsMaxPercent = سقف تخفیفِ امتیاز، درصدی از مبلغ کالاها پس از کد تخفیف
// pointsExpiryDays = مهلت استفاده از امتیاز کسب‌شده (۰ = بدون انقضا)
export async function rulesFor(db) {
  const st = await getSettings(db)
  return {
    earnPerToman: Math.max(0, Number(st.pointsPerToman) || 0),
    value: Math.max(0, Number(st.pointsValue) || 0),
    maxPercent: Math.min(50, Math.max(0, Number(st.pointsMaxPercent) || 0)),
    expiryDays: Math.max(0, Number(st.pointsExpiryDays) || 0),
  }
}

export async function insertTx(db, { userId, orderId = null, delta, reason, note = '', expiresAt = null }) {
  await db.prepare('INSERT INTO point_transactions (user_id, order_id, delta, reason, note, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(userId, orderId, Math.trunc(delta), reason, String(note).slice(0, 300), expiresAt)
}

// اعطای امتیازِ خرید: فقط سفارشِ تحویل‌شدهٔ دارای کاربر، دقیقاً یک‌بار برای هر سفارش.
export async function earnForOrder(db, order) {
  if (!order.user_id) return
  const rules = await rulesFor(db)
  if (!rules.earnPerToman) return
  const dup = await db.prepare("SELECT 1 AS x FROM point_transactions WHERE order_id = ? AND reason = 'earn_order'").get(order.id)
  if (dup) return
  const delta = Math.floor(order.total / rules.earnPerToman)
  if (delta <= 0) return
  const expiresAt = rules.expiryDays > 0 ? new Date(Date.now() + rules.expiryDays * 86400_000) : null
  await insertTx(db, { userId: order.user_id, orderId: order.id, delta, reason: 'earn_order', note: `امتیاز خرید سفارش ${order.code || order.id}`, expiresAt })
}

// لغو سفارشِ دارای امتیاز مصرف‌شده → بازگشت (+)؛ فعال‌شدن دوباره → کسر دوباره (−).
// شرط شمارش، بازگشت‌های تکراری را در لغو/فعال‌سازی‌های مکرر ناممکن می‌کند.
export async function settleRedemptionOnStatusChange(db, cur, status) {
  if (!cur.user_id || !(cur.points_redeemed > 0)) return
  const counts = await db.prepare(`SELECT
    COUNT(*) FILTER (WHERE reason = 'redeem_order') AS redemptions,
    COUNT(*) FILTER (WHERE reason = 'redeem_refund') AS refunds
    FROM point_transactions WHERE order_id = ?`).get(cur.id)
  if (status === 'cancelled' && cur.status !== 'cancelled') {
    if (Number(counts.refunds) < Number(counts.redemptions)) {
      await insertTx(db, { userId: cur.user_id, orderId: cur.id, delta: cur.points_redeemed, reason: 'redeem_refund', note: `بازگشت امتیاز به‌دلیل لغو سفارش ${cur.code || cur.id}` })
    }
  } else if (cur.status === 'cancelled' && status !== 'cancelled') {
    await insertTx(db, { userId: cur.user_id, orderId: cur.id, delta: -cur.points_redeemed, reason: 'redeem_order', note: `کسر دوباره با فعال‌شدن سفارش ${cur.code || cur.id}` })
  }
}
