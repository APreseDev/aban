# تغییرات v14 (فاز ۳ — تاسیسات و B2B)

- مهاجرت `006_b2b_tasisat`: ستون‌های `users.segment/partner_status`، جدول‌های `partner_applications`, `rfqs`, `warranties`, `service_requests`.
- بک‌اند: `routes/b2b.js`، `spreadsheet.js` (خواندن xlsx/CSV بدون وابستگی)، `pricing.js` (`partnerPrice`, `discountFor`, تخفیف در `priceCart`)، تنظیمات جدید (`discountPartner/Installer/Contractor`, `warrantyMonths`)، سقف نرخ جدید در `config.limits`.
- `segment` و `partnerStatus` در پاسخ کاربر (`/api/auth/me`).
- فرانت: صفحات `/partner/ /materials/ /rfq/ /calculators/ /warranty/ /service/`، قیمت ویژه در سبد و محصول، لینک‌های فوتر، چهار بخش مدیریت و فیلدهای تنظیمات.
- اصلاح: `CREATE EXTENSION pg_trgm SCHEMA public` و `search_path=<schema>,public` در تست‌ها (جلوگیری از نصب افزونه در schema موقت).
