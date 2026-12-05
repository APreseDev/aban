import crypto from 'node:crypto'
import { HttpError, limiter } from '../http.js'
import { permsFor } from '../permissions.js'
import { v, normDigits } from '../validate.js'
import { PRODUCT_SELECT, variantsFor, serializeProduct, serializeOrder, serializeSlide, serializeBanner } from '../serialize.js'
import { tx, isUnique } from '../db.js'
import { publicSettings, getSettings } from '../settings.js'
import { checkCoupon, useCoupon, normCode } from '../coupons.js'
import * as loyalty from '../loyalty.js'
import { parseTiers, tierFor } from '../pricing.js'
import { adjustStock, setOrderStatus } from '../stock.js'
import { buildSitemap, buildRobots } from '../sitemap.js'
import { publicRate } from '../rate.js'
import { publicInstagram } from '../instagram.js'
import { fire, notifyOrderStatus } from '../notify.js'
import { priceCart, parseBuyerInfo, discountFor } from '../pricing.js'
import { activeCampaigns } from '../campaigns.js'
import { parseSubscription, subscribe, unsubscribe as pushUnsubscribe } from '../push.js'
import * as wallet from '../wallet.js'
import { quoteShipping, shippingCostFor, trackShipment, SHIP_METHODS } from '../shipping.js'
import { hashPassword, verifyPassword, signToken, verifyToken, pwStamp, needsRehash } from '../auth.js'
import * as mfa from '../mfa.js'
import { logAudit } from '../audit.js'

const esc = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c)

