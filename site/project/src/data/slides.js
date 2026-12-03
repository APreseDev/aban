// ──────────────────────────────────────────────────────────────
//  اسلایدهای صفحه اصلی (آنونس‌ها)
//  برای افزودن/حذف/ویرایش فقط همین آرایه را عوض کنید.
//
//  فیلدها:
//   id            شناسه یکتا (الزامی)
//   image         مسیر عکس دسکتاپ؛ فایل را در public/slides/ بگذارید، مثلاً '/slides/a.jpg'
//                 اندازه پیشنهادی: ۱۴۴۰×۴۴۰ (jpg/webp/png/svg)
//   mobileImage   (اختیاری) عکس موبایل، پیشنهاد ۷۸۰×۵۴۰
//   alt           متن جایگزین عکس (الزامی برای دسترس‌پذیری)
//   to            لینک اسلاید (اختیاری)
//   title, text   (اختیاری) متن روی عکس؛ اگر عکس خودش متن دارد حذفشان کنید
//   cta           (اختیاری) متن دکمه، همراه با to
//   countdown     (اختیاری) true = شمارش معکوس نمایشی (زمان در HeroSlider.jsx)
//   mock          true = برچسب «نمایشی» روی اسلاید (برای عکس‌های فیک)
// ──────────────────────────────────────────────────────────────
export const slides = [
  { id: 's1', image: '/slides/slide-1.svg', alt: 'جشنواره ویژه آبان', title: 'جشنواره ویژه آبان آغاز شد!', cta: 'مشاهده جشنواره', to: '/shop/?sale=1', countdown: true, mock: true },
  { id: 's2', image: '/slides/slide-2.svg', alt: 'تجهیزات آشپزخانه', title: 'برای آشپزخانه‌ای مدرن', text: 'اجاق، هود، سینک و فر توکار', cta: 'مشاهده محصولات', to: '/product-category/kitchen/', mock: true },
  { id: 's3', image: '/slides/slide-3.svg', alt: 'تجهیزات گرمایشی', title: 'گرمایش مطمئن برای زمستان', text: 'بخاری، آبگرمکن، پکیج و رادیاتور', cta: 'مشاهده محصولات', to: '/product-category/heating/', mock: true },
  { id: 's4', image: '/slides/slide-4.svg', alt: 'شیرآلات', title: 'شیرآلات با طراحی روز', text: 'مدل‌های متنوع برای حمام، روشویی و آشپزخانه', cta: 'مشاهده شیرآلات', to: '/product-category/faucets/', mock: true },
  { id: 's5', image: '/slides/slide-5.svg', alt: 'سیستم‌های سرمایشی', title: 'خنکی تابستان از حالا', text: 'کولر آبی، گازی و پلیمری', cta: 'مشاهده سرمایشی', to: '/product-category/cooling/', mock: true },
  { id: 's6', image: '/slides/slide-6.svg', alt: 'لوازم بهداشتی', title: 'سرویس بهداشتی مدرن', text: 'پانل دوش، روشویی و توالت', cta: 'مشاهده محصولات', to: '/product-category/sanitary/', mock: true },
  { id: 's7', image: '/slides/slide-7.svg', alt: 'ابزارآلات', title: 'ابزار حرفه‌ای برای هر کار', text: 'دریل، آچار، متر لیزری و ...', cta: 'مشاهده ابزارآلات', to: '/product-category/tools/', mock: true },
  { id: 's8', image: '/slides/slide-8.svg', alt: 'آبیاری قطره‌ای', title: 'آبیاری هوشمند باغ و فضای سبز', text: 'تجهیزات آبیاری قطره‌ای', cta: 'مشاهده محصولات', to: '/product-category/drip-irrigation/', mock: true },
]
