import crypto from 'node:crypto'
import { HttpError } from './http.js'
import { tx } from './db.js'

// کد یک‌بارمصرف پیامکی (ورود، تأیید شماره، فراموشی رمز).
// فقط هش HMAC کد ذخیره می‌شود؛ کد ۶ رقمی، انقضای کوتاه، فاصلهٔ بین ارسال‌ها، سقف ارسال ساعتی و سقف تلاش برای حدس دارد.
export const PURPOSES = ['login', 'reset', 'verify']

const hashCode = (secret, phone, purpose, code) => crypto.createHmac('sha256', secret).update(`${phone}|${purpose}|${code}`).digest('hex')
const tooMany = (msg) => new HttpError(429, msg)

/** کد جدید می‌سازد و ذخیره می‌کند. اگر deliver=false باشد (حساب مجاز نیست) همه‌چیز مثل حالت عادی ثبت می‌شود ولی کد برگردانده نمی‌شود. */
export async function issueOtp(db, config, phone, purpose) {
  const o = config.otp
  return tx(db, async () => {
    await db.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get(`otp:${phone}`)
    const last = await db.prepare('SELECT EXTRACT(EPOCH FROM (now() - created_at))::int AS age FROM otp_codes WHERE phone = ? ORDER BY id DESC LIMIT 1').get(phone)
    if (last && last.age < o.resendSec) throw tooMany(`برای دریافت کد جدید ${o.resendSec - last.age} ثانیه صبر کنید.`)
    const hour = await db.prepare("SELECT COUNT(*) AS n FROM otp_codes WHERE phone = ? AND created_at > now() - interval '1 hour'").get(phone)
    if (Number(hour.n) >= o.maxPerHour) throw tooMany('تعداد درخواست کد زیاد است؛ بعداً دوباره تلاش کنید.')
    // سقف روزانهٔ به‌ازای شماره و سقف روزانهٔ سراسری (هزینه/اسپم پیامک)
    const day = await db.prepare("SELECT COUNT(*) AS n FROM otp_codes WHERE phone = ? AND created_at > now() - interval '1 day'").get(phone)
    if (Number(day.n) >= o.maxPerDay) throw tooMany('تعداد درخواست کد امروز زیاد است؛ فردا دوباره تلاش کنید.')
    const globalDay = await db.prepare("SELECT COUNT(*) AS n FROM otp_codes WHERE created_at > now() - interval '1 day'").get()
    if (Number(globalDay.n) >= o.globalMaxPerDay) throw tooMany('سرویس کد پیامکی موقتاً شلوغ است؛ کمی بعد دوباره تلاش کنید.')
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0')
    await db.prepare('INSERT INTO otp_codes (phone, purpose, code_hash, expires_at) VALUES (?, ?, ?, now() + (? * interval \'1 second\'))').run(phone, purpose, hashCode(config.secret, phone, purpose, code), o.ttlSec)
    return code
  })
}

/** کد را بررسی و در صورت درست‌بودن مصرف می‌کند. هر بررسی یک «تلاش» حساب می‌شود (حدس‌زدن محدود است). */
export async function consumeOtp(db, config, phone, purpose, rawCode) {
  const bad = new HttpError(400, 'کد نادرست یا منقضی شده است.', { code: 'کد نادرست یا منقضی شده است.' })
  const code = String(rawCode ?? '').replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/\s/g, '')
  if (!/^\d{6}$/.test(code)) throw bad
  const row = await db.prepare('SELECT id FROM otp_codes WHERE phone = ? AND purpose = ? AND consumed_at IS NULL AND expires_at > now() ORDER BY id DESC LIMIT 1').get(phone, purpose)
  if (!row) throw bad
  // شمارش تلاش به‌صورت اتمیک؛ بعد از سقف، این کد دیگر قابل استفاده نیست
  const cur = await db.prepare('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ? AND consumed_at IS NULL AND attempts < ? RETURNING code_hash').get(row.id, config.otp.maxAttempts)
  if (!cur) throw new HttpError(429, 'تعداد تلاش‌ها زیاد بود؛ کد جدید بگیرید.')
  const a = Buffer.from(cur.code_hash), b = Buffer.from(hashCode(config.secret, phone, purpose, code))
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw bad
  const used = await db.prepare('UPDATE otp_codes SET consumed_at = now() WHERE id = ? AND consumed_at IS NULL').run(row.id)
  if (!used.changes) throw bad // درخواست هم‌زمان دیگری همین کد را مصرف کرد
}
