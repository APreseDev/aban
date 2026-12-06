import { useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { btn, Field, Input, Textarea, Check, ImageField } from './kit.jsx'

export default function Settings({ token, toast, onChanged }) {
  const [f, setF] = useState(null)
  const [prov, setProv] = useState(null) // وضعیت ارائه‌دهندهٔ ارسال (کارت ۴.۷)
  const [errs, setErrs] = useState({})
  const [busy, setBusy] = useState(false)
  useEffect(() => { api('/api/admin/settings', { token }).then(setF).catch((e) => toast(e.message, true)) }, [token, toast])
  useEffect(() => { api('/api/settings').then((s) => setProv(s.providers || {})).catch(() => {}) }, [])
  if (!f) return <p role="status" className="text-muted">در حال بارگذاری…</p>
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setErrs({})
    try { setF(await api('/api/admin/settings', { method: 'PUT', token, body: f })); toast('تنظیمات ذخیره شد.'); onChanged?.() } catch (x) { setErrs(x.details || {}); toast(x.message, true) } finally { setBusy(false) }
  }
  return (
    <section aria-labelledby="st-h">
      <h1 id="st-h" className="mb-4 text-[20px] font-semibold">تنظیمات سایت</h1>
      <form onSubmit={save} noValidate className="grid max-w-3xl gap-3 rounded-xl bg-white p-4 shadow-raised sm:grid-cols-2">
        <Field label="نام فروشگاه" error={errs.name}><Input value={f.name} onChange={set('name')} /></Field>
        <Field label="سال شروع فعالیت" error={errs.founded}><Input value={f.founded} onChange={set('founded')} /></Field>
        <Field label="شعار (زیرعنوان سایت و متای SEO)" error={errs.tagline} className="sm:col-span-2"><Input value={f.tagline} onChange={set('tagline')} /></Field>
        <div className="sm:col-span-2"><ImageField label="لوگوی سایت (جایگزین متن نام در هدر و فوتر)" value={f.logo} onChange={(v) => setF({ ...f, logo: v })} token={token} error={errs.logo} /></div>
        <Field label="تلفن اول" error={errs.phone1}><Input dir="ltr" value={f.phone1} onChange={set('phone1')} /></Field>
        <Field label="تلفن دوم" error={errs.phone2}><Input dir="ltr" value={f.phone2} onChange={set('phone2')} /></Field>
        <Field label="ایمیل (نمایش در فوتر)" error={errs.email} className="sm:col-span-2"><Input dir="ltr" value={f.email} onChange={set('email')} /></Field>
        <Field label="نشانی" error={errs.address} className="sm:col-span-2"><Input value={f.address} onChange={set('address')} /></Field>
        <Field label="ساعات کاری" error={errs.hours} className="sm:col-span-2"><Input value={f.hours} onChange={set('hours')} /></Field>
        <Field label="متن کوتاه فوتر" error={errs.footerText} hint="خالی = متن پیش‌فرض" className="sm:col-span-2"><Textarea value={f.footerText} onChange={set('footerText')} /></Field>
        <Field label="متن صفحه «درباره ما»" error={errs.aboutText} hint="هر پاراگراف را با یک خط خالی/خط جدید جدا کنید. خالی = متن پیش‌فرض" className="sm:col-span-2"><Textarea rows={8} value={f.aboutText} onChange={set('aboutText')} /></Field>
        <div className="sm:col-span-2"><ImageField label="عکس بنر اینستاگرام (پرتره بدون پس‌زمینه، ترجیحاً PNG؛ بین دو بخش بنر نمایش داده می‌شود)" value={f.igPhoto} onChange={(v) => setF({ ...f, igPhoto: v })} token={token} error={errs.igPhoto} /></div>
        <div className="sm:col-span-2"><ImageField label="تصویر نماد اعتماد (اینماد) در فوتر — اختیاری" value={f.trustImage} onChange={(v) => setF({ ...f, trustImage: v })} token={token} error={errs.trustImage} /></div>
        <Field label="لینک نماد اعتماد" error={errs.trustUrl} hint="آدرس صفحه‌ی تأیید در سایت اینماد" className="sm:col-span-2"><Input dir="ltr" value={f.trustUrl} onChange={set('trustUrl')} placeholder="https://trustseal.enamad.ir/…" /></Field>
        <h2 className="border-t border-silver pt-3 text-[14px] font-semibold sm:col-span-2">ارسال</h2>
        <Field label="هزینه ارسال (تومان)" error={errs.shippingFee} hint="۰ = هزینه محاسبه نمی‌شود و متن زیر نمایش داده می‌شود. تحویل حضوری همیشه رایگان است."><Input type="number" min="0" value={f.shippingFee} onChange={set('shippingFee')} /></Field>
        <Field label="ارسال رایگان از مبلغ (تومان)" error={errs.freeShippingFrom} hint="۰ = ارسال رایگان ندارد"><Input type="number" min="0" value={f.freeShippingFrom} onChange={set('freeShippingFrom')} /></Field>
        <Field label="متن توضیح هزینه ارسال" error={errs.shippingText} hint="وقتی هزینه ارسال ۰ است در سبد و پرسش‌های متداول نمایش داده می‌شود" className="sm:col-span-2"><Input value={f.shippingText} onChange={set('shippingText')} placeholder="مثلاً: هزینه ارسال پس از تأیید سفارش اعلام می‌شود" /></Field>
        {prov?.shipping && (
          <div className="sm:col-span-2 rounded-md bg-snow p-2.5 text-[12px] leading-6">
            <b>ارائه‌دهندهٔ محاسبهٔ ارسال:</b> {prov.shipping.label || prov.shipping.name}{' '}
            {prov.shipping.test
              ? <strong className="text-primary">— نسخه آزمایشی (شبیه‌ساز)؛ هیچ تماسی با پست/تیپاکس/باربری نمی‌گیرد.</strong>
              : <strong className="text-green-700">— سرویس واقعی فعال است.</strong>}
            <div className="text-muted">روش‌های پست/تیپاکس/باربری نرخ را از همین سرویس می‌گیرند؛ اگر در دسترس نباشد، «هزینه ارسال» بالا به‌عنوان نرخ پایه اعمال و در سبد به مشتری اعلام می‌شود. اتصال واقعی با متغیر <code dir="ltr">SHIPPING_PROVIDER</code> در <code dir="ltr">.env</code> انتخاب می‌شود.</div>
          </div>
        )}
        <h2 className="border-t border-silver pt-3 text-[14px] font-semibold sm:col-span-2">تحلیل بازدید و سئو (کارت ۵.۴)</h2>
        <Field label="شناسه گوگل آنالیتیکس" error={errs.gaMeasurementId} hint="مثل G-XXXXXXX. خالی = تحلیل بازدید غیرفعال و هیچ اسکریپتی بارگذاری نمی‌شود."><Input dir="ltr" value={f.gaMeasurementId ?? ''} onChange={set('gaMeasurementId')} placeholder="G-XXXXXXXXXX" /></Field>
        <Field label="کد تأیید Search Console" error={errs.gscVerification} hint="محتوای متا google-site-verification. خالی = تزریق نمی‌شود."><Input dir="ltr" value={f.gscVerification ?? ''} onChange={set('gscVerification')} /></Field>
        <h2 className="border-t border-silver pt-3 text-[14px] font-semibold sm:col-span-2">امتیاز باشگاه مشتریان (کارت ۶.۱)</h2>
        <Field label="نرخ کسب امتیاز (هر چند تومان = ۱ امتیاز)" error={errs.pointsPerToman} hint="۰ = کسب امتیاز خاموش. فقط سفارش‌های تحویل‌شده امتیاز می‌دهند."><Input type="number" min="0" value={f.pointsPerToman ?? 0} onChange={set('pointsPerToman')} /></Field>
        <Field label="ارزش هر امتیاز هنگام مصرف (تومان)" error={errs.pointsValue} hint="۰ = مصرف امتیاز خاموش."><Input type="number" min="0" value={f.pointsValue ?? 0} onChange={set('pointsValue')} /></Field>
        <Field label="سقف تخفیف امتیاز (٪ مبلغ کالاها)" error={errs.pointsMaxPercent} hint="حداکثر ۵۰. درصدی از مبلغ کالاها پس از کد تخفیف."><Input type="number" min="0" max="50" value={f.pointsMaxPercent ?? 10} onChange={set('pointsMaxPercent')} /></Field>
        <Field label="مهلت استفاده از امتیاز (روز)" error={errs.pointsExpiryDays} hint="۰ = بدون انقضا. پس از انقضا، امتیاز از مانده حذف می‌شود."><Input type="number" min="0" max="3650" value={f.pointsExpiryDays ?? 365} onChange={set('pointsExpiryDays')} /></Field>
        <h2 className="border-t border-silver pt-3 text-[14px] font-semibold sm:col-span-2">کد معرف و تخفیف پلکانی (کارت ۶.۲)</h2>
        <Field label="پاداش معرف (امتیاز)" error={errs.referralRewardReferrer} hint="با نخستین خریدِ تحویل‌شدهٔ مشتریِ معرفیشده پرداخت می‌شود. ۰ = خاموش."><Input type="number" min="0" value={f.referralRewardReferrer ?? 0} onChange={set('referralRewardReferrer')} /></Field>
        <Field label="پاداش مشتری معرفیشده (امتیاز)" error={errs.referralRewardReferee} hint="همزمان با پاداش معرف پرداخت می‌شود."><Input type="number" min="0" value={f.referralRewardReferee ?? 0} onChange={set('referralRewardReferee')} /></Field>
        <Field label="حداقل مبلغ سفارش معرفی (تومان)" error={errs.referralMinOrderTotal} hint="۰ = بدون حداقل. سفارشِ کمتر از این مبلغ پاداش نمی‌دهد."><Input type="number" min="0" value={f.referralMinOrderTotal ?? 0} onChange={set('referralMinOrderTotal')} /></Field>
        <Field label="پله‌های تخفیف پلکانی" error={errs.tierDiscount} hint="قیمت‌ها به تومان؛ از «حداقل:درصد» با کاما، مثلاً 2000000:3,5000000:5 — خالی = خاموش. بالاترین پلهٔ برقرار اعمال می‌شود."><Input dir="ltr" value={f.tierDiscount ?? ''} onChange={set('tierDiscount')} placeholder="2000000:3,5000000:5" /></Field>
        <h2 className="border-t border-silver pt-3 text-[14px] font-semibold sm:col-span-2">پیام تبلیغاتی (کارت ۶.۴)</h2>
        <div className="sm:col-span-2"><Check label="ارسال پیام تبلیغاتی فعال باشد (فقط برای مشتریانی که رضایت داده‌اند)" checked={!!f.marketingEnabled} onChange={(e) => setF({ ...f, marketingEnabled: e.target.checked })} /></div>
        <div className="sm:col-span-2"><Check label="پرداخت با کیف پول فعال باشد (شارژ فقط با کارت هدیه از پنل)" checked={!!f.walletEnabled} onChange={(e) => setF({ ...f, walletEnabled: e.target.checked })} /></div>
        <div className="sm:col-span-2"><Field label="قالب پیش‌فرض پیام" error={errs.marketingTemplate} hint="متغیرها: {{name}} نام مشتری، {{site}} نام فروشگاه، {{unsubscribe}} پیوند لغو عضویت. خالی = بدون قالب پیش‌فرض."><Textarea rows={3} value={f.marketingTemplate ?? ''} onChange={set('marketingTemplate')} /></Field></div>
        <h2 className="border-t border-silver pt-3 text-[14px] font-semibold sm:col-span-2">پرداخت</h2>
        <div><Check label="پرداخت آنلاین فعال باشد" checked={!!f.onlinePayment} onChange={(e) => setF({ ...f, onlinePayment: e.target.checked })} /></div>
        <div><Check label="پرداخت اقساطی (دانا) فعال باشد" checked={!!f.installmentPayment} onChange={(e) => setF({ ...f, installmentPayment: e.target.checked })} /></div>
        <h2 className="border-t border-silver pt-3 text-[14px] font-semibold sm:col-span-2">امنیت (کارت ۷.۱)</h2>
        <div className="sm:col-span-2"><Check label="ورود دومرحله‌ای برای همهٔ حساب‌های کارکنانی اجباری باشد (کارمند بدون ثبت MFA نمی‌تواند وارد شود)" checked={!!f.mfaRequiredForStaff} onChange={(e) => setF({ ...f, mfaRequiredForStaff: e.target.checked })} /></div>
        <h2 className="border-t border-silver pt-3 text-[14px] font-semibold sm:col-span-2">اطلاعات فروشنده در فاکتور</h2>
        <Field label="نام فروشنده/شرکت" error={errs.sellerName}><Input value={f.sellerName ?? ''} onChange={set('sellerName')} /></Field>
        <Field label="کد اقتصادی" error={errs.sellerEconomicCode}><Input dir="ltr" value={f.sellerEconomicCode ?? ''} onChange={set('sellerEconomicCode')} /></Field>
        <Field label="شناسه/کد ملی" error={errs.sellerNationalId}><Input dir="ltr" value={f.sellerNationalId ?? ''} onChange={set('sellerNationalId')} /></Field>
        <Field label="شماره ثبت" error={errs.sellerRegNo}><Input value={f.sellerRegNo ?? ''} onChange={set('sellerRegNo')} /></Field>
        <Field label="کد پستی فروشنده" error={errs.sellerPostal}><Input dir="ltr" value={f.sellerPostal ?? ''} onChange={set('sellerPostal')} /></Field>
        <Field label="درصد مالیات بر ارزش افزوده" error={errs.vatPercent} hint="۰ = نمایش داده نشود. قیمت‌ها با احتساب مالیات فرض می‌شوند."><Input type="number" min="0" max="100" value={f.vatPercent ?? 0} onChange={set('vatPercent')} /></Field>
        <Field label="اعتبار پیش‌فاکتور (روز)" error={errs.proformaDays}><Input type="number" min="1" max="60" value={f.proformaDays ?? 3} onChange={set('proformaDays')} /></Field>
        <h2 className="border-t border-silver pt-3 text-[14px] font-semibold sm:col-span-2">همکاران (B2B) و گارانتی</h2>
        <Field label="تخفیف همکار (٪)" error={errs.discountPartner}><Input type="number" min="0" max="50" value={f.discountPartner ?? 10} onChange={set('discountPartner')} /></Field>
        <Field label="تخفیف نصاب (٪)" error={errs.discountInstaller}><Input type="number" min="0" max="50" value={f.discountInstaller ?? 7} onChange={set('discountInstaller')} /></Field>
        <Field label="تخفیف پیمانکار (٪)" error={errs.discountContractor}><Input type="number" min="0" max="50" value={f.discountContractor ?? 5} onChange={set('discountContractor')} /></Field>
        <Field label="مدت گارانتی پیش‌فرض (ماه)" error={errs.warrantyMonths}><Input type="number" min="1" max="120" value={f.warrantyMonths ?? 18} onChange={set('warrantyMonths')} /></Field>
        <h2 className="border-t border-silver pt-3 text-[14px] font-semibold sm:col-span-2">مرجوعی و اعلان‌ها</h2>
        <Field label="مهلت مرجوعی (روز از تحویل)" error={errs.returnDays} hint="۰ = مرجوعی غیرفعال"><Input type="number" min="0" max="90" value={f.returnDays ?? 7} onChange={set('returnDays')} /></Field>
        <Field label="یادآوری سبد رها شده (ساعت پس از آخرین فعالیت)" error={errs.cartReminderHours} hint="۰ = غیرفعال"><Input type="number" min="0" max="72" value={f.cartReminderHours ?? 2} onChange={set('cartReminderHours')} /></Field>
        <div><Check label="ارسال پیامک وضعیت سفارش و اعلان‌ها" checked={f.notifySms !== false} onChange={(e) => setF({ ...f, notifySms: e.target.checked })} /></div>
        <div><Check label="ارسال ایمیل وضعیت سفارش و اعلان‌ها" checked={f.notifyEmail !== false} onChange={(e) => setF({ ...f, notifyEmail: e.target.checked })} /></div>
        <h2 className="border-t border-silver pt-3 text-[14px] font-semibold sm:col-span-2">موجودی</h2>
        <Field label="آستانهٔ کم‌موجودی (تعداد)" error={errs.lowStockThreshold} hint="وقتی موجودی عددیِ یک کالا یا مدل به این عدد یا کمتر برسد، در سایت «تنها X عدد در انبار باقی مانده» نمایش داده می‌شود. ۰ = نمایش داده نشود." className="sm:col-span-2"><Input type="number" min="0" max="1000" value={f.lowStockThreshold ?? 5} onChange={set('lowStockThreshold')} /></Field>
        <h2 className="border-t border-silver pt-3 text-[14px] font-semibold sm:col-span-2">شبکه‌های اجتماعی (اختیاری)</h2>
        <Field label="لینک تلگرام" error={errs.telegram}><Input dir="ltr" value={f.telegram} onChange={set('telegram')} placeholder="https://t.me/…" /></Field>
        <Field label="لینک واتس‌اپ" error={errs.whatsapp}><Input dir="ltr" value={f.whatsapp} onChange={set('whatsapp')} placeholder="https://wa.me/98913…" /></Field>
        <Field label="لینک فروشگاه در ترب" error={errs.torobUrl} hint="اختیاری؛ خالی = در فوتر نمایش داده نمی‌شود"><Input dir="ltr" value={f.torobUrl ?? ''} onChange={set('torobUrl')} placeholder="https://torob.com/shop/…" /></Field>
        <Field label="لینک فروشگاه در دیجی‌کالا" error={errs.digikalaUrl} hint="اختیاری؛ خالی = در فوتر نمایش داده نمی‌شود"><Input dir="ltr" value={f.digikalaUrl ?? ''} onChange={set('digikalaUrl')} placeholder="https://www.digikala.com/…" /></Field>
        <h2 className="border-t border-silver pt-3 text-[14px] font-semibold sm:col-span-2">متن صفحه‌ها (خالی = متن پیش‌فرض سایت)</h2>
        <Field label="پرسش‌های متداول" error={errs.faqText} hint="هر پرسش و پاسخ یک بلوک است؛ خط اول = پرسش، خط‌های بعد = پاسخ؛ بین بلوک‌ها یک خط خالی بگذارید." className="sm:col-span-2"><Textarea rows={8} value={f.faqText} onChange={set('faqText')} /></Field>
        <Field label="قوانین و مقررات" error={errs.rulesText} hint="هر قانون در یک خط" className="sm:col-span-2"><Textarea rows={6} value={f.rulesText} onChange={set('rulesText')} /></Field>
        <Field label="حریم خصوصی" error={errs.privacyText} hint="هر بند در یک خط. متن پیش‌فرض را پیش از انتشار بازبینی کنید." className="sm:col-span-2"><Textarea rows={6} value={f.privacyText} onChange={set('privacyText')} /></Field>
        <div className="sm:col-span-2"><Check label="نمایش نوار «نسخه آزمایشی / داده نمایشی» بالای سایت" checked={!!f.showMockNotice} onChange={(e) => setF({ ...f, showMockNotice: e.target.checked })} /></div>
        <div className="flex justify-end sm:col-span-2"><button type="submit" className={btn.primary} disabled={busy}>{busy ? 'در حال ذخیره…' : 'ذخیره تنظیمات'}</button></div>
      </form>
    </section>
  )
}
