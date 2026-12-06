import { HttpError } from './http.js'
import { v, normDigits } from './validate.js'
import { tx } from './db.js'

// تنظیمات سایت (نام، لوگو، تماس، متن‌ها) که مدیر از پنل ویرایش می‌کند. مقدارها در جدول settings نگهداری می‌شوند.
export const DEFAULTS = {
  name: 'آبان', tagline: 'فروشگاه اینترنتی تجهیزات ساختمانی و تأسیساتی', logo: '', founded: '', address: '', hours: '',
  phone1: '', phone2: '', email: '', footerText: '', aboutText: '', showMockNotice: false,
  igPhoto: '', trustImage: '', trustUrl: '',
  // ارسال (۰ = هزینه ارسال محاسبه نمی‌شود و متن shippingText نمایش داده می‌شود)
  shippingFee: 0, freeShippingFrom: 0, shippingText: '',
  // متن‌های قابل ویرایش صفحه‌ها (خالی = متن پیش‌فرض سایت)
  faqText: '', rulesText: '', privacyText: '',
  telegram: '', whatsapp: '',
  // لینک فروشگاه در بازارگاه‌های بیرونی (خالی = نمایش داده نمی‌شود؛ فقط پیوند، بدون همگام‌سازی قیمت/موجودی)
  torobUrl: '', digikalaUrl: '',
  // وقتی موجودی عددی کالا به این عدد یا کمتر برسد، «تنها X عدد در انبار باقی مانده» نمایش داده می‌شود (۰ = خاموش)
  lowStockThreshold: 5,
  // پرداخت: روشن/خاموش‌کردن «پرداخت آنلاین» و «اقساط» در سبد (روش «نقدی با هماهنگی تلفنی» همیشه هست)
  onlinePayment: true, installmentPayment: true,
  // مشخصات فروشنده برای فاکتور رسمی و پیش‌فاکتور + درصد مالیات بر ارزش افزوده (۰ = جداگانه نمایش داده نمی‌شود)
  sellerName: '', sellerEconomicCode: '', sellerNationalId: '', sellerRegNo: '', sellerPostal: '', vatPercent: 0,
  // مدت اعتبار پیش‌فاکتور (روز)
  proformaDays: 3,
  // اعلان‌ها: پیامک/ایمیل وضعیت سفارش، موجود شد، کاهش قیمت، سبد رها شده (هرکدام با ارائه‌دهندهٔ فعال)
  notifySms: true, notifyEmail: true,
  // مهلت مرجوعی (روز، از تحویل؛ ۰ = مرجوعی بسته) و فاصلهٔ یادآوری سبد رها شده (ساعت؛ ۰ = خاموش)
  returnDays: 7, cartReminderHours: 2,
  // تخفیف قیمت ویژه (درصد) برای کاربران تأییدشدهٔ همکار / نصاب / پیمانکار (۰ = بدون تخفیف) و مدت گارانتی ثبت‌شده با سریال (ماه)
  discountPartner: 10, discountInstaller: 7, discountContractor: 5, warrantyMonths: 18,
  // کارت ۵.۴ — تحلیل بازدید: خالی = غیرفعال. فقط با مقدارِ معتبرِ واقعی، اسکریپت گوگل در سایت بارگذاری می‌شود.
  gaMeasurementId: '', gscVerification: '',
  // کارت ۶.۱ — امتیاز باشگاه مشتریان: هر «pointsPerToman» تومان سفارشِ تحویل‌شده = ۱ امتیاز؛
  // ارزش مصرف هر امتیاز «pointsValue» تومان؛ سقف تخفیف امتیاز «pointsMaxPercent» درصد مبلغ کالاها؛
  // مهلت استفاده «pointsExpiryDays» روز (۰ = بدون انقضا). صفر بودن نرخ = خاموش.
  pointsPerToman: 0, pointsValue: 1000, pointsMaxPercent: 10, pointsExpiryDays: 365,
  // کارت ۶.۲ — کد معرف و تخفیف پلکانی: پاداش امتیازیِ معرف و معرفیشده با نخستین سفارشِ تحویل‌شدهٔ معرفیشده؛
  // referralMinOrderTotal حداقل مبلغ آن سفارش؛ tierDiscount «حداقل‌تومان:درصد،…» (خالی = خاموش).
  referralRewardReferrer: 0, referralRewardReferee: 0, referralMinOrderTotal: 0, tierDiscount: '',
  // کارت ۶.۴ — پیامک/ایمیل تبلیغاتی: کل سوییچ خاموش = هیچ ارسال تبلیغاتی‌ای ممکن نیست (حتی برای رضایت‌دارها).
  // marketingTemplate قالب پیش‌فرض با متغیرهای {{name}} و {{site}} و {{unsubscribe}}.
  marketingEnabled: false, marketingTemplate: '',
  // کارت ۶.۷ — کیف پول: خاموش = پرداخت با کیف پول و نمایش آن در سبد غیرفعال است (شارژ با کارت هدیه هم فقط از پنل).
  walletEnabled: false,
  // کارت ۷.۱ — ورود دومرحله‌ای: روشن = ورود کارکنانی بدون MFA فعال، اول مجبور به ثبت MFA می‌شود (توکن فقط برای ثبت).
  mfaRequiredForStaff: false,
}
const MAX = { name: 60, tagline: 160, founded: 20, address: 300, hours: 120, phone1: 20, phone2: 20, email: 100, footerText: 600, aboutText: 3000, shippingText: 200, faqText: 6000, rulesText: 6000, privacyText: 6000, sellerName: 120, sellerRegNo: 30, gaMeasurementId: 30, gscVerification: 200, pointsPerToman: 9, pointsValue: 9, pointsMaxPercent: 3, pointsExpiryDays: 5, referralRewardReferrer: 9, referralRewardReferee: 9, referralMinOrderTotal: 12, tierDiscount: 200, marketingTemplate: 2000 }

