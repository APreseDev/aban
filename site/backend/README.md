# بک‌اند آبان

API با **Node.js ≥ 22.13** و **PostgreSQL ≥ 14** (درایور `pg`). اتصال‌ها در یک pool مدیریت می‌شوند و ساختار جدول‌ها با سیستم مهاجرت نسخه‌دار ساخته می‌شود.

## اجرا
```bash
cd backend
npm install                 # نصب درایور pg
npm run db:up               # PostgreSQL با Docker (یا DATABASE_URL را به دیتابیس خودتان بدهید)
cp .env.example .env        # سپس AUTH_SECRET و ADMIN_PASSWORD را پر کنید
npm run seed                # ساخت جدول‌ها + داده نمایشی + حساب مدیر
npm start                   # http://localhost:3000/api/health
npm test                    # ۳۹ تست خودکار (نیاز به TEST_DATABASE_URL)
```
- کلید `AUTH_SECRET`: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
- `npm run seed:reset` جدول‌ها را پاک و از نو می‌سازد (در production مجاز نیست).
- رمز مدیر اگر `ADMIN_PASSWORD` خالی باشد (فقط توسعه) تصادفی ساخته و یک‌بار چاپ می‌شود.
- فرانت: در پوشه `project` فایل `npm run dev` را بزنید؛ درخواست‌های `/api` خودکار به پورت ۳۰۰۰ می‌روند.
  اگر بک‌اند خاموش باشد، فرانت با داده نمایشی کار می‌کند و ثبت سفارش غیرفعال می‌ماند.

## دیتابیس (PostgreSQL)
- `DATABASE_URL=postgres://کاربر:رمز@میزبان:5432/نام` (در production اجباری است). `DB_POOL_MAX` اندازهٔ pool هر نمونه سرور، `DB_SSL=true` برای دیتابیس‌های ابری.
- جدول‌ها: `categories` · `brands` · `products` · `product_variants` · `users` · `orders` · `order_items` · `contact_messages` · `reviews` · `coupons` · `banners` · `slides` · `settings` · `idempotency_keys` · `schema_migrations`.
- ساختار در `src/schema.js` به‌صورت مهاجرت‌های شماره‌دار است و هنگام بالا آمدن سرور خودکار اجرا می‌شود (با قفل مشورتی؛ چند نمونه سرور هم‌زمان مشکل ایجاد نمی‌کنند). برای تغییر ساختار، مهاجرت قدیمی را ویرایش نکنید؛ یک مورد جدید به انتهای آرایه اضافه کنید.
- مبالغ `BIGINT` (تومان)، زمان‌ها `TIMESTAMPTZ` (در API به‌صورت ISO-8601 با UTC). آیتم‌های سفارش نام و قیمت لحظه خرید را نگه می‌دارند.
- جست‌وجوی نام محصول/برند با `ILIKE` و ایندکس trigram (`pg_trgm`) سریع است.
- **هم‌زمانی:** کسر موجودی، مصرف کد تخفیف و لغو سفارش با قفل ردیف (`SELECT … FOR UPDATE`) و تراکنش انجام می‌شود؛ ۱۵۰ سفارش هم‌زمان روی موجودی ۱۰۰ دقیقاً ۱۰۰ مورد موفق است. کلید ایدمپوتنت سفارش در جدول `idempotency_keys` ذخیره می‌شود.
- محصولات نمایشی با `is_mock = 1` علامت دارند (`UPDATE products SET is_mock = 0 …` یا حذفشان با API مدیر).
- **پشتیبان‌گیری:** `pg_dump -Fc "$DATABASE_URL" > backup.dump` (روزانه با cron) به‌علاوهٔ کپی پوشهٔ `uploads/`. بازیابی: `pg_restore -d "$DATABASE_URL" backup.dump`.

