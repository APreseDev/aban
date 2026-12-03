// بنرهای دوتایی/چندتایی صفحه اصلی (داده نمایشی؛ در حالت متصل به بک‌اند از /api/banners می‌آید).
// tone: light | dark | brand
export const banners = [
  { id: 1, title: 'برای آشپزخانه‌ای مدرن', text: 'اجاق، هود، سینک و فر توکار', cta: 'مشاهده محصولات', to: '/product-category/kitchen/', tone: 'light' },
  { id: 2, title: 'گرمایش و سرمایش مطمئن', text: 'بخاری، پکیج، کولر و اسپلیت', cta: 'مشاهده محصولات', to: '/product-category/cooling/', tone: 'dark' },
  { id: 3, title: 'شیرآلات با طراحی روز', text: 'مدل‌های متنوع برای حمام و آشپزخانه', cta: 'مشاهده شیرآلات', to: '/product-category/faucets/', tone: 'brand' },
  { id: 4, title: 'لوله و اتصالات یکپارچه', text: 'همه‌چیز برای نصب و تأسیسات', cta: 'مشاهده محصولات', to: '/product-category/pipes-fittings/', tone: 'dark' },
]
