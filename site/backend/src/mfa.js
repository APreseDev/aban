// کارت ۷.۱ — ورود دومرحله‌ای مدیر (MFA) با TOTP استاندارد (RFC 6238) بدون وابستگی بیرونی.
// رمزها Base32 (RFC 4648) هستند؛ کد ۶ رقمی با پنجرهٔ ±۱ گام (۳۰ ثانیه) پذیرفته می‌شود.
// کدهای بازیابی یک‌مصرف‌اند و فقط هش SHA-256 آن‌ها ذخیره می‌شود؛ ماندهٔ تلاشِ ناموفق در همین پروسه نگه داشته می‌شود
// (مثل بقیه محدودکننده‌های نرخِ همین سرور) تا حدس کد، مستقل از IP، سقف داشته باشد.
import crypto from 'node:crypto'
import { HttpError } from './http.js'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function base32Encode(buf) {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of buf) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5 }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31]
  return out
}

export function base32Decode(str) {
  const clean = String(str).toUpperCase().replace(/[=\s-]/g, '')
  let bits = 0
  let value = 0
  const out = []
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch)
    if (idx === -1) throw new HttpError(400, 'رمز دومرحله‌ای نامعتبر است.', { secret: 'نامعتبر' })
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8 }
  }
  return Buffer.from(out)
}

export function generateSecret() {
  return base32Encode(crypto.randomBytes(20))
}

/** کد TOTP فعلی برای یک رمز Base32 (برای تست و مقایسه) */
export function totpAt(secret, when = Date.now(), step = 30, digits = 6) {
  const key = base32Decode(secret)
  const counter = Math.floor(when / 1000 / step)
  const msg = Buffer.alloc(8)
  msg.writeUInt32BE(Math.floor(counter / 2 ** 32), 0)
  msg.writeUInt32BE(counter >>> 0, 4)
  const h = crypto.createHmac('sha1', key).update(msg).digest()
  const off = h[h.length - 1] & 0xf
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3]
  return String(bin % 10 ** digits).padStart(digits, '0')
}

/** بررسی کد با پنجرهٔ ±۱ گام؛ مقایسه با timingSafeEqual تا نشت زمانی نداشته باشد */
export function verifyTotp(secret, code, when = Date.now()) {
  const want = String(code ?? '').replace(/\D/g, '')
  if (want.length !== 6) return false
  for (const drift of [-1, 0, 1]) {
    const expected = totpAt(secret, when + drift * 30_000)
    const a = Buffer.from(expected)
    const b = Buffer.from(want)
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true
  }
  return false
}

export function otpauthUri(label, secret) {
  return `otpauth://totp/${encodeURIComponent(`Aban:${label}`)}?secret=${secret}&issuer=${encodeURIComponent('Aban')}&algorithm=SHA1&digits=6&period=30`
}

/* ---------- کدهای بازیابی ---------- */

// الفبای بدون ابهام (بدون 0/O/1/I) مثل کدهای کارت هدیه
const RC_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export function generateRecoveryCodes(n = 8) {
  return Array.from({ length: n }, () =>
    Array.from({ length: 10 }, () => RC_ALPHABET[crypto.randomInt(RC_ALPHABET.length)]).join(''))
}

export const recoveryHash = (code) => crypto.createHash('sha256').update(String(code).trim().toUpperCase()).digest('hex')

/** مصرف یک‌مصرفِ کد بازیابی؛ اتمیک است (فقط ردیفِ استفاده‌نشده به‌روز می‌شود) */
export async function consumeRecoveryCode(db, userId, code) {
  const r = await db.prepare(
    'UPDATE mfa_recovery_codes SET used_at = now() WHERE id = (SELECT id FROM mfa_recovery_codes WHERE user_id = ? AND code_hash = ? AND used_at IS NULL ORDER BY id LIMIT 1) AND used_at IS NULL RETURNING id',
  ).get(userId, recoveryHash(code))
  return !!r
}

/* ---------- سقف تلاش ناموفق (برای حدس کد و کد بازیابی) ---------- */

const FAILS = new Map()
const WINDOW_MS = 15 * 60_000
const MAX_FAILS = 5

export function assertNotLocked(userId) {
  const f = FAILS.get(userId)
  if (f && f.count >= MAX_FAILS && Date.now() - f.first < WINDOW_MS) {
    throw new HttpError(429, 'تلاش‌های ناموفق زیاد است؛ ۱۵ دقیقه بعد دوباره تلاش کنید.')
  }
}

export function recordFail(userId) {
  const f = FAILS.get(userId)
  if (!f || Date.now() - f.first >= WINDOW_MS) FAILS.set(userId, { first: Date.now(), count: 1 })
  else f.count++
}

export function clearFails(userId) {
  FAILS.delete(userId)
}
