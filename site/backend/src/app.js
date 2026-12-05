import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import zlib from 'node:zlib'
import { promisify } from 'node:util'
import { pipeline } from 'node:stream'
import { createRouter, readBody, readRaw, HttpError } from './http.js'
import { verifyToken, pwStamp } from './auth.js'
import { registerPublic } from './routes/public.js'
import { registerAdmin } from './routes/admin.js'
import { registerPayments } from './routes/payments.js'
import { registerCatalog } from './routes/catalog.js'
import { registerAuthOtp } from './routes/auth-otp.js'
import { registerInvoices } from './routes/invoices.js'
import { registerQa } from './routes/qa.js'
import { registerReturns } from './routes/returns.js'
import { registerAlerts } from './routes/alerts.js'
import { registerTickets } from './routes/tickets.js'
import { registerB2b } from './routes/b2b.js'
import { routePermission, can, FORBIDDEN } from './permissions.js'
import { logAudit } from './audit.js'
import { logError } from './errors.js'

const gzip = promisify(zlib.gzip)

// پاسخ‌های عمومیِ کاتالوگ که برای همهٔ بازدیدکننده‌ها یکسان‌اند و در حافظه کش می‌شوند.
// فهرست‌ها چند ثانیه در مرورگر هم نگه داشته می‌شوند؛ صفحهٔ محصول و موجودی همیشه با ETag دوباره‌سنجی می‌شوند (۳۰۴ سریع).
const LIST_CACHE = /^\/api\/(products|categories|brands|slides|banners|settings)\/?$/
const LIVE_CACHE = /^\/api\/(stock|products\/[^/]+)\/?$/
const CACHE_MAX_ENTRIES = 400
// کلید کش فقط با پارامترهای whitelist ساخته می‌شود؛ رشتهٔ کوئری دلخواه (مثلاً ?x=1&y=2) کلید جدید نمی‌سازد
// و کش با ورودی‌های بی‌اثر شلوغ/مسدود نمی‌شود.
const CACHE_QUERY_WHITELIST = ['q', 'category', 'brand', 'sort', 'page', 'limit', 'min', 'max', 'sale', 'stock', 'facets', 'fields', 'ids', 'specs']
const cacheKeyOf = (url) => {
  const params = [...url.searchParams.entries()]
    .filter(([k]) => CACHE_QUERY_WHITELIST.includes(k))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return url.pathname + (params.length ? '?' + params.map(([k, v]) => `${k}=${v}`).join('&') : '')
}

