# راهنمای ارائه‌دهنده‌ها (درگاه پرداخت، اقساط/دانا، پیامک)

بقیهٔ سایت فقط با یک رابط ثابت کار می‌کند و نمی‌داند پشتش فیک است یا واقعی.

```
backend/src/providers/
  payment/      index.js (رابط)  fake.js   ← zarinpal.js (بعداً)
  installment/  index.js (رابط)  fake.js   ← dana.js (بعداً)
  sms/          index.js (رابط)  fake.js   ← kavenegar.js (بعداً)
```

انتخاب با `.env`: `PAYMENT_PROVIDER`، `INSTALLMENT_PROVIDER`، `SMS_PROVIDER` (پیش‌فرض `fake`).

## تعویض با سرویس واقعی: دو کار
1. فایل `<نام>.js` را کنار `fake.js` بسازید (قالب پایین؛ شرح کامل رابط در `index.js` همان پوشه).
2. در `.env` نام را بگذارید (مثلاً `PAYMENT_PROVIDER=zarinpal`) و کلیدها را هم همان‌جا اضافه کنید (`process.env`).
   همچنین `SITE_URL` (آدرس کامل سایت) باید تنظیم باشد تا درگاه بتواند کاربر را برگرداند.

هیچ کد دیگری عوض نمی‌شود: ثبت سفارش، صفحهٔ بازگشت، وضعیت پرداخت، فاکتور و پنل مدیر همه از همان رابط استفاده می‌کنند.

## قالب درگاه واقعی (مثال زرین‌پال؛ آدرس‌ها و فیلدها را با مستند رسمی خود سرویس تطبیق دهید)
```js
// backend/src/providers/payment/zarinpal.js
const MERCHANT = process.env.ZARINPAL_MERCHANT
export default {
  async createPayment({ amount, callbackUrl, description }) {
    // درخواست به API درگاه؛ مبلغ تومان است (اگر درگاه ریال می‌خواهد اینجا ×۱۰ کنید)
    const r = await fetch('https://…/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ merchant_id: MERCHANT, amount, callback_url: callbackUrl, description }) }).then((x) => x.json())
    return { authority: r.authority, redirectUrl: `https://…/pay/${r.authority}` }
  },
  async verifyPayment({ payment, query }) {
    if (query.Status !== 'OK') return { ok: false, message: 'پرداخت انجام نشد.' }
    const r = await fetch('https://…/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ merchant_id: MERCHANT, amount: payment.amount, authority: payment.authority }) }).then((x) => x.json())
    return r.ok ? { ok: true, refId: String(r.ref_id) } : { ok: false, message: r.message }
  },
}
```
- مبلغ را همیشه از `payment.amount` (دیتابیس) بخوانید، نه از query.
- اگر ارتباط با درگاه قطع بود `throw` کنید؛ پرداخت «در انتظار» می‌ماند و دوباره قابل بررسی است.
- `verifyPayment` را سرور ایدمپوتنت صدا می‌زند (رفرش/دوبار کلیک وضعیت را دوباره عوض نمی‌کند).

## پیامک واقعی
`sms/<نام>.js` با `export default { async sendSms({ to, text }) {…} }`. اگر ارسال خطا بدهد throw کنید (لاگ می‌شود).

## ایمنی
- ارائه‌دهندهٔ آزمایشی روی `NODE_ENV=production` اجرا نمی‌شود مگر `ALLOW_FAKE_PROVIDERS=true`؛ با fake هر کسی می‌تواند «پرداخت موفق» بزند.
- `devCode` (نمایش کد پیامکی در پاسخ API) فقط با پیامک fake و خارج از production برمی‌گردد؛ در لاگ سرور هم چاپ می‌شود.
- مدیرها با کد پیامکی وارد نمی‌شوند و رمزشان با پیامک بازیابی نمی‌شود.

## ایمیل (فاز ۲)
`providers/email/<نام>.js` با `export default { async sendEmail({ to, subject, text }) {…} }`. انتخاب با `EMAIL_PROVIDER` (`fake` = ثبت در جدول `notifications` و لاگ، `none` = ارسال نمی‌شود). پیامک/ایمیل‌های ارسالی در پنل مدیر، بخش «پیامک و ایمیل‌ها» دیده می‌شود. ارسال‌ها بعد از پاسخ به مشتری انجام می‌شود و خطای ارسال هرگز سفارش یا درخواست را خراب نمی‌کند.
