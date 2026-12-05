import crypto from 'node:crypto'

export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production'
  let secret = env.AUTH_SECRET
  if (!secret || secret.length < 32) {
    if (production) throw new Error('AUTH_SECRET باید حداقل ۳۲ نویسه باشد (محیط production).')
    secret = crypto.randomBytes(32).toString('hex')
    console.warn('[config] AUTH_SECRET تنظیم نشده؛ کلید موقت ساخته شد (با هر اجرا عوض می‌شود و توکن‌ها باطل می‌شوند).')
  }
  if (production && !env.DATABASE_URL) throw new Error('DATABASE_URL باید تنظیم شود (محیط production).')
  if (production && !env.SITE_URL) throw new Error('SITE_URL باید تنظیم شود (محیط production؛ مثلاً https://example.ir).')
  if (production && !env.CORS_ORIGIN) throw new Error('CORS_ORIGIN باید تنظیم شود (محیط production؛ دامنه‌های مجاز با کاما).')
  return {
    production,
    port: Number(env.PORT) || 3000,
    siteUrl: (env.SITE_URL || '').replace(/\/$/, ''),
    // PostgreSQL: postgres://کاربر:رمز@میزبان:5432/نام_دیتابیس
    databaseUrl: env.DATABASE_URL || (production ? '' : 'postgres://postgres:postgres@localhost:5432/aban'),
    // ارائه‌دهنده‌های قابل تعویض (فایل src/providers/<نوع>/<نام>.js)؛ تا زمان تهیهٔ سرویس واقعی fake
    providers: {
      payment: env.PAYMENT_PROVIDER || 'fake',
      installment: env.INSTALLMENT_PROVIDER || 'fake',
      sms: env.SMS_PROVIDER || 'fake',
      email: env.EMAIL_PROVIDER || 'fake',
      // ارسال (پست/تیپاکس/باربری) — کارت ۴.۷؛ پیش‌فرض شبیه‌سازِ آزمایشی تا سرویس واقعی تهیه شود
      shipping: env.SHIPPING_PROVIDER || 'fake',
      push: env.PUSH_PROVIDER || 'fake',
      // کارت ۷.۶ — سامانهٔ مؤدیان: پیش‌فرض «none»؛ اتصال واقعی فقط با دسترسی رسمی کارفرما (TAX_PROVIDER + کلیدها)
      tax: env.TAX_PROVIDER || 'none',
    },
    // روی production ارائه‌دهندهٔ فیک بدون این پرچم بالا نمی‌آید (هر کسی می‌توانست «پرداخت موفق» بزند)
    // کارت ۶.۵ — کلید عمومی VAPID برای مرورگر (کلید خصوصی فقط در ارائه‌دهندهٔ push از env خوانده می‌شود)
    pushVapidPublicKey: env.PUSH_VAPID_PUBLIC_KEY || '',
    // ارائه‌دهندهٔ فیک هرگز در production فعال نمی‌شود (پرچم ALLOW_FAKE_PROVIDERS فقط در dev/test اثر دارد)؛
    // بازهم لایهٔ دوم در providers/index.js اگر فکی در production بالا بیاید استارت را متوقف می‌کند.
    allowFakeProviders: !production && env.ALLOW_FAKE_PROVIDERS === 'true',
    dbPoolMax: Number(env.DB_POOL_MAX) || 10,
    dbSsl: env.DB_SSL === 'true', // برای دیتابیس‌های مدیریت‌شده (ابری) که SSL می‌خواهند
    dbSslCa: env.DB_SSL_CA || '', // مسیر فایل CA یا خود PEM؛ گواهی سرور با rejectUnauthorized:true سنجیده می‌شود
    uploadDir: env.UPLOAD_DIR || './uploads',
    uploadLimit: 3 * 1024 * 1024,
    docUploadLimit: 15 * 1024 * 1024, // کاتالوگ/دیتاشیت PDF
    fileUploadLimit: 15 * 1024 * 1024, // کاتالوگ/دیتاشیت PDF
    secret,
    corsOrigins: (env.CORS_ORIGIN || 'http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean),
    trustProxy: env.TRUST_PROXY === 'true',
    // تعداد پروکسی‌های مورداعتماد در زنجیره (برای خواندن IP واقعی از انتهای X-Forwarded-For)
    trustedProxyCount: Number(env.TRUSTED_PROXY_COUNT) || 1,
    tokenTtlSec: 7 * 24 * 3600,
    limits: {
      // سقف بر اساس IP است و بسیاری از کاربران موبایل در ایران پشت یک IP مشترک‌اند، پس سخاوتمندانه‌تر است؛
      // حدس رمز یک حساب مشخص با سقف جداگانهٔ «به‌ازای شماره» (authPhone) محدود می‌شود.
      auth: { windowMs: 15 * 60_000, max: 40 },
      authPhone: { windowMs: 15 * 60_000, max: 10 },
      track: { windowMs: 15 * 60_000, max: 30 },
      // سقف جداگانهٔ حدس کد سفارش/شماره موبایل در مسیرهای مهمان (پیگیری و پرداخت)
      trackCode: { windowMs: 15 * 60_000, max: 10 },
      trackPhone: { windowMs: 15 * 60_000, max: 10 },
      payCode: { windowMs: 15 * 60_000, max: 10 },
      payPhone: { windowMs: 15 * 60_000, max: 10 },
      orders: { windowMs: 60 * 60_000, max: 60 },
      contact: { windowMs: 60 * 60_000, max: 5 },
      reviews: { windowMs: 60 * 60_000, max: 10 },
      otp: { windowMs: 15 * 60_000, max: 20 },
      pay: { windowMs: 15 * 60_000, max: 40 },
      proforma: { windowMs: 60 * 60_000, max: 20 },
      fakeGateway: { windowMs: 15 * 60_000, max: 120 },
      suggest: { windowMs: 60_000, max: 120 },
      questions: { windowMs: 60 * 60_000, max: 10 },
      alerts: { windowMs: 60 * 60_000, max: 20 },
      returns: { windowMs: 60 * 60_000, max: 10 },
      cart: { windowMs: 60_000, max: 60 },
      partner: { windowMs: 60 * 60_000, max: 5 },
      materials: { windowMs: 15 * 60_000, max: 30 },
      rfq: { windowMs: 60 * 60_000, max: 10 },
      warranty: { windowMs: 60 * 60_000, max: 15 },
      service: { windowMs: 60 * 60_000, max: 10 },
      ticket: { windowMs: 60 * 60_000, max: 10 },
      ticketMsg: { windowMs: 60 * 60_000, max: 60 },
      shipQuote: { windowMs: 60_000, max: 60 },
      // حدس کد کارت هدیه در مسیر بازکردن (به‌ازای IP، جدا از سقف‌های ورود)
      giftRedeem: { windowMs: 15 * 60_000, max: 10 },
    },
    bodyLimit: 100 * 1024,
    // کش پاسخ‌های عمومی کاتالوگ در حافظه (با هر تغییر/سفارش فوراً باطل می‌شود؛ این مدت فقط برای تغییرهای پس‌زمینه مثل نرخ دلار است)
    cacheTtlMs: Number(env.CACHE_TTL_MS ?? 15_000),
    // ورود با کد پیامکی
    otp: { ttlSec: 300, resendSec: 60, maxPerHour: 5, maxPerDay: 10, globalMaxPerDay: 1000, maxAttempts: 5 },
    // کارت ۷.۳ — صف کارها: JOBS_QUEUE=1 ⇒ پیامک/ایمیل تبلیغاتی از طریق جدول jobs و worker می‌رود (retry دار)
    jobsQueue: env.JOBS_QUEUE === '1',
    jobsPollMs: Number(env.JOBS_POLL_MS) || 5_000,
  }
}
