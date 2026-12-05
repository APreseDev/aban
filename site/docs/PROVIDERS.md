# راهنمای ارائه‌دهنده‌ها (درگاه پرداخت، اقساط/دانا، پیامک، ارسال)

بقیهٔ سایت فقط با یک رابط ثابت کار می‌کند و نمی‌داند پشتش فیک است یا واقعی.

```
backend/src/providers/
  payment/      index.js (رابط)  fake.js   ← zarinpal.js (بعداً)
  installment/  index.js (رابط)  fake.js   ← dana.js (بعداً)
  sms/          index.js (رابط)  fake.js   ← kavenegar.js (بعداً)
  shipping/     index.js (رابط)  fake.js   ← tipax.js / post.js / barbari.js (بعداً)
```

انتخاب با `.env`: `PAYMENT_PROVIDER`، `INSTALLMENT_PROVIDER`، `SMS_PROVIDER`، `SHIPPING_PROVIDER` (پیش‌فرض `fake`).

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

## ارسال (کارت ۴.۷ — پست/تیپاکس/باربری)
`providers/shipping/<نام>.js` با `export default { test?, label?, async quote({ subtotal, province, city, baseFee }) {…} }` که برای هر روش `{ method: 'post'|'tipax'|'barbari', label, cost, eta, available }` برمی‌گرداند (`cost` عدد صحیح تومان؛ `pickup` را برنگردانید چون سطح فروشگاه است).

- **وضعیت فعلی: فقط `fake` (شبیه‌ساز آزمایشی) موجود است.** نرخ‌ها از «هزینه ارسال» تنظیمات ساخته می‌شوند (پست = همان هزینه، تیپاکس ×۱٫۷، باربری ×۲٫۴؛ خارج از تهران ×۱٫۱۵ برای دو روش آخر) و **هیچ تماسی با سرویس بیرونی نمی‌گیرد**؛ بنابراین «اتصال واقعی ارسال» انجام‌نشده و به حساب/قرارداد رسمی با هر یک از این شرکت‌ها نیاز دارد.
- پیش‌نیاز اتصال واقعی: قرارداد و حساب پذیرندگیِ پست / تیپاکس / باربری، کلید یا نشانی API رسمی همان سرویس، و پشتیبانی سرویس برای محاسبهٔ نرخ از روی وزن/ابعاد/مبدأ/مقصد. کلیدها فقط در `.env`، نه در مخزن کد.
- اگر سرویس خطا بدهد یا خروجی نامعتبر بدهد، سرور **بی‌صدا به هزینهٔ پایهٔ تنظیمات برمی‌گردد** و `fallback: true` در پاسخ `POST /api/shipping/quote` می‌آید تا ثبت سفارش هرگز از کار نیفتد؛ آستانهٔ «ارسال رایگان» و «تحویل حضوری» همیشه بر نرخ ارائه‌دهنده مقدم است.
- برچسب «نسخه آزمایشی» هم در سبد خرید و هم در «تنظیمات سایت» پنل مدیر نمایش داده می‌شود؛ در `production` هم مثل بقیه، فعال‌شدن `fake` بدون `ALLOW_FAKE_PROVIDERS=true` ممکن نیست.

### رهگیری مرسوله (کارت ۴.۸)
در کنار `quote` می‌توانید متد اختیاری `track({ code, method, status, shippedAt })` هم پیاده کنید که `[{ title, at, note? }]` (`at` = تاریخ ISO معتبر) برمی‌گرداند. بدون آن، بخش رهگیری در پاسخ پیگیری سفارش اصلاً برنمی‌گردد؛ با خطای سرویس، فقط `unavailable: true` و آرایهٔ خالی می‌آید و پاسخ پیگیری سفارش همچنان سالم است. وضعیت کد رهگیری سفارش را مدیر در پنل «سفارش‌ها» ثبت می‌کند (فقط برای سفارشِ ارسال‌شده). **نکتهٔ صادقانه:** پیاده‌سازِ موجود فقط `fake` (نمایشی، `test: true`) است؛ رهگیری واقعی به سامانهٔ رسمی پست/تیپاکس/باربری و قرارداد/کلید همان‌ها نیاز دارد.