export function createApp({ db, config, providers }) {
  const router = createRouter()

  // .auth: این هندلرها (گارد ورود) در مرحلهٔ pre و «پیش از» limiterها اجرا می‌شوند تا درخواستِ
  // بدون احراز هویت، سهمیهٔ limiterِ IP را مصرف نکند.
  const needUser = (ctx) => { if (!ctx.user) throw new HttpError(401, 'ابتدا وارد شوید.') }
  needUser.auth = true
  const needAdmin = (ctx) => {
    needUser(ctx)
    if (ctx.user.role !== 'admin') throw new HttpError(403, 'دسترسی مجاز نیست.')
  }
  needAdmin.auth = true
  registerCatalog(router, { db, config })
  registerPublic(router, { db, config, needUser, providers })
  registerAuthOtp(router, { db, config, needUser, providers })
  registerInvoices(router, { db, config, needUser, providers })
  registerPayments(router, { db, config, providers, needAdmin })
  registerQa(router, { db, config, needUser, needAdmin })
  registerReturns(router, { db, config, providers, needUser, needAdmin })
  registerAlerts(router, { db, config, needUser })
  registerTickets(router, { db, config, needUser, needAdmin, providers })
  registerB2b(router, { db, config, providers, needUser, needAdmin })
  registerAdmin(router, { db, config, needAdmin, providers })

  // پشت پروکسی مورداعتماد (Nginx): IP واقعی کاربر. تعداد پروکسی‌های مورداعتماد از config می‌آید
  // (TRUSTED_PROXY_COUNT، پیش‌فرض ۱) و از «انتهای» X-Forwarded-For به همان تعداد شمرده می‌شود؛
  // مقادیرِ قبلیِ زنجیره را کاربر می‌تواند جعل کند.
  // اگر پروکسی X-Real-IP بفرستد، همان ملاک است (فقط اولین پروکسیِ مورداعتماد باید آن را ست کند).
  const clientIp = (req) => {
    const socket = req.socket.remoteAddress || 'unknown'
    if (!config.trustProxy) return socket
    const real = req.headers['x-real-ip']
    if (typeof real === 'string' && real.trim()) return real.trim()
    const xff = req.headers['x-forwarded-for']
    if (typeof xff === 'string' && xff.trim()) {
      const parts = xff.split(',').map((s) => s.trim()).filter(Boolean)
      const n = Math.max(1, config.trustedProxyCount || 1)
      return parts[Math.max(0, parts.length - n)] || socket
    }
    return socket
  }

  // کش پاسخ‌ها: با هر درخواست نوشتنیِ موفق (سفارش، ویرایش مدیر، نظر، آپلود…) نسخه بالا می‌رود و همهٔ کش‌ها باطل می‌شوند.
  let version = 0
  const cache = new Map()
  const cacheTtl = config.cacheTtlMs ?? 15_000
  const invalidate = () => { version++ }

  async function handler(req, res) {
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store', Vary: 'Origin, Accept-Encoding',
    }
    const origin = req.headers.origin
    if (origin && config.corsOrigins.includes(origin)) {
      headers['Access-Control-Allow-Origin'] = origin
      headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, PATCH, DELETE, OPTIONS'
      headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, Idempotency-Key'
      headers['Access-Control-Max-Age'] = '600'
    }
    const wantsGzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '')
    // ارسال بدنهٔ JSON؛ پاسخ‌های بزرگ‌تر از ۱ کیلوبایت (اگر مرورگر بپذیرد) فشرده می‌شوند.
    const sendBuf = (status, buf, gz, extra) => {
      const h = { ...headers, ...extra }
      if (gz && wantsGzip) { h['Content-Encoding'] = 'gzip'; buf = gz }
      h['Content-Length'] = buf.length
      res.writeHead(status, h)
      res.end(buf)
    }
    const send = async (status, body) => {
      if (status === 204 || body === undefined) { res.writeHead(status, headers); return res.end() }
      const buf = Buffer.from(JSON.stringify(body))
      sendBuf(status, buf, wantsGzip && buf.length > 1024 ? await gzip(buf) : null)
    }
    try {
      if (req.method === 'OPTIONS') return send(204)
      const url = new URL(req.url, 'http://x')
      // فایل‌های آپلودشده (نام تصادفی ۳۲ هگز؛ هیچ مسیر دلخواهی خوانده نمی‌شود) — به‌صورت استریم، بدون بلوکه‌کردن سرور
      // نکتهٔ امنیتی: در uploadDir فقط رسانهٔ محصول (تصویر/PDF دیتاشیت) ذخیره می‌شود که مدیر «محتوا» آپلود می‌کند؛
      // سند خصوصی کاربر (مدرک هویتی و…) اینجا نگه داشته نمی‌شود؛ اگر روزی اضافه شد، سروِ آن باید کنترل دسترسی داشته باشد.
      const up = req.method === 'GET' && /^\/uploads\/([a-f0-9]{32}\.(png|jpg|webp|gif|pdf))$/.exec(url.pathname)
      if (up) {
        const file = path.join(config.uploadDir, up[1])
        const st = await fs.promises.stat(file).catch(() => null)
        if (!st) return send(404, { error: 'فایل پیدا نشد.' })
        const types = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf' }
        // PDF هرگز inline اجرا نمی‌شود (باگ خوانندهٔ PDF): دانلود اجباری + sandbox بدون اسکریپت/same-origin
        const pdf = up[2] === 'pdf'
        const extra = pdf ? { 'Content-Disposition': 'attachment', 'Content-Security-Policy': "sandbox; default-src 'none'" } : { 'Cross-Origin-Resource-Policy': 'cross-origin' }
        res.writeHead(200, { ...headers, 'Content-Type': types[up[2]], 'Content-Length': st.size, 'Cache-Control': 'public, max-age=31536000, immutable', ...extra })
        return pipeline(fs.createReadStream(file), res, () => {})
      }

      // کش پاسخ‌های عمومی: فقط GET بدون هدر Authorization (پاسخِ شخصی‌سازی‌شده کش نمی‌شود)
      const cacheable = req.method === 'GET' && !req.headers.authorization && (LIST_CACHE.test(url.pathname) || LIVE_CACHE.test(url.pathname))
      const cacheKey = cacheable ? cacheKeyOf(url) : null
      if (cacheable) {
        const hit = cache.get(cacheKey)
        if (hit && hit.ver === version && Date.now() - hit.at < cacheTtl) {
          if (req.headers['if-none-match'] === hit.etag) { res.writeHead(304, { ...headers, ETag: hit.etag, 'Cache-Control': hit.cc }); return res.end() }
          return sendBuf(200, hit.buf, hit.gz, { ETag: hit.etag, 'Cache-Control': hit.cc })
        }
      }

      const route = router.routes.find((r) => r.method === req.method && r.re.test(url.pathname))
      if (!route) return send(404, { error: 'مسیر پیدا نشد.' })
      const m = route.re.exec(url.pathname)
      const params = {}
      route.keys.forEach((k, i) => { try { params[k] = decodeURIComponent(m[i + 1]) } catch { throw new HttpError(400, 'آدرس نامعتبر است.') } })
      const ctx = { req, res, db, params, query: Object.fromEntries(url.searchParams), body: undefined, ip: clientIp(req), headers, status: 200, user: null }
      const bearer = /^Bearer (.+)$/.exec(req.headers.authorization || '')
      if (bearer) {
        const p = verifyToken(bearer[1], config.secret)
        const u = p ? await db.prepare('SELECT id, phone, name, role, staff_role, password_hash, phone_verified_at, segment, partner_status, marketing_consent FROM users WHERE id = ?').get(p.sub) : null
        if (u && p.pv === pwStamp(u.password_hash)) ctx.user = { id: u.id, phone: u.phone, name: u.name, role: u.role, staff_role: u.staff_role, phone_verified_at: u.phone_verified_at, segment: u.segment, partner_status: u.partner_status, marketing_consent: u.marketing_consent }
      }
      // کارت ۴.۴ — سطح دسترسی: هر مسیر /api/admin باید مجوزِ صریخ در permissions.js داشته باشد
      // (مسیرِ بدون مجوز یا نقشِ بدون مجوز → 403)؛ نبودِ ورودی در همان تست پوشش G1 خطا می‌گیرد.
      if (route.path.startsWith('/api/admin')) {
        needAdmin(ctx)
        const perm = routePermission(req.method, route.path)
        if (!perm || !can(ctx.user, perm)) throw new HttpError(403, FORBIDDEN)
      }
      // مرحلهٔ pre: گاردهای ورود، سپس limiterها — هر دو پیش از خواندن بدنه تا درخواست‌های ردشده بدنه نخوانند
      for (const h of route.handlers) if (h.auth) h(ctx)
      for (const h of route.handlers) if (h.pre) h(ctx)
      if (route.raw) { if (route.raw !== 'material') needAdmin(ctx); ctx.rawBody = await readRaw(req, route.raw === 'doc' ? config.docUploadLimit : config.uploadLimit) }
      else if (['POST', 'PUT', 'PATCH'].includes(req.method)) ctx.body = await readBody(req, config.bodyLimit)
      const ver = version // نسخه‌ای که این پاسخ بر اساس آن ساخته می‌شود (اگر وسط کار تغییر کند، کش نمی‌شود)
      let out
      for (const h of route.handlers) if (!h.pre && !h.auth) out = await h(ctx)
      // کارت ۴.۵ — ثبت تغییرات: هر درخواست نوشتنیِ موفقِ /api/admin (ایجاد/ویرایش/حذف) ثبت می‌شود.
      // فقط «چه کسی / چه عملی / کِی» + شرح کوتاهِ بدون PII ذخیره می‌شود؛ بدنهٔ درخواست ذخیره نمی‌شود.
      // درخواستِ ناموفق (4xx/5xx) ثبت نمی‌شود چون تغییری رخ نداده است.
      if (route.path.startsWith('/api/admin') && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && ctx.status < 400 && ctx.user) {
        await logAudit(db, ctx, { method: req.method, path: route.path })
      }
      if (req.method !== 'GET' && ctx.status < 400) invalidate()
      if (ctx.rawResponse !== undefined) { res.writeHead(200, { ...headers, 'Content-Type': ctx.rawType || 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }); return res.end(ctx.rawResponse) }
      if (cacheable && ctx.status === 200 && out !== undefined) {
        const buf = Buffer.from(JSON.stringify(out))
        const gz = buf.length > 1024 ? await gzip(buf) : null
        const etag = `"${crypto.createHash('sha1').update(buf).digest('base64url').slice(0, 22)}"`
        const cc = LIVE_CACHE.test(url.pathname) ? 'public, no-cache' : 'public, max-age=10, stale-while-revalidate=60'
        // اگر حین ساختِ پاسخ نسخهٔ کش عوض شده (نوشتنیِ موفقِ هم‌زمان)، این پاسخِ کهنه کش نمی‌شود
        if (cache.size >= CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value)
        if (ver === version) cache.set(cacheKey, { ver, at: Date.now(), buf, gz, etag, cc })
        if (req.headers['if-none-match'] === etag) { res.writeHead(304, { ...headers, ETag: etag, 'Cache-Control': cc }); return res.end() }
        return sendBuf(200, buf, gz, { ETag: etag, 'Cache-Control': cc })
      }
      return await send(out === undefined && ctx.status === 200 ? 204 : ctx.status, out)
    } catch (e) {
      if (res.headersSent) { res.destroy(); return }
      if (e instanceof HttpError) return send(e.status, { error: e.message, details: e.details })
      // کارت ۷.۴ — خطای غیرمنتظره (500) در error_log ثبت می‌شود؛ فقط متد/مسیر/IP/کاربر، بدون بدنهٔ درخواست
      // logError هرگز نباید جلوی ارسال 500 را بگیرد (catch داخلی + .catch بیرونی)
      logError(db, { scope: 'http', message: e?.message || String(e), method: req.method, path: url.pathname, ip: clientIp(req), userId: ctx.user?.id ?? null, detail: { name: e?.name, stack: String(e?.stack || '').split('\n').slice(0, 4).join('\n') } }).catch(() => {})
      console.error('[error]', req.method, req.url, e)
      return send(500, { error: 'خطای داخلی سرور.' })
    }
  }

  // تایم‌اوت‌ها: اتصال‌های کند/نیمه‌باز (مثل slowloris) منابع سرور را اشغال نمی‌کنند. keepAlive کمی بیشتر از Nginx (۶۰ ثانیه) است.
  const server = http.createServer({ keepAliveTimeout: 65_000, headersTimeout: 20_000, requestTimeout: 30_000 }, handler)
  // routes برای تست پوشش مجوزها (G1) برمی‌گردد؛ رفتار HTTP تغییری نمی‌کند.
  return { handler, server, invalidate, routes: router.routes }
}
