import { HttpError, limiter } from '../http.js'
import { permsFor } from '../permissions.js'
import { v } from '../validate.js'
import { issueOtp, consumeOtp, PURPOSES } from '../otp.js'
import { hashPassword, signToken, pwStamp } from '../auth.js'

const MESSAGES = {
  login: (c) => `کد ورود شما: ${c}\nاین کد را به کسی ندهید.`,
  reset: (c) => `کد بازیابی رمز عبور: ${c}\nاگر شما درخواست نکرده‌اید نادیده بگیرید.`,
  verify: (c) => `کد تأیید شماره موبایل: ${c}`,
}

export function registerAuthOtp(r, { db, config, needUser, providers }) {
  const otpLimit = limiter(config.limits.otp, 'otp')
  const publicUser = (u) => ({ id: u.id, name: u.name, phone: u.phone, role: u.role, staffRole: u.staff_role ?? null, perms: permsFor(u), phoneVerified: !!u.phone_verified_at, segment: u.segment || 'retail', partnerStatus: u.partner_status || 'none' })
  const session = (u) => ({ token: signToken({ sub: u.id, role: u.role, pv: pwStamp(u.password_hash) }, config.secret, config.tokenTtlSec), user: publicUser(u) })
  const generic = (devCode) => ({ ok: true, ttlSec: config.otp.ttlSec, resendSec: config.otp.resendSec, ...(devCode && providers.sms.test && !config.production ? { devCode } : {}) })

  // درخواست کد. برای ورود/بازیابی، پاسخ برای شمارهٔ ناشناس و مدیر دقیقاً مثل شمارهٔ عادی است (جلوگیری از شناسایی حساب‌ها)؛
  // مدیرها با کد پیامکی وارد نمی‌شوند و رمزشان با پیامک بازیابی نمی‌شود.
  r.post('/api/auth/otp/request', otpLimit, async (ctx) => {
    const b = v.obj(ctx.body)
    const purpose = b.purpose
    if (!PURPOSES.includes(purpose)) throw new HttpError(400, 'نوع درخواست نامعتبر است.')
    let phone, eligible
    if (purpose === 'verify') {
      if (!ctx.user) throw new HttpError(401, 'ابتدا وارد شوید.')
      phone = ctx.user.phone; eligible = true
    } else {
      phone = v.phone(b.phone)
      const u = await db.prepare('SELECT role FROM users WHERE phone = ?').get(phone)
      eligible = !!u && u.role !== 'admin'
    }
    const code = await issueOtp(db, config, phone, purpose)
    if (!eligible) return generic()
    // ارسال پیامک در پس‌زمینه: زمان پاسخ برای همهٔ شماره‌ها یکسان است (user enumeration با زمان‌بندی ممکن نیست)
    providers.sms.sendSms({ to: phone, text: MESSAGES[purpose](code) }).catch((e) => console.error('[sms] send failed', e))
    return generic(code)
  })

  r.post('/api/auth/otp/login', otpLimit, async (ctx) => {
    const b = v.obj(ctx.body)
    const phone = v.phone(b.phone)
    const u = await db.prepare('SELECT * FROM users WHERE phone = ?').get(phone)
    const denied = new HttpError(400, 'کد نادرست یا منقضی شده است.', { code: 'کد نادرست یا منقضی شده است.' })
    if (!u || u.role === 'admin') { await consumeOtp(db, config, phone, 'login', b.code).catch(() => {}); throw denied }
    await consumeOtp(db, config, phone, 'login', b.code)
    await db.prepare('UPDATE users SET phone_verified_at = COALESCE(phone_verified_at, now()) WHERE id = ?').run(u.id)
    return session(await db.prepare('SELECT * FROM users WHERE id = ?').get(u.id))
  })

  r.post('/api/auth/otp/verify-phone', needUser, otpLimit, async (ctx) => {
    await consumeOtp(db, config, ctx.user.phone, 'verify', v.obj(ctx.body).code)
    await db.prepare('UPDATE users SET phone_verified_at = COALESCE(phone_verified_at, now()) WHERE id = ?').run(ctx.user.id)
    return publicUser(await db.prepare('SELECT * FROM users WHERE id = ?').get(ctx.user.id))
  })

  // فراموشی رمز: با کد پیامکی رمز جدید تعیین می‌شود (توکن‌های قبلی باطل می‌شوند)
  r.post('/api/auth/reset', otpLimit, async (ctx) => {
    const b = v.obj(ctx.body)
    const phone = v.phone(b.phone)
    const password = v.password(b.password)
    const u = await db.prepare('SELECT * FROM users WHERE phone = ?').get(phone)
    const denied = new HttpError(400, 'کد نادرست یا منقضی شده است.', { code: 'کد نادرست یا منقضی شده است.' })
    if (!u || u.role === 'admin') { await consumeOtp(db, config, phone, 'reset', b.code).catch(() => {}); throw denied }
    await consumeOtp(db, config, phone, 'reset', b.code)
    await db.prepare('UPDATE users SET password_hash = ?, phone_verified_at = COALESCE(phone_verified_at, now()) WHERE id = ?').run(await hashPassword(password), u.id)
    return session(await db.prepare('SELECT * FROM users WHERE id = ?').get(u.id))
  })
}
