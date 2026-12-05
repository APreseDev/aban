// کارت ۴.۴ — «نقش‌ها و سطوح دسترسی»: تنها منبع حقیقتِ مجوزهای پنل مدیریت.
//
// مدل دسترسی:
// - ورود به پنل همچنان نیازمند users.role = 'admin' است (ستون نقشِ عمومی و CHECK آن دست نمی‌خورد).
// - نقش کارکنانیِ کاربر در users.staff_role می‌نشیند (ارجاع به جدول roles) و هر کاربر فقط یک نقش دارد.
// - هر مسیرِ /api/admin باید در ROUTE_PERMISSIONS یک مجوزِ صریح داشته باشد؛ مسیرِ بدون مجوز هم رد می‌شود (fail-closed)
//   و تست پوشش (G1) نبودِ هر ورودی را خطا می‌گیرد.
// - super_admin همهٔ مجوزها را دارد؛ پنج نقش دیگر فقط موارد فهرست‌شده در PERMISSIONS را دارند.
// - دادهٔ شخصی (PII) سمت سرور پروژه می‌شود: projectOrder/projectUser + ماسک تلفن در فهرست‌ها.

export const ROLES = ['super_admin', 'sales', 'warehouse', 'support', 'finance', 'content']

export const ROLE_NAMES = {
  super_admin: 'مدیر کل', sales: 'فروش', warehouse: 'انبار', support: 'پشتیبانی', finance: 'مالی', content: 'محتوا',
}

/** پیام یکسانِ ردِّ مجوز (همهٔ پاسخ‌های 403 ناشی از مجوز از همین متن استفاده می‌کنند) */
export const FORBIDDEN = 'شما مجوز این بخش را ندارید.'

/** مجوزها → نقش‌های مجاز (super_admin در همه جا مجاز است و اینجا تکرار نمی‌شود) */
export const PERMISSIONS = {
  // محصولات و کاتالوگ
  'product.read': ['sales', 'warehouse', 'support', 'content'],
  'product.write': ['content'],
  'product.bulk': [],
  'product.import': [],
  'product.stock': ['warehouse'],
  'catalog.read': ['sales', 'content'],
  'catalog.write': ['content'],
  'media.upload': ['content'],
  'file.read': ['content'],
  'file.write': ['content'],
  // سفارش، پرداخت و گزارش‌ها
  'order.read': ['sales', 'warehouse', 'support', 'finance'],
  'order.status': ['sales', 'warehouse', 'support', 'finance'],
  'payment.read': ['sales', 'finance'],
  'payment.record': ['finance'],
  'report.dashboard': ['sales', 'finance'],
  'report.stats': ['sales', 'finance'],
  'report.inventory': ['warehouse'],
  'report.movements': ['warehouse'],
  // انبارها (کارت ۴.۹): دیدن فهرست/موجودی/جابه‌جایی‌ها و مدیریت آن‌ها = فقط نقش انبار (و مدیر کل)
  'warehouse.read': ['warehouse'],
  'warehouse.manage': ['warehouse'],
  'notification.read': ['sales', 'support', 'finance'],
  // پشتیبانی
  'message.read': ['sales', 'support'],
  'message.handle': ['support'],
  'review.read': ['sales', 'support', 'content'],
  'review.moderate': ['support'],
  'question.read': ['sales', 'support', 'content'],
  'question.answer': ['support'],
  'question.remove': ['support'],
  'return.read': ['sales', 'warehouse', 'support'],
  'return.handle': ['warehouse', 'support'],
  // مالی و تخفیف
  'coupon.read': ['sales'],
  'coupon.write': [],
  'settings.read': [],
  'settings.write': [],
  'rate.read': ['sales', 'finance'],
  'rate.write': [],
  'instagram.read': ['content'],
  'instagram.write': ['content'],
  // وبلاگ و مقالات (کارت ۵.۳): نوشتن و دیدنِ پیش‌نویس‌ها = نقش محتوا (و مدیر کل)
  'article.read': ['content'],
  'article.write': ['content'],
  // کمپین و فروش ویژه (کارت ۶.۳): مدیریت با محتوا، مشاهده با فروش
  'campaign.read': ['sales', 'content'],
  'campaign.write': ['content'],
  // پیام تبلیغاتی (کارت ۶.۴): ارسال فقط با فروش (تعامل مستقیم با مشتری)
  'marketing.read': ['sales', 'content'],
  'marketing.send': ['sales'],
  // اعلان وب (کارت ۶.۵): فقط به اشتراک‌های دارای اجازهٔ کاربر
  'push.send': ['sales', 'content'],
  // کیف پول و کارت هدیه (کارت ۶.۷): مشاهده با فروش/مالی، اصلاح مانده فقط مالی، کارت هدیه با فروش
  'wallet.read': ['sales', 'finance'],
  'wallet.adjust': ['finance'],
  'giftcard.read': ['sales'],
  'giftcard.write': ['sales'],
  // کاربران و همکاران
  'user.read': ['sales', 'support'],
  'user.reset': [],
  'user.role': [],
  // تاریخچهٔ تغییرات (کارت ۴.۵): فقط مدیر کل؛ رکوردها خودِ PII ندارند ولی رفتار مدیران را نشان می‌دهد.
  'audit.read': ['super_admin'],
  // پایش خطا (کارت ۷.۴): لاگ‌ها بدون PII هستند؛ مشاهده (error.read) و بستن/رفع (error.resolve) مجوزِ جدا دارند.
  'error.read': ['super_admin', 'support'],
  'error.resolve': ['super_admin', 'support'],
  // صورتحساب الکترونیکی (کارت ۷.۶): فقط مدیر کل و مالی.
  'tax.read': ['super_admin', 'finance'],
  // تیکت و چت پشتیبانی (کارت ۴.۶): خواندن و پاسخ = مدیر کل و پشتیبانی.
  'ticket.read': ['super_admin', 'support'],
  'ticket.write': ['super_admin', 'support'],
  'partner.read': ['sales'],
  'partner.handle': ['sales'],
  'rfq.read': ['sales'],
  'rfq.handle': ['sales'],
  'warranty.read': ['support'],
  'warranty.handle': ['support'],
  'service.read': ['support'],
  'service.handle': ['support'],
  // مجوزِ داده (بدون مسیر): دسترسی کامل به دادهٔ شخصیِ مشتری در پاسخ‌های مدیریتی
  'pii.customer': ['sales', 'warehouse', 'support'],
}

