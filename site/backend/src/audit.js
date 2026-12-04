// کارت ۴.۵ — «ثبت تغییرات»: هر درخواست نوشتنیِ موفقِ زیر /api/admin در audit_log ثبت می‌شود.
// قاعدهٔ حفظ حریم خصوصی: فقط «چه کسی / چه عملی / کِی / کجا (الگوی مسیر) / شرح کوتاه» ذخیره می‌شود؛
// بدنهٔ درخواست و پاسخ هرگز ذخیره نمی‌شوند تا اطلاعات حساس (تلفن/نشانی/مشخصات مالی) بی‌دلیل در
// لاگ تکرار نشود. شرح‌ها از الگوی مسیر و پارامترهای عددی ساخته می‌شوند؛ اگر handler خودش
// ctx.audit بگذارد، شرحِ غنی‌ترِ آن (بدون PII) جایگزین می‌شود.
import { ROLE_NAMES } from './permissions.js'

// نگاشت قطعهٔ دومِ مسیر به نام فارسیِ موجودیت
const SEG = {
  products: 'محصول', categories: 'دسته', brands: 'برند', orders: 'سفارش', coupons: 'کد تخفیف',
  users: 'کاربر', settings: 'تنظیمات', banners: 'بنر', slides: 'اسلاید', messages: 'پیام مشتری',
  reviews: 'نظر', notifications: 'اعلان', partners: 'همکاری', rfqs: 'درخواست قیمت پروژه',
  warranties: 'گارانتی', services: 'خدمات', questions: 'سؤال', files: 'فایل', returns: 'مرجوعی',
  rate: 'نرخ ارز', instagram: 'اینستاگرام', payments: 'پرداخت', reports: 'گزارش',
  contact: 'پیام تماس', bulk: 'ویرایش گروهی', import: 'ورود اکسل', export: 'خروجی اکسل', audit: 'تاریخچه تغییرات',
}
const VERB = { POST: 'ثبت', PUT: 'ویرایش', PATCH: 'ویرایش', DELETE: 'حذف' }

const segOf = (path) => path.replace(/^\/api\/admin\/?/, '').split('/')[0] || 'عمومی'

function defaultSummary(method, path, params) {
  const what = SEG[segOf(path)] || segOf(path)
  const id = params?.id && /^\d+$/.test(String(params.id)) ? ` #${params.id}` : ''
  const parts = path.replace(/^\/api\/admin\/?/, '').split('/').filter(Boolean)
  const sub = parts.length > 1 && !params?.id ? ` (${parts.slice(1).join('/')})` : ''
  return `${VERB[method] || method} «${what}»${id}${sub}`
}

/**
 * یک ردیف لاگ می‌سازد. ورودی از ctx است (بدنهٔ درخواست خوانده نمی‌شود).
 * ctx.audit می‌تواند { entity?, entityId?, summary? } بدهد تا handler شرح دقیق‌تری ثبت کند.
 */
export async function logAudit(db, ctx, { method, path }) {
  const a = ctx.audit || {}
  const entity = a.entity || segOf(path)
  const entityId = a.entityId ?? (ctx.params?.id && /^\d+$/.test(String(ctx.params.id)) ? Number(ctx.params.id) : null)
  const summary = a.summary || defaultSummary(method, path, ctx.params)
  const staff = ctx.user.staff_role ? (ROLE_NAMES[ctx.user.staff_role] || ctx.user.staff_role) : (ctx.user.role === 'admin' ? 'مدیر' : 'مشتری')
  const actor = `${ctx.user.name || ctx.user.phone || 'کاربر'} (${staff})`
  await db.prepare(`INSERT INTO audit_log (user_id, actor, method, path, entity, entity_id, summary, ip)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(ctx.user.id, actor, method, path, entity, entityId, summary, String(ctx.ip || '').slice(0, 60))
}