### انتقال از نسخهٔ قدیمی (SQLite)
```bash
# دیتابیس PostgreSQL خالی بسازید، DATABASE_URL را تنظیم کنید و:
npm run migrate:sqlite -- ./data/aban.db
```
همه‌چیز در یک تراکنش منتقل می‌شود (شناسه‌ها حفظ می‌شوند)؛ اگر مقصد خالی نباشد یا خطایی رخ دهد، چیزی نوشته نمی‌شود. فایل SQLite فقط خوانده می‌شود.

## API عمومی
| روش | مسیر | توضیح |
|---|---|---|
| GET | `/api/health` | سلامت |
| GET | `/api/categories` · `/api/brands` · `/api/slides` | دسته‌ها (درختی)، برندها، اسلایدها |
| GET | `/api/products` | `category, brand, q, sale=1, stock=1, min, max, sort=new\|cheap\|exp, page, limit(≤500)` |
| GET | `/api/products/:slug` | جزئیات + مدل‌ها + نظرهای تأییدشده |
| POST | `/api/auth/register` · `/api/auth/login` | `{name?, phone, password}` ← `{token, user}` |
| GET | `/api/auth/me` | نیاز به `Authorization: Bearer <token>` |
| POST | `/api/orders` | `{customer:{name,phone,city,address,note?}, items:[{productId, variantId?, qty}]}` ← `{id, code, total}`؛ مهمان یا کاربر واردشده |
| GET | `/api/orders/mine` | سفارش‌های کاربر |
| GET | `/api/orders/track?code=&phone=` | پیگیری مهمان |
| POST | `/api/contact` | `{name, phone, message}` |
| POST | `/api/products/:slug/reviews` | کاربر واردشده؛ `{rating 1-5, body?}`؛ پس از تأیید مدیر نمایش داده می‌شود |

خطاها: `{ "error": "پیام فارسی", "details": { "فیلد": "پیام" } }` با کد 400/401/403/404/409/413/429/500.

## API مدیر (نقش `admin`)
```
POST/PUT/DELETE /api/admin/products[/:id]    (بدنه: name, slug, category, brand, price, oldPrice, inStock, short, specs, variants, image)
POST/PUT/DELETE /api/admin/categories[/:id]  · POST/DELETE /api/admin/brands[/:id]
GET/POST/PUT/DELETE /api/admin/slides[/:id]  (آنونس‌های اسلایدر: image, alt, title, text, cta, to, countdownEnd, active, sort)
GET /api/admin/orders?status=   · PATCH /api/admin/orders/:id {status: pending|confirmed|shipped|delivered|cancelled}
GET /api/admin/messages         · PATCH /api/admin/messages/:id {handled}
GET /api/admin/reviews?pending=1 · PATCH /api/admin/reviews/:id {approved} · DELETE …
GET /api/admin/stats
```
نمونه:
```bash
TOKEN=$(curl -s localhost:3000/api/auth/login -H 'Content-Type: application/json' \
  -d '{"phone":"09120000000","password":"رمز-شما"}' | node -pe "JSON.parse(require('fs').readFileSync(0)).token")
curl -s localhost:3000/api/admin/orders -H "Authorization: Bearer $TOKEN"
```
پنل گرافیکی مدیریت در `/admin/` فرانت موجود است (بخش «پنل مدیریت گرافیکی» پایین).

## امنیت (آنچه پیاده شده)
- قیمت و موجودی سفارش همیشه از دیتابیس خوانده می‌شود، نه از کلاینت؛ ثبت سفارش در یک تراکنش.
- همه کوئری‌ها پارامتری‌اند (SQL injection)؛ جست‌وجو نویسه‌های `% _` را escape می‌کند.
- رمز عبور با `scrypt` و salt؛ توکن امضاشده HMAC-SHA256 با انقضای ۷ روز؛ پیام یکسان برای «شماره/رمز اشتباه».
- محدودیت نرخ (در حافظه) برای ورود، ثبت‌نام، سفارش، تماس، نظر و پیگیری؛ سقف بدنه درخواست ۱۰۰ کیلوبایت؛ CORS فقط برای مبدأهای `CORS_ORIGIN`.
- مدیر فقط از طریق seed ساخته می‌شود؛ ثبت‌نام عمومی همیشه نقش `customer` می‌دهد.
- در production بدون `AUTH_SECRET` قوی (≥۳۲ نویسه) سرور بالا نمی‌آید.

