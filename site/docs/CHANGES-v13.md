# تغییرات v13 — فاز ۲: تجربه خرید
- مهاجرت `005`: ستون جست‌وجوی نرمال‌شدهٔ فارسی و ایندکس pg_trgm، جدول مشخصات، پرسش‌ها، فایل‌ها، مرجوعی، هشدارها، سبد کاربر، اعلان‌ها.
- API: `/api/products` (q، specs، brand، min/max، stock، sort، page، facets، ids)، `/api/search/suggest`، `/api/products/:slug/{related,questions,alerts}`، `/api/downloads`، `/api/returns*`، `PUT /api/cart`؛ مدیر: `/api/admin/{questions,returns,files,notifications,upload-doc}`.
- ایمیل به‌عنوان ارائه‌دهندهٔ قابل تعویض (`EMAIL_PROVIDER`).
- زمان‌بند هشدارها در `server.js` (موجود شد، کاهش قیمت، سبد رها شده).
- فرانت: فروشگاه سروری، مقایسه، مرجوعی، بخش‌های صفحهٔ محصول، فیلد ایمیل در سبد، پنل مدیر (مرجوعی، پرسش‌ها، فایل‌ها، اعلان‌ها، تنظیمات).
- اصلاح: بررسی ایدمپوتنت پرداخت حالا هم‌زمانی را صبورانه منتظر می‌ماند؛ ادعای یادآوری سبد دیگر به مقایسهٔ دقیق timestamp وابسته نیست.