export function registerPublic(r, { db, config, needUser, providers }) {
  const L = config.limits
  const authLimit = limiter(L.auth, 'auth')
  const phoneLimit = limiter(L.authPhone, 'authphone')
  const trackLimit = limiter(L.track, 'track')
  // سقف جداگانهٔ حدس‌زدن روی «کد سفارش» و «شمارهٔ موبایل» در مسیرهای مهمان (پیگیری/پرداخت)، مستقل از سقف IP
  const trackCodeLimit = limiter(L.trackCode, 'trackcode')
  const trackPhoneLimit = limiter(L.trackPhone, 'trackphone')
  const payCodeLimit = limiter(L.payCode, 'paycode')
  const payPhoneLimit = limiter(L.payPhone, 'payphone')
  const orderLimit = limiter(L.orders, 'orders')
  const contactLimit = limiter(L.contact, 'contact')
  const reviewLimit = limiter(L.reviews, 'reviews')
  const shipQuoteLimit = limiter(L.shipQuote, 'shipquote')
  // سقف جداگانهٔ بازکردن کارت هدیه: جلوگیری از حدس کد (کد ۱۲ نویسهٔ تصادفی است ولی حدس آنلاین هم نباید رایگان باشد)
  const giftRedeemLimit = limiter(L.giftRedeem, 'giftredeem')

  // سفارش‌ها را با اقلامشان (یک پرسش برای همه) سریالایز می‌کند
  const withItems = async (orders) => {
    if (!orders.length) return []
    const items = await db.prepare(`SELECT * FROM order_items WHERE order_id IN (${orders.map(() => '?').join(',')}) ORDER BY id`).all(...orders.map((o) => o.id))
    return orders.map((o) => serializeOrder(o, items.filter((i) => i.order_id === o.id)))
  }

  // کارت ۷.۴ — سلامت سرویس: اتصال DB با زمان‌سنجی + جمع‌بندی صف و خطاهای باز (بدون هیچ دادهٔ خصوصی)
  r.get('/api/health', async () => {
    const t0 = Date.now()
    await db.prepare('SELECT 1 AS ok').get()
    const dbMs = Date.now() - t0
    const jobs = (await db.query("SELECT status, count(*) AS n FROM jobs GROUP BY status")).rows
    const j = Object.fromEntries(jobs.map((r) => [r.status, Number(r.n)]))
    const open = Number((await db.prepare('SELECT count(*) AS n FROM error_log WHERE resolved = 0').get()).n)
    return { ok: true, time: new Date().toISOString(), db: { ms: dbMs }, jobs: { pending: j.pending || 0, processing: j.processing || 0, failed: j.failed || 0 }, errorsOpen: open }
  })

  // نقشه سایت و robots (اگر Nginx این مسیرها را به بک‌اند بدهد؛ یا با scripts/sitemap.mjs فایل بسازید)
  r.get('/sitemap.xml', async (ctx) => {
    if (!config.siteUrl) throw new HttpError(404, 'SITE_URL تنظیم نشده است.')
    ctx.rawType = 'application/xml; charset=utf-8'; ctx.rawResponse = await buildSitemap(db, config.siteUrl)
  })
  r.get('/robots.txt', (ctx) => {
    if (!config.siteUrl) throw new HttpError(404, 'SITE_URL تنظیم نشده است.')
    ctx.rawResponse = buildRobots(config.siteUrl)
  })

  /* ---------- کاتالوگ ---------- */
  r.get('/api/categories', async () => {
    const rows = await db.prepare('SELECT c.*, p.slug AS parent_slug FROM categories c LEFT JOIN categories p ON p.id = c.parent_id ORDER BY c.sort, c.id').all()
    const top = rows.filter((x) => !x.parent_id).map((x) => ({ id: x.id, slug: x.slug, name: x.name, image: x.image || '', confirmed: !!x.confirmed, children: [] }))
    for (const c of rows.filter((x) => x.parent_id)) top.find((t) => t.slug === c.parent_slug)?.children.push({ id: c.id, slug: c.slug, name: c.name, image: c.image || '', confirmed: !!c.confirmed })
    return top.map((t) => (t.children.length ? t : { ...t, children: undefined }))
  })

  r.get('/api/brands', () => db.prepare('SELECT id, name, logo FROM brands ORDER BY name').all())

  r.get('/api/slides', async () => (await db.prepare('SELECT * FROM slides WHERE active = 1 ORDER BY sort, id').all()).map(serializeSlide))
  r.get('/api/settings', async () => ({ ...(await publicSettings(db)), ...(await publicRate(db)), ...(await publicInstagram(db)), providers: Object.fromEntries(Object.entries(providers).map(([k, x]) => [k, { name: x.name, test: !!x.test, ...(x.label ? { label: x.label } : {}) }])) }))
  // کارت ۶.۳ — کمپین‌های فعال برای بنر فروش ویژه و شمارندهٔ پایان
  r.get('/api/campaigns', async () => (await activeCampaigns(db)).map((c) => ({ id: c.id, title: c.title, discountPercent: c.discount_percent, categorySlug: c.category_slug, startsAt: c.starts_at, endsAt: c.ends_at })))
  r.get('/api/banners', async () => (await db.prepare('SELECT * FROM banners WHERE active = 1 ORDER BY sort, id').all()).map(serializeBanner))

  // موجودی/قیمت زندهٔ چند کالا (برای سبد خرید) — خیلی سبک‌تر از دانلود دوبارهٔ کل کاتالوگ
  r.get('/api/stock', async ({ query }) => {
    const ids = [...new Set(String(query.ids || '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 60)
    if (!ids.length) return []
    const rows = await db.prepare(`SELECT id, price, old_price, in_stock, stock FROM products WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids)
    const vm = await variantsFor(db, ids)
    return rows.map((x) => ({ id: x.id, price: x.price, oldPrice: x.old_price ?? undefined, inStock: !!x.in_stock, stock: x.stock ?? undefined, variants: vm.get(x.id) }))
  })

  r.get('/api/products/:slug', async ({ params }) => {
    const row = await db.prepare(`${PRODUCT_SELECT} WHERE p.slug = ?`).get(params.slug)
    if (!row) throw new HttpError(404, 'محصول پیدا نشد.')
    const p = serializeProduct(row, (await variantsFor(db, [row.id])).get(row.id))
    p.files = await db.prepare('SELECT id, title, url, kind FROM product_files WHERE product_id = ? ORDER BY sort, id').all(row.id)
    p.reviews = await db.prepare('SELECT r.rating, r.body, r.created_at AS "createdAt", u.name FROM reviews r JOIN users u ON u.id = r.user_id WHERE r.product_id = ? AND r.approved = 1 ORDER BY r.id DESC LIMIT 50').all(row.id)
    return p
  })

  /* ---------- وبلاگ و مقالات (کارت ۵.۳) ---------- */
  // فقط مقاله‌های فعالِ منتشرشده (published_at <= now) برای عموم دیده می‌شوند؛ پیش‌نویس/زمان‌دار فقط در پنل.
  const ARTICLE_LIST = 'id, slug, title, excerpt, cover, category, author, published_at AS "publishedAt"'
  r.get('/api/articles', async ({ query }) => {
    const limit = Math.min(Math.max(Number.parseInt(query.limit, 10) || 12, 1), 50)
    const page = Math.max(Number.parseInt(query.page, 10) || 1, 1)
    const where = ['active = 1', 'published_at IS NOT NULL', 'published_at <= now()']
    const args = []
    if (String(query.category || '').trim()) { where.push('category = ?'); args.push(String(query.category).trim()) }
    const w = ` WHERE ${where.join(' AND ')}`
    const total = (await db.prepare(`SELECT count(*) AS n FROM articles${w}`).get(...args)).n
    const items = await db.prepare(`SELECT ${ARTICLE_LIST} FROM articles${w} ORDER BY published_at DESC, id DESC LIMIT ? OFFSET ?`).all(...args, limit, (page - 1) * limit)
    const categories = (await db.prepare(`SELECT category AS name, count(*) AS n FROM articles${w} GROUP BY category ORDER BY n DESC`).all(...args)).filter((c) => c.name)
    return { items, total, page, limit, categories }
  })

  r.get('/api/articles/:slug', async ({ params }) => {
    const row = await db.prepare(`SELECT id, slug, title, excerpt, body, cover, category, author, seo_title AS "seoTitle", seo_description AS "seoDescription", published_at AS "publishedAt", updated_at AS "updatedAt" FROM articles WHERE slug = ? AND active = 1 AND published_at IS NOT NULL AND published_at <= now()`).get(params.slug)
    if (!row) throw new HttpError(404, 'مقاله پیدا نشد.')
    return row
  })

  /* ---------- حساب کاربری ---------- */
  const publicUser = (u) => ({ id: u.id, name: u.name, phone: u.phone, role: u.role, staffRole: u.staff_role ?? null, perms: permsFor(u), phoneVerified: !!u.phone_verified_at, segment: u.segment || 'retail', partnerStatus: u.partner_status || 'none', marketingConsent: !!u.marketing_consent })
  const session = (u) => ({ token: signToken({ sub: u.id, role: u.role, pv: pwStamp(u.password_hash) }, config.secret, config.tokenTtlSec), user: publicUser(u) })

  r.post('/api/auth/register', authLimit, async (ctx) => {
    const b = v.obj(ctx.body)
    const name = v.str(b.name, 'name', { max: 80, label: 'نام' })
    const phone = v.phone(b.phone)
    const password = v.password(b.password)
    if (await db.prepare('SELECT 1 AS x FROM users WHERE phone = ?').get(phone)) throw new HttpError(409, 'این شماره قبلاً ثبت شده است.', { phone: 'این شماره قبلاً ثبت شده است.' })
    const hash = await hashPassword(password)
    // کارت ۶.۲ — کد معرف (اختیاری، فقط هنگام ثبت‌نام): معتبر باید باشد و معرف نمی‌تواند خودِ کاربر باشد
    let referredBy = null
    const refCode = String(b.referral ?? '').trim()
    if (refCode) {
      const ref = await db.prepare('SELECT id, phone FROM users WHERE referral_code = ?').get(normCode(refCode))
      if (!ref) throw new HttpError(400, 'کد معرف معتبر نیست.', { referral: 'کد معرف معتبر نیست.' })
      if (ref.phone === phone) throw new HttpError(400, 'کد معرف نمی‌تواند کد خودتان باشد.', { referral: 'کد معرف نامعتبر' })
      referredBy = ref.id
    }
    let id
    try { id = Number((await db.prepare('INSERT INTO users (phone, name, password_hash, referred_by) VALUES (?, ?, ?, ?)').run(phone, name, hash, referredBy)).lastInsertRowid) }
    catch (e) { if (isUnique(e)) throw new HttpError(409, 'این شماره قبلاً ثبت شده است.', { phone: 'این شماره قبلاً ثبت شده است.' }); throw e }
    const created = await db.prepare('SELECT * FROM users WHERE id = ?').get(id)
    await loyalty.ensureReferralCode(db, id)
    ctx.status = 201
    return session(created)
  })

  r.post('/api/auth/login', authLimit, async (ctx) => {
    const b = v.obj(ctx.body)
    const phone = v.phone(b.phone)
    phoneLimit(ctx, phone) // حدس رمز یک حساب، مستقل از IP محدود است
    const u = await db.prepare('SELECT * FROM users WHERE phone = ?').get(phone)
    // برای جلوگیری از افشای وجود حساب، در هر دو حالت یک پیام یکسان می‌دهیم.
    const ok = u ? await verifyPassword(String(b.password ?? ''), u.password_hash) : (await verifyPassword('x', 's1$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(64).toString('base64')), false)
    if (!ok) throw new HttpError(401, 'شماره یا رمز عبور اشتباه است.')
    // ارتقای هش قدیمی به پارامترهای جاری scrypt در اولین ورود موفق (توکن‌های قبلی باطل می‌شوند — مثل تغییر رمز)
    if (u && needsRehash(u.password_hash)) {
      const fresh = await hashPassword(String(b.password ?? ''))
      await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(fresh, u.id)
      u.password_hash = fresh
    }
    // کارت ۷.۱ — ورود دومرحله‌ای فقط برای حساب‌های کارکنانی (role = admin):
    // فعال → توکن مرحلهٔ «verify» (۵ دقیقه)؛ اجباری‌بودن در تنظیمات و فعال‌نکردن کارمند → مرحلهٔ «enroll» (۱۰ دقیقه).
    if (u.role === 'admin') {
      if (u.mfa_enabled) return { mfaRequired: true, mfaToken: signToken({ mfa: u.id, stage: 'verify' }, config.secret, 300) }
      if ((await getSettings(db)).mfaRequiredForStaff) return { mfaRequired: true, enroll: true, mfaToken: signToken({ mfa: u.id, stage: 'enroll' }, config.secret, 600) }
    }
    return session(u)
  })

  /* ---------- کارت ۷.۱ — ورود دومرحله‌ای (MFA) ---------- */

  // کاربرِ توکنِ MFA (مرحلهٔ verify/enroll) یا کاربرِ واردشده؛ توکن MFA هرگز نشست کامل نمی‌گیرد
  const mfaUser = async (ctx) => {
    if (ctx.user) return ctx.user
    const bearer = /^Bearer (.+)$/.exec(String(ctx.req.headers.authorization || ''))
    const p = bearer ? verifyToken(bearer[1], config.secret) : null
    if (!p || !p.mfa || !['verify', 'enroll'].includes(p.stage)) return null
    return db.prepare('SELECT * FROM users WHERE id = ?').get(p.mfa)
  }
  const staffOnly = (u) => {
    if (!u || u.role !== 'admin') throw new HttpError(403, 'این بخش فقط برای حساب‌های کارکنانی است.')
  }

  r.get('/api/auth/mfa/status', async (ctx) => {
    const u = await mfaUser(ctx)
    if (!u) throw new HttpError(401, 'ابتدا وارد شوید.')
    staffOnly(u)
    const required = u.role === 'admin' && !u.mfa_enabled && (await getSettings(db)).mfaRequiredForStaff
    return { enabled: !!u.mfa_enabled, pending: !!u.mfa_pending_secret, required }
  })

  // گام ۱ ثبت: رمز موقت ساخته می‌شود تا پس از اسکن/ورود دستی و تأیید کد، دائمی شود
  r.post('/api/auth/mfa/setup', async (ctx) => {
    const u = await mfaUser(ctx)
    if (!u) throw new HttpError(401, 'ابتدا وارد شوید.')
    staffOnly(u)
    if (u.mfa_enabled) throw new HttpError(400, 'ورود دومرحله‌ای از قبل فعال است؛ اول آن را خاموش کنید.')
    const secret = mfa.generateSecret()
    await db.prepare('UPDATE users SET mfa_pending_secret = ? WHERE id = ?').run(secret, u.id)
    return { secret, uri: mfa.otpauthUri(u.phone, secret) }
  })

  // گام ۲ ثبت: تأیید کدِ اپ authenticator → فعال‌سازی دائمی + کدهای بازیابی (فقط یک‌بار نمایش داده می‌شوند)
  r.post('/api/auth/mfa/enable', authLimit, async (ctx) => {
    const u = await mfaUser(ctx)
    if (!u) throw new HttpError(401, 'ابتدا وارد شوید.')
    staffOnly(u)
    if (!u.mfa_pending_secret) throw new HttpError(400, 'ابتدا «شروع ثبت» را بزنید.')
    if (!mfa.verifyTotp(u.mfa_pending_secret, v.obj(ctx.body).code)) {
      mfa.recordFail(u.id)
      throw new HttpError(400, 'کد واردشده درست نیست.', { code: 'کد درست نیست' })
    }
    mfa.clearFails(u.id)
    const recoveryCodes = mfa.generateRecoveryCodes(8)
    await tx(db, async () => {
      await db.prepare('UPDATE users SET mfa_secret = mfa_pending_secret, mfa_pending_secret = NULL, mfa_enabled = 1 WHERE id = ?').run(u.id)
      await db.prepare('DELETE FROM mfa_recovery_codes WHERE user_id = ?').run(u.id)
      for (const c of recoveryCodes) await db.prepare('INSERT INTO mfa_recovery_codes (user_id, code_hash) VALUES (?, ?)').run(u.id, mfa.recoveryHash(c))
    })
    await logAudit(db, { ...ctx, user: u, audit: { entity: 'کاربر', entityId: u.id, summary: 'فعال‌سازی ورود دومرحله‌ای (MFA)' } }, { method: 'POST', path: '/api/auth/mfa/enable' })
    return { ok: true, recoveryCodes }
  })

  // تأیید کد در ورود: توکن مرحلهٔ verify لازم است؛ کد TOTP یا یک کد بازیابی یک‌مصرف پذیرفته می‌شود
  r.post('/api/auth/mfa/verify', authLimit, async (ctx) => {
    const b = v.obj(ctx.body)
    const bearer = /^Bearer (.+)$/.exec(String(ctx.req.headers.authorization || ''))
    const p = bearer ? verifyToken(bearer[1], config.secret) : null
    if (!p || !p.mfa || p.stage !== 'verify') throw new HttpError(401, 'نشست ورود دومرحله‌ای نامعتبر یا منقضی است؛ دوباره وارد شوید.')
    const u = await db.prepare('SELECT * FROM users WHERE id = ?').get(p.mfa)
    if (!u || !u.mfa_enabled || u.role !== 'admin') throw new HttpError(401, 'شماره یا رمز عبور اشتباه است.')
    mfa.assertNotLocked(u.id)
    const code = String(b.code ?? '').trim()
    const usedRecovery = /^[A-Z0-9]{10}$/i.test(code) && code.length === 10
      ? await mfa.consumeRecoveryCode(db, u.id, code)
      : false
    if (!usedRecovery && !mfa.verifyTotp(u.mfa_secret, code)) {
      mfa.recordFail(u.id)
      throw new HttpError(401, 'کد تأیید درست نیست.')
    }
    mfa.clearFails(u.id)
    return session(u)
  })

  // خاموش‌کردن: فقط با رمز فعلی؛ کدهای بازیابی هم پاک می‌شوند
  r.post('/api/auth/mfa/disable', needUser, authLimit, async (ctx) => {
    const u = await db.prepare('SELECT * FROM users WHERE id = ?').get(ctx.user.id)
    staffOnly(u)
    if (!(await verifyPassword(String(v.obj(ctx.body).password ?? ''), u.password_hash))) throw new HttpError(400, 'رمز فعلی درست نیست.', { password: 'رمز درست نیست' })
    await tx(db, async () => {
      await db.prepare('UPDATE users SET mfa_secret = NULL, mfa_pending_secret = NULL, mfa_enabled = 0 WHERE id = ?').run(u.id)
      await db.prepare('DELETE FROM mfa_recovery_codes WHERE user_id = ?').run(u.id)
    })
    await logAudit(db, { ...ctx, audit: { entity: 'کاربر', entityId: u.id, summary: 'خاموش‌کردن ورود دومرحله‌ای (MFA)' } }, { method: 'POST', path: '/api/auth/mfa/disable' })
    return { ok: true }
  })

  r.get('/api/auth/me', needUser, async (ctx) => ({ ...publicUser(ctx.user), referralCode: await loyalty.ensureReferralCode(db, ctx.user.id) }))
  r.patch('/api/auth/me', needUser, async (ctx) => {
    const name = v.str(v.obj(ctx.body).name, 'name', { max: 80, label: 'نام' })
    await db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, ctx.user.id)
    return publicUser({ ...ctx.user, name })
  })
  // تغییر رمز: رمز فعلی لازم است؛ توکن جدید برگردانده می‌شود و توکن‌های قبلی باطل می‌شوند.
  r.post('/api/auth/password', needUser, authLimit, async (ctx) => {
    const b = v.obj(ctx.body)
    const u = await db.prepare('SELECT * FROM users WHERE id = ?').get(ctx.user.id)
    if (!(await verifyPassword(String(b.current ?? ''), u.password_hash))) throw new HttpError(400, 'رمز فعلی درست نیست.', { current: 'رمز فعلی درست نیست.' })
    const password = v.password(b.password)
    await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(password), u.id)
    return session(await db.prepare('SELECT * FROM users WHERE id = ?').get(u.id))
  })

  // امتیاز باشگاه مشتریان (کارت ۶.۱): مانده و تاریخچهٔ کاربر + قوانین جاری
  r.get('/api/points/mine', needUser, async ({ user }) => {
    const [balance, rules] = [await loyalty.balanceFor(db, user.id), await loyalty.rulesFor(db)]
    const transactions = await db.prepare(`SELECT id, order_id AS "orderId", delta, reason, note, created_at AS "createdAt", expires_at AS "expiresAt" FROM point_transactions WHERE user_id = ? ORDER BY id DESC LIMIT 100`).all(user.id)
    return { balance, ...rules, transactions }
  })

  // کارت ۶.۴ — رضایت پیام‌های تبلیغاتی: خاموش = هیچ پیام تبلیغاتی‌ای به کاربر نمی‌رود
  r.patch('/api/auth/marketing', needUser, async (ctx) => {
    const consent = v.bool(v.obj(ctx.body).consent)
    await db.prepare('UPDATE users SET marketing_consent = ? WHERE id = ?').run(consent ? 1 : 0, ctx.user.id)
    return { consent }
  })
  // لغو عضویت با پیوند یکتا (بدون نیاز به ورود)؛ پاسخ همیشه یکسان است تا وجود حساب لو نرود
  r.get('/api/unsubscribe', async ({ query }) => {
    const token = String(query.token || '').trim()
    if (token) await db.prepare('UPDATE users SET marketing_consent = 0 WHERE unsubscribe_token = ?').run(token)
    return { ok: true }
  })

  // کارت ۶.۵ — اعلان وب: اشتراک فقط برای کاربرِ واردشده (اجازهٔ مرورگر سمت کلاینت گرفته می‌شود)
  r.get('/api/push/key', () => ({ publicKey: config.pushVapidPublicKey || '' }))
  r.post('/api/push/subscribe', needUser, async (ctx) => subscribe(db, ctx.user.id, parseSubscription(ctx.body)))
  r.post('/api/push/unsubscribe', needUser, async (ctx) => { pushUnsubscribe(db, ctx.user.id, v.obj(ctx.body).endpoint); return { ok: true } })

  // کارت ۶.۷ — کیف پول: مانده و دفتر تراکنش کاربر + استفاده از کارت هدیه
  r.get('/api/wallet/mine', needUser, async ({ user }) => {
    const balance = await wallet.balanceFor(db, user.id)
    const transactions = await db.prepare(`SELECT id, order_id AS "orderId", delta, reason, note, code, created_at AS "createdAt" FROM wallet_transactions WHERE user_id = ? ORDER BY id DESC LIMIT 100`).all(user.id)
    return { balance, enabled: (await getSettings(db)).walletEnabled, transactions }
  })
  r.post('/api/gift-cards/redeem', needUser, giftRedeemLimit, async (ctx) => {
    const code = v.str(v.obj(ctx.body).code, 'code', { min: 4, max: 40, label: 'کد کارت هدیه' })
    const r = await wallet.redeemGiftCard(db, ctx.user.id, code)
    return { ok: true, amount: r.amount, balance: await wallet.balanceFor(db, ctx.user.id) }
  })

  /* ---------- سفارش ---------- */
  // کارت ۴.۷ — پیش‌نمایش هزینهٔ ارسال (پست/تیپاکس/باربری/تحویل حضوری) از ارائه‌دهندهٔ قابل تعویض.
  // مبلغ نهایی هنگام ثبت سفارش دوباره سمت سرور محاسبه می‌شود؛ اینجا فقط پیش‌نمایش است.
  r.post('/api/shipping/quote', shipQuoteLimit, async (ctx) => {
    const b = v.obj(ctx.body)
    const subtotal = v.int(b.subtotal, 'subtotal', { min: 0, label: 'مبلغ' })
    const shipMethod = b.shipMethod == null || b.shipMethod === '' ? 'post' : String(b.shipMethod)
    if (!SHIP_METHODS.includes(shipMethod)) throw new HttpError(400, 'روش ارسال نامعتبر است.', { shipMethod: 'نامعتبر' })
    const province = v.optStr(b.province, 'province', { max: 60, label: 'استان' })
    const city = v.optStr(b.city, 'city', { max: 60, label: 'شهر' })
    const q = await quoteShipping({ db, config, providers }, { subtotal, shipMethod, province, city })
    const selected = q.offers.find((o) => o.method === shipMethod)
    return { ...q, method: shipMethod, shipping: selected?.cost ?? 0 }
  })

  // کلید یکتای ثبت سفارش (Idempotency-Key): اگر مشتری دوبار کلیک کند یا اینترنت قطع و وصل شود و درخواست تکرار شود،
  // همان سفارشِ قبلی برمی‌گردد و سفارش و کسر موجودی دوباره انجام نمی‌شود. کلیدها در دیتابیس نگه‌داری می‌شوند
  // (با ری‌استارت و چند نمونه سرور هم کار می‌کند)؛ درخواست‌های هم‌زمانِ هم‌کلید روی کلید یکتا منتظر می‌مانند.
  r.post('/api/orders', orderLimit, async (ctx) => {
    const rawKey = String(ctx.req.headers['idempotency-key'] || '')
    const key = /^[A-Za-z0-9_-]{8,64}$/.test(rawKey) ? rawKey : null
    const replay = async () => {
      const hit = await db.prepare("SELECT result FROM idempotency_keys WHERE key = ? AND result <> '' AND created_at > now() - interval '15 minutes'").get(key)
      return hit ? JSON.parse(hit.result) : null
    }
    if (key) {
      const prev = await replay()
      if (prev) { ctx.status = 200; return prev }
    }
    const b = v.obj(ctx.body)
    const c = v.obj(b.customer)
    const customer = {
      name: v.str(c.name, 'name', { max: 80, label: 'نام' }),
      phone: v.phone(c.phone),
      city: v.str(c.city, 'city', { max: 60, label: 'شهر' }),
      address: (b.shipMethod === 'pickup' && !String(c.address ?? '').trim()) ? '' : v.str(c.address, 'address', { min: 8, max: 400, label: 'نشانی' }),
      note: v.optStr(c.note, 'note', { max: 400, label: 'توضیحات' }),
      email: v.optStr(c.email, 'email', { max: 120, label: 'ایمیل' }),
    }
    if (customer.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(customer.email)) throw new HttpError(400, 'ایمیل نامعتبر است.', { email: 'ایمیل نامعتبر است.' })
    const shipMethod = b.shipMethod == null || b.shipMethod === '' ? 'post' : b.shipMethod
    if (!SHIP_METHODS.includes(shipMethod)) throw new HttpError(400, 'روش ارسال نامعتبر است.', { shipMethod: 'نامعتبر' })
    const payment = b.payment == null || b.payment === '' ? 'cash' : b.payment
    if (!['cash', 'online', 'installment'].includes(payment)) throw new HttpError(400, 'روش پرداخت نامعتبر است.', { payment: 'نامعتبر' })
    const province = v.optStr(c.province, 'province', { max: 60, label: 'استان' })
    const postalRaw = normDigits(String(c.postal ?? '')).replace(/[\s-]/g, '')
    if (postalRaw && !/^\d{10}$/.test(postalRaw)) throw new HttpError(400, 'کد پستی باید ۱۰ رقم باشد.', { postal: 'کد پستی باید ۱۰ رقم باشد.' })
    // تحویل حضوری: نشانی لازم نیست
    if (shipMethod === 'pickup' && !customer.address) customer.address = 'تحویل حضوری از فروشگاه'
    if (!Array.isArray(b.items) || b.items.length < 1 || b.items.length > 50) throw new HttpError(400, 'سبد خرید خالی یا نامعتبر است.', { items: 'سبد خرید خالی یا نامعتبر است.' })
    const buyer = parseBuyerInfo(c)
    const installmentMonths = payment === 'installment' ? v.int(b.installmentMonths, 'installmentMonths', { min: 1, max: 60, label: 'مدت اقساط' }) : null
    const out = await tx(db, async () => {
      if (key) {
        await db.prepare("DELETE FROM idempotency_keys WHERE key = ? AND created_at <= now() - interval '15 minutes'").run(key)
        const claimed = await db.prepare("INSERT INTO idempotency_keys (key) VALUES (?) ON CONFLICT (key) DO NOTHING").run(key)
        if (!claimed.changes) {
          const prev = await replay() // درخواست هم‌کلید دیگری همین الان سفارش را ساخته است
          if (prev) return { replay: prev }
        }
      }
      const { lines, subtotal } = await priceCart(db, b.items, { discountPercent: await discountFor(db, ctx.user) }) // قیمت همیشه از دیتابیس خوانده می‌شود، نه از کلاینت
      let total = subtotal
      // شناسهٔ سفارش هنوز ساخته نشده؛ شناسه‌های تاریخچه نگه داشته می‌شوند و بعد از INSERT به سفارش می‌چسبند.
      const mvIds = await adjustStock(db, lines, -1, { reason: 'order', userId: ctx.user?.id ?? null, note: 'ثبت سفارش' })
      let discount = 0, couponCode = ''
      if (b.coupon != null && String(b.coupon).trim() !== '') {
        const cp = await checkCoupon(db, b.coupon, subtotal)
        discount = cp.discount; couponCode = cp.code
        await useCoupon(db, cp.id)
      }
      // کارت ۶.۱ — مصرف امتیاز: فقط کاربرِ واردشده؛ سمت سرور از دفترکل چک می‌شود؛
      // سقف تخفیف امتیاز درصدی از مبلغ کالاها پس از کد تخفیف است. مهمان: b.points نادیده گرفته می‌شود.
      // کارت ۶.۲ — تخفیف پلکانی: بالاترین پلهٔ برقرار بر جمع کالاها (قبل از امتیاز و ارسال)
      const stAll = await getSettings(db)
      const tier = tierFor(parseTiers(stAll.tierDiscount), subtotal)
      const tierDiscount = tier ? Math.floor((subtotal * tier.pct) / 100) : 0
      let pointsUsed = 0, pointsDiscount = 0
      if (ctx.user && Number(b.points) > 0) {
        const rules = await loyalty.rulesFor(db)
        if (!rules.value) throw new HttpError(400, 'امتیاز اکنون قابل استفاده نیست.', { points: 'غیرفعال' })
        const balance = await loyalty.balanceFor(db, ctx.user.id)
        const cap = Math.floor(((subtotal - discount - tierDiscount) * rules.maxPercent) / 100)
        const maxPoints = Math.min(balance, Math.floor(cap / rules.value))
        pointsUsed = v.int(b.points, 'points', { min: 1, max: 1_000_000, label: 'امتیاز' })
        if (pointsUsed > maxPoints) throw new HttpError(400, `حداکثر ${maxPoints.toLocaleString('fa-IR')} امتیاز برای این سفارش قابل استفاده است.`, { points: 'بیش از سقف یا مانده' })
        pointsDiscount = pointsUsed * rules.value
      }
      // کارت ۶.۷ — پرداخت با کیف پول: فقط کاربرِ واردشده و فقط با سوییچ تنظیمات؛
      // سقف = ماندهٔ کیف پول و مبلغِ کالاها پس از تخفیف‌ها (ارسال با کیف پول پوشش داده نمی‌شود).
      let walletUsed = 0
      if (ctx.user && Number(b.wallet) > 0) {
        if (!stAll.walletEnabled) throw new HttpError(400, 'پرداخت با کیف پول فعال نیست.', { wallet: 'غیرفعال' })
        const balance = await wallet.balanceFor(db, ctx.user.id)
        const payable = Math.max(0, subtotal - discount - tierDiscount - pointsDiscount)
        const maxWallet = Math.min(balance, payable)
        walletUsed = v.int(b.wallet, 'wallet', { min: 1, max: 1_000_000_000, label: 'مبلغ کیف پول' })
        walletUsed = Math.min(walletUsed, maxWallet) // درخواستِ بیش از مانده/سقف بی‌صدا به همان سقف محدود می‌شود
      }
      const st = await getSettings(db)
      // هزینهٔ ارسال سمت سرور و از ارائه‌دهندهٔ ارسال گرفته می‌شود (کارت ۴.۷)؛ مقدارِ ارسالیِ کلاینت هرگز ملاک نیست.
      const shipping = await shippingCostFor({ db, config, providers }, { subtotal, shipMethod, province, city: customer.city })
      total = subtotal - discount - tierDiscount - pointsDiscount - walletUsed + shipping
      if (payment === 'online' && !st.onlinePayment) throw new HttpError(400, 'پرداخت آنلاین فعال نیست.', { payment: 'پرداخت آنلاین فعال نیست.' })
      if (payment === 'installment') {
        if (!st.installmentPayment) throw new HttpError(400, 'پرداخت اقساطی فعال نیست.', { payment: 'پرداخت اقساطی فعال نیست.' })
        const info = await providers.installment.getPlans({ amount: total })
        if (!info.eligible || !info.plans.some((x) => x.months === installmentMonths)) throw new HttpError(400, 'مبلغ یا مدت اقساط مجاز نیست.', { installmentMonths: 'مدت اقساط نامعتبر است.' })
      }
      const id = Number((await db.prepare('INSERT INTO orders (user_id, name, phone, city, address, note, total, province, postal, ship_method, payment, shipping, discount, coupon, installment_months, invoice_company, invoice_eco_code, invoice_national_id, email, tier_discount) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(ctx.user?.id ?? null, customer.name, customer.phone, customer.city, customer.address, customer.note, total, province, postalRaw, shipMethod, payment, shipping, discount, couponCode, installmentMonths, buyer.company, buyer.economicCode, buyer.nationalId, customer.email, tierDiscount)).lastInsertRowid)
      // کد سفارش: پیشوند AB + ۱۲ نویسهٔ تصادفی base32 (قابل حدس نیست؛ کدِ ترتیبی AB100001 حدس‌پذیر بود)
      const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
      const raw = crypto.randomBytes(12)
      const code = `AB${[...raw].map((b) => B32[b & 31]).join('')}`
      await db.prepare('UPDATE orders SET code = ? WHERE id = ?').run(code, id)
      // کارت ۶.۱ — کسر امتیاز مصرف‌شده در دفترکل (داخل همان تراکنش سفارش)
      if (pointsUsed > 0) {
        await db.prepare('UPDATE orders SET points_redeemed = ? WHERE id = ?').run(pointsUsed, id)
        await loyalty.insertTx(db, { userId: ctx.user.id, orderId: id, delta: -pointsUsed, reason: 'redeem_order', note: `استفاده در سفارش ${code}` })
      }
      // کارت ۶.۷ — کسر کیف پول در دفترکل (داخل همان تراکنش سفارش)
      if (walletUsed > 0) {
        await db.prepare('UPDATE orders SET wallet_used = ? WHERE id = ?').run(walletUsed, id)
        await wallet.insertTx(db, { userId: ctx.user.id, orderId: id, delta: -walletUsed, reason: 'order_payment', note: `پرداخت سفارش ${code}` })
      }
      const ins = db.prepare('INSERT INTO order_items (order_id, product_id, variant_id, name, price, qty) VALUES (?, ?, ?, ?, ?, ?)')
      for (const l of lines) await ins.run(id, l.productId, l.variantId, l.name, l.price, l.qty)
      if (mvIds.length) await db.prepare(`UPDATE stock_movements SET order_id = ? WHERE id IN (${mvIds.map(() => '?').join(',')})`).run(id, ...mvIds)
      const result = { id, code, total, subtotal, shipping, discount, coupon: couponCode, tierDiscount, pointsUsed, pointsDiscount, walletUsed, status: 'pending', payment, paymentStatus: 'pending', installmentMonths }
      if (key) await db.prepare('UPDATE idempotency_keys SET result = ? WHERE key = ?').run(JSON.stringify(result), key)
      return { result }
    })
    if (out.replay) { ctx.status = 200; return out.replay }
    fire(notifyOrderStatus({ db, config, providers }, { code: out.result.code, phone: customer.phone, email: customer.email }, 'pending'))
    if (Math.random() < 0.02) db.prepare("DELETE FROM idempotency_keys WHERE created_at < now() - interval '1 day'").run().catch(() => {})
    ctx.status = 201
    return out.result
  })

  // پیش‌نمایش کد تخفیف در سبد خرید (قیمت نهایی هنگام ثبت سفارش دوباره سمت سرور محاسبه می‌شود)
  r.post('/api/coupons/check', trackLimit, async (ctx) => {
    const b = v.obj(ctx.body)
    const subtotal = v.int(b.subtotal, 'subtotal', { min: 0, label: 'مبلغ' })
    const cp = await checkCoupon(db, b.code, subtotal)
    return { code: cp.code, type: cp.type, value: cp.value, discount: cp.discount }
  })

  // لغو سفارش در انتظار توسط خود مشتری
  r.post('/api/orders/:id/cancel', needUser, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const o = await db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(id, ctx.user.id)
    if (!o) throw new HttpError(404, 'سفارش پیدا نشد.')
    if (o.status !== 'pending') throw new HttpError(409, 'فقط سفارش «در انتظار تأیید» قابل لغو است؛ برای بقیه با فروشگاه تماس بگیرید.')
    await tx(db, () => setOrderStatus(db, o, 'cancelled'))
    fire(notifyOrderStatus({ db, config, providers }, o, 'cancelled'))
    return serializeOrder({ ...o, status: 'cancelled' }, await db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(o.id))
  })

  r.get('/api/orders/mine', needUser, async ({ user }) => {
    const orders = await db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(user.id)
    return withItems(orders)
  })

  // پیگیری سفارش مهمان: کد سفارش + شماره موبایل
  // کارت ۴.۸ — کنار وضعیت سفارش، «کد رهگیری مرسوله» و (در صورت پشتیبانیِ ارائه‌دهنده) رویدادهای
  // رهگیری هم برمی‌گردد؛ خطای سرویس رهگیری فقط «اطلاعات در دسترس نیست» است و این پاسخ را نمی‌شکند.
  r.get('/api/orders/track', trackLimit, async (ctx) => {
    const code = v.str(String(ctx.query.code || '').toUpperCase(), 'code', { max: 20, label: 'کد سفارش' })
    const phone = v.phone(ctx.query.phone)
    trackCodeLimit(ctx, code) // حدس کد/شماره مستقل از IP محدود می‌شود
    trackPhoneLimit(ctx, phone)
    const o = await db.prepare('SELECT * FROM orders WHERE code = ? AND phone = ?').get(code, phone)
    if (!o) throw new HttpError(404, 'سفارشی با این مشخصات پیدا نشد.') // پیام یافتن/نیافتن یکسان نگه داشته می‌شود
    const out = (await withItems([o]))[0]
    const tracking = await trackShipment(providers, { code: out.trackingCode, shipMethod: o.ship_method, status: o.status, shippedAt: out.shippedAt })
    return tracking ? { ...out, tracking } : out
  })

  /* ---------- تماس و نظر ---------- */
  r.post('/api/contact', contactLimit, async (ctx) => {
    const b = v.obj(ctx.body)
    const name = v.str(b.name, 'name', { min: 2, max: 80, label: 'نام' })
    const phone = v.phone(b.phone)
    const message = v.str(b.message, 'message', { min: 5, max: 1000, label: 'پیام' })
    await db.prepare('INSERT INTO contact_messages (name, phone, message) VALUES (?, ?, ?)').run(name, phone, message)
    ctx.status = 201
    return { ok: true }
  })

  r.post('/api/products/:slug/reviews', needUser, reviewLimit, async (ctx) => {
    const p = await db.prepare('SELECT id FROM products WHERE slug = ?').get(ctx.params.slug)
    if (!p) throw new HttpError(404, 'محصول پیدا نشد.')
    const b = v.obj(ctx.body)
    const rating = v.int(b.rating, 'rating', { min: 1, max: 5, label: 'امتیاز' })
    const body = v.optStr(b.body, 'body', { max: 800, label: 'متن نظر' })
    try { await db.prepare('INSERT INTO reviews (product_id, user_id, rating, body) VALUES (?, ?, ?, ?)').run(p.id, ctx.user.id, rating, body) }
    catch (e) { if (isUnique(e)) throw new HttpError(409, 'قبلاً برای این محصول نظر ثبت کرده‌اید.'); throw e }
    ctx.status = 201
    return { ok: true, message: 'نظر شما پس از تأیید نمایش داده می‌شود.' }
  })
}