## محدودیت‌ها / کارهای باقی‌مانده
- **پرداخت آنلاین ندارد.** سفارش با وضعیت «در انتظار تأیید» ثبت می‌شود و همکاران تماس می‌گیرند. اتصال به درگاه نیازمند مرچنت و قرارداد است.
- **آپلود تصویر ندارد.** تصویر محصول/اسلاید فقط آدرس (مثل `/slides/a.jpg`) است.
- محدودیت نرخ در حافظه است؛ با چند نمونه سرور یا ری‌استارت ریست می‌شود (برای مقیاس بالا Redis/پروکسی لازم است).
- کش پاسخ‌های عمومی و محدودیت نرخ در حافظهٔ هر نمونه سرور است. با چند نمونه سرور، کش حداکثر تا `CACHE_TTL_MS` قدیمی می‌ماند و محدودیت نرخ برای هر نمونه جدا شمرده می‌شود (برای مقیاس بالا Redis/پروکسی لازم است).
- پیامک/ایمیل تأیید سفارش و بازیابی رمز عبور ندارد.
- HTTPS و ری‌استارت خودکار (systemd/pm2) را باید روی سرور تنظیم کنید؛ پشت Nginx حتماً `TRUST_PROXY=true`.

## پنل مدیریت گرافیکی
بک‌اند و فرانت را اجرا کنید و `http://localhost:5173/admin/` را باز کنید. در حالت توسعه، `npm run seed` شماره و رمز مدیر را چاپ می‌کند (شماره پیش‌فرض ۰۹۱۲۰۰۰۰۰۰۰). داده فیک (مشتری، سفارش، نظر، پیام) در حالت غیر production ساخته می‌شود؛ رمز مشتریان نمونه `Demo12345`.

### نقاط پایانی اضافه (فقط مدیر)
- `GET/POST /api/admin/slides`, `PUT/DELETE /api/admin/slides/:id` — فیلدها: image, mobileImage, alt, title, text, cta, to, countdownEnd, mock, active, sort
- `GET/POST /api/admin/banners`, `PUT/DELETE /api/admin/banners/:id` — title, text, cta, to, image, tone (light|dark|brand), active, sort
- `PUT /api/admin/brands/:id`
- `POST /api/admin/upload` — بدنه خام تصویر؛ پاسخ `{url:'/uploads/….png'}`؛ فقط PNG/JPG/WebP/GIF تا ۳MB (SVG ممنوع)
- عمومی: `GET /api/banners`، `GET /uploads/<name>`
در production پوشه `uploads/` را پشتیبان‌گیری کنید و `UPLOAD_DIR` را روی دیسک پایدار بگذارید.

## احراز هویت (تکمیل‌شده)
- ثبت‌نام/ورود با موبایل + رمز (scrypt با salt)، توکن HMAC هفت‌روزه، محدودیت نرخ ورود.
- `PATCH /api/auth/me` (ویرایش نام)، `POST /api/auth/password` (رمز فعلی لازم؛ توکن جدید می‌دهد و **همه توکن‌های قبلی باطل می‌شوند**).
- مدیر: `GET /api/admin/users`، `POST /api/admin/users/:id/reset-password` (رمز موقت یک‌بار نمایش) — جایگزین «فراموشی رمز» تا زمانی که پیامک وصل شود.
- سفارش با توکن به حساب کاربر وصل می‌شود (`/api/orders/mine`)؛ ثبت نظر فقط برای کاربر واردشده و پس از تأیید مدیر نمایش داده می‌شود.
- صفحات فرانت: `/login/`، `/register/`، `/account/` (مشخصات، تغییر رمز، سفارش‌های من). ورود مدیر هم از همین صفحه است و به `/admin/` می‌رود.

