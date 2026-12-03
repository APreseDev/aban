# تغییرات v12 — فاز ۱: پرداخت و مالی (فیک ولی قابل تعویض)

## بک‌اند
- لایهٔ ارائه‌دهنده: `src/providers/{payment,installment,sms}` با `index.js` (رابط + مستند) و `fake.js`؛ انتخاب با `PAYMENT_PROVIDER / INSTALLMENT_PROVIDER / SMS_PROVIDER`.
- مهاجرت `004`: ستون‌های پرداخت و خریدار حقوقی روی `orders`، `users.phone_verified_at`، جدول‌های `payments`، `otp_codes`، `proformas`.
- پرداخت: `POST /api/payments/start`، `POST /api/payments/verify` (ایدمپوتنت، بدون دوبار ثبت، بدون اعتماد به مبلغ کلاینت)، `GET /api/installment/plans`؛ مدیر: ثبت دستی وضعیت پرداخت و فهرست تلاش‌ها.
- شبیه‌ساز: `/api/fake/payment/:authority`، `/api/fake/installment/:authority` (+ `decide`).
- OTP: `/api/auth/otp/request|login|verify-phone`، `/api/auth/reset` (هش HMAC، محدودیت ارسال/تلاش، مدیر مستثنا، بدون افشای وجود حساب).
- فاکتور: `POST /api/proformas`، `GET /api/proformas/:code`، `GET /api/invoices/:code`.
- ایمنی: ارائه‌دهندهٔ fake در production رد می‌شود مگر `ALLOW_FAKE_PROVIDERS=true`.
- تست‌ها: ۴۷ تست (۳۹ قبلی + فاز ۱) روی PostgreSQL واقعی.

## فرانت‌اند
- سبد: روش‌های نقدی/آنلاین/اقساطی، جدول اقساط نمونه، اطلاعات شرکت، پیش‌فاکتور، انتقال به درگاه.
- صفحات: `/pay/` `/pay/fake/` `/pay/dana-fake/` `/pay/return/` `/invoice/` `/proforma/` `/login/otp/` `/forgot/`؛ تأیید موبایل در حساب؛ برچسب «حالت آزمایشی».
- مدیر: وضعیت پرداخت سفارش، تنظیمات پرداخت و اطلاعات فروشنده/مالیات.

## محدودیت‌های شناخته‌شده
- فاکتور به «سامانه مؤدیان» وصل نیست و شمارهٔ مالیاتی ندارد؛ مالیات «شامل‌شده در قیمت» فرض شده.
- جدول اقساط نمونه است و ربطی به شرایط واقعی دانا ندارد.
- ارائه‌دهنده‌های واقعی (زرین‌پال، دانا، کاوه‌نگار) نوشته نشده‌اند؛ قالب در `docs/PROVIDERS.md`.
