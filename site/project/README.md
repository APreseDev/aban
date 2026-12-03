# آبان — فرانت‌اند (داده نمایشی)

فروشگاه اینترنتی تجهیزات ساختمانی و تأسیساتی. React + Vite + Tailwind CSS v4، فارسی و راست‌چین.
داده‌ها از بک‌اند (پوشه `../backend`) خوانده می‌شود؛ اگر بک‌اند خاموش باشد، فرانت با داده نمایشی کار می‌کند و ثبت سفارش غیرفعال می‌شود.

## اجرا
ابتدا بک‌اند را اجرا کنید (راهنما: `../backend/README.md`)، سپس:
```
npm install
npm run dev      # توسعه  → http://localhost:5173
npm run build    # خروجی در dist/
npm run preview  # پیش‌نمایش خروجی
```
نیازمند Node.js نسخه ۱۸ یا بالاتر.

## کجا چه چیزی را عوض کنم
| کار | فایل |
|---|---|
| محصولات | `src/data/products.js` |
| دسته‌ها | `src/data/categories.js` |
| برندها | `src/data/brands.js` |
| نشانی، تلفن، ساعات کاری، نوار «نمایشی» | `src/data/site.js` |
| رنگ، فونت، شعاع، سایه | `src/styles/index.css` (بخش `@theme`) |
| لوگو | تابع `Logo` در `src/components/layout/Header.jsx` |
| صفحه‌ها و مسیرها | `src/pages/` و `src/App.jsx` |

## صفحه‌ها
`/` `/shop/` `/product-category/:slug/` `/product/:slug/` `/cart/` `/about-us/` `/faq/` `/rules/` `/brand/` `/contact/` و ۴۰۴.

## نکته‌ها
- مسیرهای `/` ، `/about-us/` ، `/faq/` ، `/rules/` ، `/brand/` ، `/product-category/faucets/` ، `/product-category/heating/` از مرجع تأیید شده‌اند؛ بقیه مسیرها پیشنهادی‌اند.
- سبد در localStorage ذخیره می‌شود و با کاتالوگ زنده همگام می‌شود (قیمت/موجودی/حذف). ثبت سفارش با بک‌اند فعال است (بدون پرداخت آنلاین).
- فونت پیش‌فرض Vazirmatn است. برای iranyekan، فایل را اضافه کنید و `--font-sans` را عوض کنید.
- برای اتصال بک‌اند: `products.js` ← درخواست API، `CartContext.jsx` ← سفارش، فرم `Contact.jsx` ← ارسال پیام.
- پیش از انتشار: نشانی، تلفن‌ها و ساعات کاری را تأیید کنید و `showMockNotice` را `false` کنید.

## اسلایدر صفحه اصلی
اسلایدها در `src/data/slides.js` تعریف می‌شوند (توضیح فیلدها بالای همان فایل).
عکس‌ها را در `public/slides/` بگذارید (پیشنهاد ۱۴۴۰×۴۴۰؛ برای موبایل `mobileImage` با ۷۸۰×۵۴۰).
هر آیتم یک اسلاید است؛ جابه‌جایی خودکار هر ۶ ثانیه، با فلش‌ها، نقطه‌ها و کشیدن انگشت.
عکس‌های فعلی فیک‌اند (`mock: true`) و با عکس واقعی عوض می‌شوند.


## نکات نسخه ۸
- متغیرهای محیطی ساخت (`.env.example`): `VITE_API_URL` (آدرس بک‌اند)، `VITE_ALLOW_MOCK` (فقط دمو؛ در سایت واقعی خالی بماند).
- پس از `npm run build`، برای سئو در بک‌اند اجرا کنید: `SITE_URL=https://دامنه npm run sitemap -- ../project/dist` (ساخت `sitemap.xml` و `robots.txt`).
- در `public/robots.txt` خط `Sitemap` به‌صورت توضیح است؛ با دستور بالا یا دستی با دامنهٔ واقعی جایگزین می‌شود.
- جزئیات تغییرات: `docs/CHANGES-v8.md`.