## استقرار (خلاصه)
1. بک‌اند: `NODE_ENV=production AUTH_SECRET=<۳۲+ نویسه تصادفی> ADMIN_PHONE=... ADMIN_PASSWORD=... CORS_ORIGIN=https://دامنه TRUST_PROXY=true` و `npm run seed -- --no-demo` سپس `npm start` پشت HTTPS (nginx/Caddy).
2. فرانت: `VITE_API_URL=https://api.دامنه npm run build` و پوشه `dist/` را سرو کنید؛ همه مسیرها باید به `index.html` برگردند (SPA fallback: nginx `try_files $uri /index.html`).
3. `/uploads/` و فایل دیتابیس را پشتیبان‌گیری کنید.

## مدیریت محتوا از پنل (همه در دیتابیس)
- **اسلایدر**: تصویر دسکتاپ/موبایل (آپلود یا آدرس)، عنوان، متن، دکمه، لینک، شمارش معکوس، ترتیب، فعال/غیرفعال.
- **بنرها**، **محصولات** (تصویر، مدل‌ها، مشخصات)، **دسته‌ها**، **برندها** (نام + لوگو).
- **تنظیمات سایت** (`GET/PUT /api/admin/settings`، عمومی: `GET /api/settings`): نام، شعار، **لوگو**، سال شروع، تلفن‌ها، نشانی، ساعات کاری، متن فوتر، متن «درباره ما»، نوار آزمایشی.
- تغییرات پس از رفرش صفحه سایت دیده می‌شود.
- تصاویر فیک (فقط برای نمایش): `project/public/slides|products|brands/*.svg` — پس از آپلود تصویر واقعی از پنل، دیگر استفاده نمی‌شوند.

## قیمت‌گذاری بر پایه دلار
- هر محصول (و هر مدل) می‌تواند `priceUsd` (و `oldPriceUsd`) داشته باشد. قیمت تومانی = `priceUsd × نرخ دلار`، گردشده به «پله» (پیش‌فرض ۱٬۰۰۰ تومان). محصولات بدون قیمت دلاری ثابت می‌مانند.
- با هر تغییر نرخ، ستون‌های `price/old_price` همه‌ی کالاهای دلاری در یک تراکنش دوباره محاسبه می‌شوند؛ پس فیلتر، مرتب‌سازی و سفارش (که قیمت را از دیتابیس می‌خواند) بدون تغییر کار می‌کنند.
- پیش‌فرض: خودکار، هر ۶۰ دقیقه، از `https://nerkh.jahankhahan.shop/data/live.json` (فیلد `rates.dollar`، تومان؛ رایگان و بدون کلید، ذکر منبع «نرخ‌سنج» لازم است). پس از خطا هر ۵ دقیقه تلاش مجدد می‌شود و تا موفقیت، آخرین نرخ می‌ماند.
- پنل `/admin/rate/`: ثبت دستی نرخ، یا تنظیم حالت خودکار: آدرس API (فقط https)، مسیر فیلد در JSON (مثل `data.usd.price`)، واحد (تومان/ریال)، فاصله به‌روزرسانی (≥۵ دقیقه) و «سقف جهش» (نرخ دریافتیِ مشکوک اعمال نمی‌شود).
- API مدیر: `GET/PUT /api/admin/rate` (`value, step, mode, url, path, unit, interval, maxJump`) · `POST /api/admin/rate/refresh`. عمومی: `GET /api/settings` ← `usdRate`, `rateUpdatedAt`.
- فرانت هر ۵ دقیقه و هنگام بازگشت به تب، قیمت‌ها را تازه می‌کند؛ سبد هم با قیمت جدید همگام می‌شود. دیتابیس‌های قدیمی خودکار مهاجرت می‌شوند.

