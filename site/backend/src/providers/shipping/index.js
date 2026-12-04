import { loadProvider } from '../loader.js'

/**
 * کارت ۴.۷ — رابط ارائه‌دهندهٔ «ارسال» (پست/تیپاکس/باربری)؛ قابل تعویض مثل بقیهٔ ارائه‌دهنده‌ها.
 *
 *   quote({ subtotal, province, city, baseFee }) → Promise<Array<{ method, label, cost, eta, available }>>
 *     • subtotal: جمع کالاهای سفارش به تومان (بدون تخفیف/هزینه ارسال)
 *     • province / city: استان و شهر مقصد (برای تفکیک ناحیه؛ ممکن است خالی باشد)
 *     • baseFee: هزینهٔ پایهٔ تعریف‌شده در تنظیمات فروشگاه؛ ارائه‌دهندهٔ واقعی می‌تواند آن را نادیده بگیرد
 *     • خروجی: فقط روش‌های غیرحضوری (pickup را اینجا برنگردانید؛ مدیریتش با src/shipping.js است)
 *     • هر ردیف: method یکی از post/tipax/barbari، cost عدد صحیح تومان (≥ 0)، available برای روشِ غیرفعال false
 *     • خطا throw کنید؛ سمت سرور به هزینهٔ پایهٔ تنظیمات برمی‌گردیم تا ثبت سفارش از کار نیفتد.
 *
 * فایل fake شبیه‌ساز آزمایشی است (test: true) و هرگز نباید به‌عنوان اتصال واقعی معرفی شود؛
 * اتصال واقعی = ساختن فایلی به همین رابط + تنظیم SHIPPING_PROVIDER در .env.
 */
export const loadShipping = (name) => loadProvider('shipping', name ?? 'fake')