/** مجوزهایی که مسیرِ HTTP ندارند و فقط روی داده اعمال می‌شوند (برای تست پوشش) */
export const DATA_PERMISSIONS = new Set(['pii.customer'])

/** «متد مسیر» → مجوزِ صریح. همهٔ ۱۰۲ مسیرِ /api/admin باید اینجا باشند (تست G1). */
export const ROUTE_PERMISSIONS = {
  // admin.js — محصولات، کاتالوگ، رسانه
  'POST /api/admin/products': 'product.write',
  'POST /api/admin/products/import': 'product.import',
  'POST /api/admin/products/import/parse': 'product.import',
  'GET /api/admin/products/export.xlsx': 'product.read',
  'POST /api/admin/products/bulk-edit': 'product.bulk',
  'PUT /api/admin/products/:id': 'product.write',
  'PATCH /api/admin/products/:id/stock': 'product.stock',
  'DELETE /api/admin/products/:id': 'product.write',
  'POST /api/admin/categories': 'catalog.write',
  'PUT /api/admin/categories/:id': 'catalog.write',
  'DELETE /api/admin/categories/:id': 'catalog.write',
  'POST /api/admin/brands': 'catalog.write',
  'PUT /api/admin/brands/:id': 'catalog.write',
  'DELETE /api/admin/brands/:id': 'catalog.write',
  'GET /api/admin/slides': 'catalog.read',
  'POST /api/admin/slides': 'catalog.write',
  'PUT /api/admin/slides/:id': 'catalog.write',
  'DELETE /api/admin/slides/:id': 'catalog.write',
  'GET /api/admin/banners': 'catalog.read',
  'POST /api/admin/banners': 'catalog.write',
  'PUT /api/admin/banners/:id': 'catalog.write',
  'DELETE /api/admin/banners/:id': 'catalog.write',
  'POST /api/admin/upload': 'media.upload',
  'POST /api/admin/upload-doc': 'media.upload',
  // admin.js — سفارش‌ها، پیام‌ها، نظرها، تخفیف، تنظیمات، نرخ، اینستاگرام، کاربران، گزارش‌ها
  'GET /api/admin/orders': 'order.read',
  'PATCH /api/admin/orders/:id': 'order.status',
  'GET /api/admin/notifications': 'notification.read',
  'GET /api/admin/messages': 'message.read',
  'PATCH /api/admin/messages/:id': 'message.handle',
  'GET /api/admin/reviews': 'review.read',
  'PATCH /api/admin/reviews/:id': 'review.moderate',
  'DELETE /api/admin/reviews/:id': 'review.moderate',
  'GET /api/admin/coupons': 'coupon.read',
  'POST /api/admin/coupons': 'coupon.write',
  'PUT /api/admin/coupons/:id': 'coupon.write',
  'DELETE /api/admin/coupons/:id': 'coupon.write',
  'GET /api/admin/settings': 'settings.read',
  'PUT /api/admin/settings': 'settings.write',
  'GET /api/admin/rate': 'rate.read',
  'PUT /api/admin/rate': 'rate.write',
  'POST /api/admin/rate/refresh': 'rate.write',
  'GET /api/admin/rate/preview': 'rate.read',
  'GET /api/admin/rate/history': 'rate.read',
  'GET /api/admin/rate/history/:id': 'rate.read',
  'POST /api/admin/rate/history/:id/rollback': 'rate.write',
  'GET /api/admin/instagram': 'instagram.read',
  'PUT /api/admin/instagram': 'instagram.write',
  'POST /api/admin/instagram/refresh': 'instagram.write',
  'GET /api/admin/users': 'user.read',
  'POST /api/admin/users/:id/reset-password': 'user.reset',
  'PATCH /api/admin/users/:id/role': 'user.role',
  'GET /api/admin/audit': 'audit.read',
  'GET /api/admin/errors': 'error.read',
  'POST /api/admin/errors/:id/resolve': 'error.resolve',
  'GET /api/admin/tax-invoices': 'tax.read',
  'GET /api/admin/tickets': 'ticket.read',
  'GET /api/admin/tickets/:id': 'ticket.read',
  'PATCH /api/admin/tickets/:id': 'ticket.write',
  'POST /api/admin/tickets/:id/messages': 'ticket.write',
  'GET /api/admin/stats': 'report.stats',
  'GET /api/admin/dashboard': 'report.dashboard',
  'GET /api/admin/inventory': 'report.inventory',
  'GET /api/admin/stock-movements': 'report.movements',
  // کارت ۵.۳ — وبلاگ و مقالات آموزشی
  'GET /api/admin/articles': 'article.read',
  'POST /api/admin/articles': 'article.write',
  'PUT /api/admin/articles/:id': 'article.write',
  'DELETE /api/admin/articles/:id': 'article.write',
  // کارت ۶.۳ — کمپین و فروش ویژه
  'GET /api/admin/campaigns': 'campaign.read',
  'POST /api/admin/campaigns': 'campaign.write',
  'PUT /api/admin/campaigns/:id': 'campaign.write',
  'DELETE /api/admin/campaigns/:id': 'campaign.write',
  // کارت ۶.۴ — پیامک/ایمیل تبلیغاتی
  'GET /api/admin/marketing/sends': 'marketing.read',
  'POST /api/admin/marketing/sends': 'marketing.send',
  'GET /api/admin/marketing/sends/:id': 'marketing.read',
  // کارت ۶.۵ — اعلان وب
  'POST /api/admin/push/send': 'push.send',
  // کارت ۶.۷ — کیف پول و کارت هدیه
  'GET /api/admin/users/:id/wallet': 'wallet.read',
  'POST /api/admin/users/:id/wallet': 'wallet.adjust',
  'GET /api/admin/gift-cards': 'giftcard.read',
  'POST /api/admin/gift-cards': 'giftcard.write',
  'DELETE /api/admin/gift-cards/:id': 'giftcard.write',
  // کارت ۴.۹ — مدیریت چند انبار
  'GET /api/admin/warehouses': 'warehouse.read',
  'GET /api/admin/warehouses/:id/stock': 'warehouse.read',
  'GET /api/admin/warehouses/transfers': 'warehouse.read',
  'POST /api/admin/warehouses': 'warehouse.manage',
  'PATCH /api/admin/warehouses/:id': 'warehouse.manage',
  'POST /api/admin/warehouses/transfers': 'warehouse.manage',
  // payments.js
  'GET /api/admin/orders/:id/payments': 'payment.read',
  'PATCH /api/admin/orders/:id/payment': 'payment.record',
  // qa.js
  'GET /api/admin/questions': 'question.read',
  'PATCH /api/admin/questions/:id': 'question.answer',
  'DELETE /api/admin/questions/:id': 'question.remove',
  'GET /api/admin/files': 'file.read',
  'POST /api/admin/files': 'file.write',
  'DELETE /api/admin/files/:id': 'file.write',
  // returns.js
  'GET /api/admin/returns': 'return.read',
  'PATCH /api/admin/returns/:id': 'return.handle',
  // b2b.js
  'GET /api/admin/partners': 'partner.read',
  'PATCH /api/admin/partners/:id': 'partner.handle',
  'POST /api/admin/partners/user/:userId/revoke': 'partner.handle',
  'GET /api/admin/rfqs': 'rfq.read',
  'PATCH /api/admin/rfqs/:id': 'rfq.handle',
  'GET /api/admin/warranties': 'warranty.read',
  'PATCH /api/admin/warranties/:id': 'warranty.handle',
  'GET /api/admin/services': 'service.read',
  'PATCH /api/admin/services/:id': 'service.handle',
}

