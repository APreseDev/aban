// confirmed: مسیر در مرجع مشاهده شده؛ بقیه مسیرهای پیشنهادی (تأییدشده توسط مالک)
export const categories = [
  { slug: 'faucets', name: 'شیرآلات', confirmed: true, children: [{ slug: 'all-faucets', name: 'همه شیرآلات', confirmed: true }] },
  { slug: 'heating', name: 'گرمایشی', confirmed: true },
  { slug: 'sanitary', name: 'لوازم بهداشتی' },
  { slug: 'pipes-fittings', name: 'لوله و اتصالات' },
  { slug: 'drip-irrigation', name: 'تجهیزات آبیاری قطره‌ای' },
  { slug: 'cleaning', name: 'محصولات نظافتی' },
  { slug: 'kitchen', name: 'تجهیزات آشپزخانه' },
  { slug: 'cooling', name: 'سیستم‌های سرمایشی' },
  { slug: 'tools', name: 'ابزارآلات' },
  { slug: 'tiles-ceramics', name: 'کاشی و سرامیک', confirmed: true },
]
export const categoryPath = (slug, child) => `/product-category/${slug}/${child ? child + '/' : ''}`
export const findCategory = (slug) => categories.find((c) => c.slug === slug)