## امکانات افزوده‌شده (نسخه ۸)
- **محصول:** گالری تصاویر (`images`، اولی = تصویر اصلی، حداکثر ۸)، توضیحات کامل (`description`)، کد محصول (`sku`)، موجودی عددی (`stock`؛ خالی = فقط موجود/ناموجود). با ثبت سفارش موجودی کم می‌شود، در ۰ ناموجود می‌شود و با لغو سفارش برمی‌گردد. برای کالای چندمدلی موجودی روی **هر مدل** (`variants[].stock`) ثبت می‌شود و محصول وقتی ناموجود است که همهٔ مدل‌ها ناموجود باشند. ویرایش سریع: `PATCH /api/admin/products/:id/stock` با بدنهٔ `{stock: عدد|null, variantId?}` یا `{delta: ±عدد, variantId?}`. آستانهٔ نمایش «تنها X عدد در انبار باقی مانده» تنظیم `lowStockThreshold` است (پیش‌فرض ۵؛ ۰ = خاموش) و در `/api/settings` هست. ویرایش محصول شناسهٔ مدل‌ها را حفظ می‌کند (اگر `id` مدل فرستاده شود). میانگین امتیاز و تعداد نظر تأییدشده در پاسخ محصول (`rating`، `reviewCount`).
- **سفارش:** `shipMethod` (`post` | `pickup`)، `payment` (`cash` | `installment`)، `customer.province`، `customer.postal` (۱۰ رقم، اختیاری)، `coupon`. هزینه ارسال و تخفیف همیشه سمت سرور محاسبه می‌شود؛ پاسخ شامل `subtotal`، `shipping`، `discount`، `total` است.
- **ارسال:** تنظیمات `shippingFee`، `freeShippingFrom`، `shippingText` (پنل ← تنظیمات سایت). تحویل حضوری همیشه رایگان است.
- **کد تخفیف:** جدول `coupons`؛ مدیر: `GET/POST/PUT/DELETE /api/admin/coupons`. مشتری: `POST /api/coupons/check {code, subtotal}` (پیش‌نمایش).
- **لغو سفارش توسط مشتری:** `POST /api/orders/:id/cancel` (فقط سفارش `pending` خود کاربر).
- **ورود گروهی محصول:** `POST /api/admin/products/import {rows:[…]}` تا ۳۰۰ ردیف؛ بر اساس `slug` ساخته یا به‌روزرسانی می‌شود؛ خطای هر ردیف جداگانه برمی‌گردد. (پنل: محصولات ← ورود از CSV)
- **سفارش‌ها (مدیر):** `GET /api/admin/orders?q=&status=&limit=`.
- **متن‌های قابل ویرایش:** `faqText`، `rulesText`، `privacyText`، `telegram`، `whatsapp` در تنظیمات سایت.
- **سئو:** `GET /sitemap.xml` و `/robots.txt` (اگر `SITE_URL` تنظیم باشد و Nginx این مسیرها را به بک‌اند بدهد). روش دیگر: بعد از build فرانت، `SITE_URL=https://دامنه npm run sitemap -- ../project/dist` فایل‌های `sitemap.xml` و `robots.txt` را در `dist` می‌سازد (با cron روزانه هم قابل اجراست).
- **مهاجرت دیتابیس:** مهاجرت‌های جدید هنگام اجرا خودکار اعمال می‌شوند (جدول `schema_migrations`).

## کارایی و ترافیک بالا (v10)
- `CACHE_TTL_MS` (پیش‌فرض 15000): حداکثر عمر کش پاسخ‌های عمومی؛ با هر تغییر، کش فوراً باطل می‌شود.
- `UV_THREADPOOL_SIZE` (پیش‌فرض 16)، `TRUST_PROXY=true` پشت Nginx.
- بک‌آپ: `pg_dump -Fc "$DATABASE_URL" > backup.dump` و کپی پوشهٔ uploads (مثلاً روزانه با cron).
- جزئیات: docs/CHANGES-v10.md

## ارائه‌دهنده‌های قابل تعویض (پرداخت، دانا، پیامک)
پیش‌فرض همه `fake` است (شبیه‌ساز). برای سرویس واقعی فقط یک فایل در `src/providers/<نوع>/` و مقدار `.env` لازم است؛ ببینید `docs/PROVIDERS.md`. در production ارائه‌دهندهٔ fake رد می‌شود مگر `ALLOW_FAKE_PROVIDERS=true`.