export async function getSettings(db) {
  const out = { ...DEFAULTS }
  for (const r of await db.prepare('SELECT key, value FROM settings').all()) {
    if (!(r.key in DEFAULTS)) continue
    out[r.key] = typeof DEFAULTS[r.key] === 'boolean' ? r.value === '1' : typeof DEFAULTS[r.key] === 'number' ? Number(r.value) || 0 : r.value
  }
  return out
}

export async function publicSettings(db) {
  const s = await getSettings(db)
  const { phone1, phone2, ...rest } = s
  return { ...rest, phones: [phone1, phone2].filter(Boolean) }
}

export async function saveSettings(db, body) {
  v.obj(body)
  const clean = {}
  for (const k of Object.keys(DEFAULTS)) {
    if (!(k in body)) continue
    if (typeof DEFAULTS[k] === 'boolean') clean[k] = v.bool(body[k]) ? '1' : '0'
    else if (k === 'lowStockThreshold') clean[k] = String(body[k] == null || body[k] === '' ? 0 : v.int(body[k], k, { min: 0, max: 1000, label: 'آستانه کم‌موجودی' }))
    else if (k === 'vatPercent') clean[k] = String(body[k] == null || body[k] === '' ? 0 : v.int(body[k], k, { min: 0, max: 100, label: 'درصد مالیات' }))
    else if (k === 'proformaDays') clean[k] = String(body[k] == null || body[k] === '' ? 3 : v.int(body[k], k, { min: 1, max: 60, label: 'مدت اعتبار پیش‌فاکتور' }))
    else if (k === 'returnDays') clean[k] = String(body[k] == null || body[k] === '' ? 0 : v.int(body[k], k, { min: 0, max: 90, label: 'مهلت مرجوعی' }))
    else if (k === 'discountPartner' || k === 'discountInstaller' || k === 'discountContractor') clean[k] = String(body[k] == null || body[k] === '' ? 0 : v.int(body[k], k, { min: 0, max: 50, label: 'درصد تخفیف' }))
    else if (k === 'warrantyMonths') clean[k] = String(body[k] == null || body[k] === '' ? 18 : v.int(body[k], k, { min: 1, max: 120, label: 'مدت گارانتی' }))
    else if (k === 'cartReminderHours') clean[k] = String(body[k] == null || body[k] === '' ? 0 : v.int(body[k], k, { min: 0, max: 72, label: 'فاصلهٔ یادآوری سبد' }))
    else if (k === 'pointsPerToman' || k === 'pointsValue' || k === 'pointsMaxPercent' || k === 'pointsExpiryDays' || k === 'referralRewardReferrer' || k === 'referralRewardReferee' || k === 'referralMinOrderTotal') clean[k] = String(body[k] == null || body[k] === '' ? 0 : v.int(body[k], k, { min: 0, max: { pointsPerToman: 1_000_000_000, pointsValue: 1_000_000_000, pointsMaxPercent: 50, pointsExpiryDays: 3650, referralRewardReferrer: 1_000_000, referralRewardReferee: 1_000_000, referralMinOrderTotal: 1_000_000_000 }[k], label: { pointsPerToman: 'نرخ کسب امتیاز', pointsValue: 'ارزش امتیاز', pointsMaxPercent: 'سقف درصد امتیاز', pointsExpiryDays: 'مهلت امتیاز', referralRewardReferrer: 'پاداش معرف', referralRewardReferee: 'پاداش معرفیشده', referralMinOrderTotal: 'حداقل مبلغ سفارش معرفی' }[k] }))
    else if (k === 'sellerEconomicCode' || k === 'sellerNationalId' || k === 'sellerPostal') {
      const d = normDigits(String(body[k] ?? '')).replace(/[\s-]/g, '')
      const ok = { sellerEconomicCode: /^(\d{12}|\d{14})$/, sellerNationalId: /^\d{10,11}$/, sellerPostal: /^\d{10}$/ }[k]
      const msg = { sellerEconomicCode: 'کد اقتصادی باید ۱۲ یا ۱۴ رقم باشد.', sellerNationalId: 'کد/شناسه ملی باید ۱۰ یا ۱۱ رقم باشد.', sellerPostal: 'کد پستی باید ۱۰ رقم باشد.' }[k]
      if (d && !ok.test(d)) throw new HttpError(400, msg, { [k]: msg })
      clean[k] = d
    }
    else if (k === 'shippingFee' || k === 'freeShippingFrom') clean[k] = String(body[k] == null || body[k] === '' ? 0 : v.int(body[k], k, { min: 0, max: 1_000_000_000, label: 'مبلغ' }))
    else if (k === 'logo' || k === 'igPhoto' || k === 'trustImage' || k === 'trustUrl' || k === 'telegram' || k === 'whatsapp' || k === 'torobUrl' || k === 'digikalaUrl') clean[k] = v.url(body[k], k, { required: false }) || ''
    else if (k === 'email') {
      const t = String(body[k] ?? '').trim()
      if (t && (t.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t))) throw new HttpError(400, 'ایمیل نامعتبر است.', { email: 'ایمیل نامعتبر است.' })
      clean[k] = t
    }
    else if (k === 'phone1' || k === 'phone2') {
      const raw = String(body[k] ?? '').trim()
      clean[k] = raw ? raw.replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[\s-]/g, '') : ''
      if (clean[k] && !/^[0-9+]{6,15}$/.test(clean[k])) throw new HttpError(400, 'شماره تلفن نامعتبر است.', { [k]: 'شماره تلفن نامعتبر است.' })
    } else {
      const t = String(body[k] ?? '').trim()
      if (t.length > MAX[k]) throw new HttpError(400, 'متن بیش از حد طولانی است.', { [k]: `حداکثر ${MAX[k]} نویسه` })
      if (k === 'name' && !t) throw new HttpError(400, 'نام سایت لازم است.', { name: 'نام سایت لازم است.' })
      clean[k] = t
    }
  }
  const up = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
  await tx(db, async () => { for (const [k, val] of Object.entries(clean)) await up.run(k, val) })
  return getSettings(db)
}
