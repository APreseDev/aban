// کارت ۶.۱ — باشگاه مشتریان و امتیاز
// دفترکل: هر تغییر امتیاز یک ردیف point_transactions است؛ مانده = جمع دلتاها به‌جز امتیازهای منقضی‌شده.
// هیچ اصلاح دستیِ بدون ردپا وجود ندارد: کسب، مصرف، بازگشت لغو و انقضا همه ردیف دفتر می‌سازند.
import { getSettings } from './settings.js'
import { HttpError } from './http.js'
import { isUnique } from './db.js'
import crypto from 'node:crypto'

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

/* ---------- کارت ۶.۲ — کد معرف ---------- */

// الفبای بدون ابهام (بدون 0/O و 1/I) برای کد معرف
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

// کد معرف کاربر: یک‌بار ساخته و ماندگار می‌شود؛ فراخوانی دوباره همان کد را برمی‌گرداند.
export async function ensureReferralCode(db, userId) {
  const cur = await db.prepare('SELECT referral_code FROM users WHERE id = ?').get(userId)
  if (cur?.referral_code) return cur.referral_code
  for (let i = 0; i < 10; i++) {
    const bytes = crypto.randomBytes(8)
    let code = ''
    for (let k = 0; k < 8; k++) code += CODE_ALPHABET[bytes[k] % CODE_ALPHABET.length]
    try {
      await db.prepare('UPDATE users SET referral_code = ? WHERE id = ? AND referral_code IS NULL').run(code, userId)
      return code
    } catch (e) { if (!isUnique(e)) throw e } // تصادم کد: دوباره بساز
  }
  throw new HttpError(500, 'ساخت کد معرف ناموفق بود.')
}

// پاداش معرفی: با نخستین سفارشِ تحویل‌شدهٔ مشتریِ معرفیشده، هم معرف و هم معرفیشده امتیاز می‌گیرند.
// UNIQUE(referee_id) در دیتابیس تضمین می‌کند این پاداش هرگز دوبار پرداخت نشود.
export async function settleReferral(db, order) {
  if (!order.user_id) return
  const u = await db.prepare('SELECT referred_by FROM users WHERE id = ?').get(order.user_id)
  if (!u?.referred_by) return
  const st = await getSettings(db)
  const referrerPts = Math.max(0, Number(st.referralRewardReferrer) || 0)
  const refereePts = Math.max(0, Number(st.referralRewardReferee) || 0)
  if (!referrerPts && !refereePts) return
  const minTotal = Math.max(0, Number(st.referralMinOrderTotal) || 0)
  if (order.total < minTotal) return
  const r = await db.prepare('INSERT INTO referral_rewards (referrer_id, referee_id, order_id, referrer_points, referee_points) VALUES (?, ?, ?, ?, ?) ON CONFLICT (referee_id) DO NOTHING')
    .run(u.referred_by, order.user_id, order.id, referrerPts, refereePts)
  if (!r.changes) return
  if (referrerPts) await insertTx(db, { userId: u.referred_by, orderId: order.id, delta: referrerPts, reason: 'adjust', note: `پاداش معرفی مشتری جدید (سفارش ${order.code || order.id})` })
  if (refereePts) await insertTx(db, { userId: order.user_id, orderId: order.id, delta: refereePts, reason: 'adjust', note: 'پاداش خوش‌آمدگویی خرید اول' })
}