/** مجوزِ صریخِ یک مسیر (undefined یعنی مسیرِ مدیریتیِ ثبت‌نشده → باید رد شود). */
export function routePermission(method, path) {
  return ROUTE_PERMISSIONS[`${method} ${path}`]
}

/** آیا این کاربر این مجوز را دارد؟ نقشِ نامعتبر/ناقص هیچ مجوزی ندارد (fail-closed). */
export function can(user, perm) {
  if (!user || user.role !== 'admin') return false
  if (user.staff_role === 'super_admin') return true
  const roles = PERMISSIONS[perm]
  return Array.isArray(roles) && roles.includes(user.staff_role)
}

/** فهرست مجوزهای کاربر — برای نمایش منوی پنل (کنترل UI؛ اعمال واقعی همیشه سمت سرور است). */
export function permsFor(user) {
  if (!user || user.role !== 'admin') return []
  if (user.staff_role === 'super_admin') return Object.keys(PERMISSIONS)
  return Object.keys(PERMISSIONS).filter((p) => PERMISSIONS[p].includes(user.staff_role))
}

/* ---------- دادهٔ شخصی (PII) ---------- */

/** ماسک موبایل در فهرست‌ها: 09123456789 → 0912***789 */
export function maskPhone(p) {
  const s = String(p ?? '')
  if (!s) return s
  if (s.length <= 7) return '***'
  return `${s.slice(0, 4)}***${s.slice(-3)}`
}

