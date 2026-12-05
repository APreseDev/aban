// کارت ۶.۷ — کیف پول و کارت هدیه
// دفترکل: هر تغییر مانده یک ردیف wallet_transactions است؛ مانده = فقط جمع دلتاها (اصلاح دستیِ بدون ردپا ناممکن).
// کارت هدیه تک‌مصرف: کد یکتا با تاریخ انقضا؛ در لحظهٔ استفاده، تمام مبلغ به کیف پول کاربر منتقل و کارت بسته می‌شود.
// کنترل تقلب: کد از الفبای بدون ابهام و تصادفی ساخته می‌شود، استفاده نیازمند ورود است و کارتِ مصرف‌شده/منقضی رد می‌شود.
import { HttpError } from './http.js'
import { tx, isUnique } from './db.js'
import crypto from 'node:crypto'

export async function balanceFor(db, userId) {
  const r = await db.prepare('SELECT COALESCE(SUM(delta), 0) AS b FROM wallet_transactions WHERE user_id = ?').get(userId)
  return Math.max(0, Number(r.b))
}

export async function insertTx(db, { userId, orderId = null, delta, reason, note = '', code = null }) {
  await db.prepare('INSERT INTO wallet_transactions (user_id, order_id, delta, reason, note, code) VALUES (?, ?, ?, ?, ?, ?)')
    .run(userId, orderId, Math.trunc(delta), reason, String(note).slice(0, 300), code)
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // بدون 0/O و 1/I

// ساخت دستهٔ کارت هدیه: هر کد ۱۲ نویسهٔ تصادفی (تعداد × مبلغ × انقضای اختیاری)
export async function generateGiftCards(db, { amount, count, expiresAt }) {
  const codes = []
  for (let i = 0; i < count; i++) {
    // تکرار تصادفیِ کد عملاً ناممکن است؛ با این حال برخورد UNIQUE دوباره تلاش می‌شود
    for (let attempt = 0; attempt < 5; attempt++) {
      const bytes = crypto.randomBytes(12)
      let code = 'GC-'
      for (let k = 0; k < 12; k++) code += CODE_ALPHABET[bytes[k] % CODE_ALPHABET.length]
      try {
        await db.prepare('INSERT INTO gift_cards (code, amount, expires_at) VALUES (?, ?, ?)').run(code, amount, expiresAt)
        codes.push(code)
        break
      } catch (e) { if (!isUnique(e) || attempt === 4) throw e }
    }
  }
  return codes
}

const normCode = (code) => String(code || '').trim().toUpperCase()

// استفاده از کارت هدیه: فقط کاربرِ واردشده؛ انقضا و تک‌مصرف سمت سرور کنترل می‌شود
export async function redeemGiftCard(db, userId, rawCode) {
  const code = normCode(rawCode)
  if (!code) throw new HttpError(400, 'کد کارت هدیه را وارد کنید.', { code: 'کد را وارد کنید' })
  return tx(db, () => _redeem(db, userId, code))
}

async function _redeem(db, userId, code) {
  const card = await db.prepare('SELECT * FROM gift_cards WHERE code = ?').get(code)
  if (!card) throw new HttpError(404, 'کارت هدیه با این کد پیدا نشد.', { code: 'کد نامعتبر است' })
  if (card.redeemed_by) throw new HttpError(409, 'این کارت هدیه قبلاً استفاده شده است.', { code: 'قبلاً استفاده شده' })
  if (card.expires_at && new Date(card.expires_at) <= new Date()) throw new HttpError(400, 'این کارت هدیه منقضی شده است.', { code: 'منقضی' })
  // claim اتمیک: فقط نخستین درخواست برنده می‌شود (ضد استفادهٔ هم‌زمان)
  const claimed = await db.prepare('UPDATE gift_cards SET redeemed_by = ?, redeemed_at = now() WHERE id = ? AND redeemed_by IS NULL').run(userId, card.id)
  if (!claimed.changes) throw new HttpError(409, 'این کارت هدیه قبلاً استفاده شده است.', { code: 'قبلاً استفاده شده' })
  await insertTx(db, { userId, delta: card.amount, reason: 'gift_card', note: 'شارژ با کارت هدیه', code })
  return { amount: card.amount }
}

// لغو سفارشِ پرداخت‌شده با کیف پول → بازگشت (+)؛ فعال‌شدن دوباره → کسر دوباره (−).
// شمارشِ بازگشت‌ها، بازگشت تکراری در لغو/فعال‌سازی‌های مکرر را ناممکن می‌کند (عین الگوی امتیاز).
export async function settleWalletOnStatusChange(db, cur, status) {
  if (!cur.user_id || !(cur.wallet_used > 0)) return
  const counts = await db.prepare(`SELECT
    COUNT(*) FILTER (WHERE reason = 'order_payment') AS payments,
    COUNT(*) FILTER (WHERE reason = 'order_refund') AS refunds
    FROM wallet_transactions WHERE order_id = ?`).get(cur.id)
  if (status === 'cancelled' && cur.status !== 'cancelled') {
    if (Number(counts.refunds) < Number(counts.payments)) {
      await insertTx(db, { userId: cur.user_id, orderId: cur.id, delta: cur.wallet_used, reason: 'order_refund', note: `بازگشت وجه کیف پول — لغو سفارش ${cur.code || cur.id}` })
    }
  } else if (cur.status === 'cancelled' && status !== 'cancelled') {
    const balance = await balanceFor(db, cur.user_id)
    if (balance < cur.wallet_used) throw new HttpError(409, 'ماندهٔ کیف پول برای فعال‌شدن دوبارهٔ این سفارش کافی نیست؛ ابتدا کیف پول را شارژ کنید.')
    await insertTx(db, { userId: cur.user_id, orderId: cur.id, delta: -cur.wallet_used, reason: 'order_payment', note: `کسر دوباره با فعال‌شدن سفارش ${cur.code || cur.id}` })
  }
}

// اصلاح دستیِ مانده توسط مدیر: همیشه با ردیف دفتر و یادداشت (بدون ردپا ممنوع)
export async function adminAdjust(db, userId, delta, note) {
  if (!Number.isInteger(delta) || delta === 0) throw new HttpError(400, 'مبلغ تغییر باید عددی غیرصفر باشد.', { delta: 'نامعتبر' })
  if (delta < 0) {
    const balance = await balanceFor(db, userId)
    if (balance + delta < 0) throw new HttpError(400, 'کسر بیشتر از ماندهٔ کیف پول ممکن نیست.', { delta: 'بیش از مانده' })
  }
  await insertTx(db, { userId, delta, reason: 'admin_adjust', note: note || 'اصلاح دستی مدیر' })
  return balanceFor(db, userId)
}