/** ماسک گیرندهٔ پیام (موبایل یا ایمیل) */
export function maskContact(v) {
  const s = String(v ?? '')
  if (!s) return s
  return s.includes('@') ? `${s[0]}***@${s.split('@')[1]}` : maskPhone(s)
}

// حذفِ نشانی/کدپستی/یادداشت/مشخصات فاکتور برای نقش‌های بدون «pii.customer» (فروش: فقط شهر + تلفنِ ماسک‌شده)
const ORDER_PII_KEYS = ['address', 'note', 'province', 'postal', 'invoiceCompany', 'invoiceEcoCode', 'invoiceNationalId']

export function projectOrder(o, user) {
  if (can(user, 'pii.customer')) return o
  const out = { ...o, phone: maskPhone(o.phone) }
  for (const k of ORDER_PII_KEYS) delete out[k]
  return out
}

// پروژهٔ ستون‌های فهرست کاربران بر اساس نقش (پشتیبانی فقط نام + تلفن؛ فروش بدون دیدنِ نقش دیگران)
const USER_FIELDS = {
  super_admin: ['id', 'name', 'phone', 'role', 'staffRole', 'createdAt', 'orders'],
  sales: ['id', 'name', 'phone', 'createdAt', 'orders'],
  support: ['id', 'name', 'phone'],
}

export function projectUser(u, user) {
  const keys = USER_FIELDS[user?.role === 'admin' ? user.staff_role : ''] ?? ['id', 'name']
  const out = {}
  for (const k of keys) out[k] = u[k]
  return out
}

/* ---------- ماتریس تغییر وضعیت سفارش ---------- */
// payment_status اینجا هرگز خوانده/نوشته نمی‌شود (فقط درگاه یا payments.record)؛ فقط برای «مجاز بودنِ لغو» استفاده می‌شود.
export function canTransition(staffRole, from, to, paid = false) {
  if (staffRole === 'super_admin') return true // مدیر کل: اصلاح در هر جهت (رفتار قبلی سیستم حفظ می‌شود)
  if (from === to) return true
  if (to === 'cancelled') {
    if (from === 'delivered') return false // سفارش تحویل‌شده دیگر لغو نمی‌شود
    if (paid) return staffRole === 'finance' // لغو سفارش پرداخت‌شده (و بازگردانی مبلغ) فقط مالی
    return staffRole === 'sales' || staffRole === 'support' // لغو سفارش پرداخت‌نشده با فروش/پشتیبانی
  }
  if (from === 'pending' && to === 'confirmed') return staffRole === 'sales'
  if (from === 'confirmed' && to === 'shipped') return staffRole === 'warehouse'
  return false // «ارسال‌شده → تحویل‌شده» فقط با super_admin
}
