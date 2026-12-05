// ⚠️ داده نمایشی (Mock). مالک بعداً محصولات واقعی را اینجا جایگزین می‌کند.
// هر محصول: { id, slug, name, category, brand, price, oldPrice?, inStock, short, specs: [[label,value]], variants?: [{name, price, inStock}] }
export const products = [
  { id: 1, slug: 'mock-faucet-matte-chrome', name: 'شیر روشویی کروم مات (نمونه)', category: 'faucets', brand: 'Zarsham', price: 2450000, oldPrice: 2900000, inStock: true,
    short: 'نمونه نمایشی برای طراحی صفحه. مشخصات واقعی بعداً جایگزین می‌شود.',
    specs: [['جنس', 'نمونه'], ['رنگ', 'کروم مات']],
    variants: [{ name: 'روشویی', price: 2450000, inStock: true }, { name: 'توالت', price: 1650000, inStock: true }, { name: 'حمام', price: 3100000, inStock: false }, { name: 'سینک آشپزخانه', price: 2850000, inStock: true }] },
  { id: 2, slug: 'mock-faucet-black', name: 'شیر سینک مشکی (نمونه)', category: 'faucets', brand: 'Shaden', price: 3200000, inStock: true, short: 'نمونه نمایشی.', specs: [['رنگ', 'مشکی']] },
  { id: 3, slug: 'mock-gas-heater', name: 'بخاری گازی دیواری (نمونه)', category: 'heating', brand: 'Nik Gostar', price: 14800000, oldPrice: 16500000, inStock: true, short: 'نمونه نمایشی برای بخش گرمایشی.', specs: [['نوع', 'گازی']] },
  { id: 4, slug: 'mock-gas-heater-2', name: 'بخاری گازی فن‌دار (نمونه)', category: 'heating', brand: 'Mac Tec', price: 18900000, inStock: false, short: 'نمونه نمایشی؛ وضعیت ناموجود.', specs: [['نوع', 'گازی']] },
  { id: 5, slug: 'drip-irrigation-equipment', name: 'تجهیزات آبیاری قطره‌ای (نمونه)', category: 'drip-irrigation', brand: 'Rain Point', price: 560000, inStock: true, short: 'نمونه نمایشی.',
    specs: [['شامل', 'شیر برقی، اتصالات، شلنگ']],
    variants: [{ name: 'شیر برقی تک‌خروجی', price: 560000, inStock: true }, { name: 'شیر برقی دوخروجی', price: 890000, inStock: true }] },
  { id: 6, slug: 'mock-descaler', name: 'مایع رسوب‌زدا (نمونه)', category: 'cleaning', brand: 'Almas Kavir', price: 185000, inStock: true, short: 'نمونه نمایشی.', specs: [['حجم', 'نمونه']] },
  { id: 7, slug: 'mock-degreaser', name: 'چربی‌زدا (نمونه)', category: 'cleaning', brand: 'Nanoshin', price: 120000, oldPrice: 150000, inStock: true, short: 'نمونه نمایشی.', specs: [] },
  { id: 8, slug: 'mock-pipe-fitting', name: 'اتصالات لوله (نمونه)', category: 'pipes-fittings', brand: 'Polyca', price: 95000, inStock: true, short: 'نمونه نمایشی.', specs: [] },
  { id: 9, slug: 'mock-washer', name: 'کارواش خانگی (نمونه)', category: 'tools', brand: 'Makita', price: 9400000, inStock: true, short: 'نمونه نمایشی.', specs: [] },
  { id: 10, slug: 'mock-toilet', name: 'توالت فرنگی (نمونه)', category: 'sanitary', brand: 'Lido', price: 7600000, oldPrice: 8200000, inStock: true, short: 'نمونه نمایشی.', specs: [] },
  { id: 11, slug: 'mock-hood', name: 'هود آشپزخانه (نمونه)', category: 'kitchen', brand: 'Midea', price: 11200000, inStock: true, short: 'نمونه نمایشی.', specs: [] },
  { id: 12, slug: 'mock-cooler', name: 'کولر آبی (نمونه)', category: 'cooling', brand: 'Tek', price: 12900000, inStock: true, short: 'نمونه نمایشی.', specs: [] },
  { id: 13, slug: 'mock-tiles-wall-glossy', name: 'کاشی دیواری براق ۶۰×۱۲۰ (نمونه)', category: 'tiles-ceramics', brand: 'Clay Berg', price: 1850000, oldPrice: 2100000, inStock: true,
    short: 'نمونه نمایشی برای دستهٔ کاشی و سرامیک. مشخصات واقعی بعداً با کاتالوگ اصلی جایگزین می‌شود.',
    specs: [['جنس', 'سرامیک'], ['ابعاد', '۶۰×۱۲۰']],
    variants: [{ name: 'سفید', price: 1850000, inStock: true }, { name: 'طوسی', price: 1920000, inStock: true }] },
  { id: 14, slug: 'mock-ceramic-floor-matte', name: 'سرامیک کف مات ۸۰×۸۰ (نمونه)', category: 'tiles-ceramics', brand: 'Quaxel', price: 2350000, inStock: true, short: 'نمونه نمایشی.', specs: [] },
]

// ⚠️ نمونه‌های بیشتر برای پر شدن کاروسل‌ها (تولید خودکار، نمایشی)
const extra = {
  faucets: [['شیر حمام', 'Zarsham'], ['شیر توالت', 'Shaden'], ['شیر دوش', 'Zarsham'], ['شیر پیسوار', 'Shaden'], ['شیر ظرفشویی', 'Zarsham'], ['شیر اهرمی', 'Taha']],
  heating: [['بخاری گازی', 'Nik Gostar'], ['آبگرمکن گازی', 'Mac Tec'], ['پکیج دیواری', 'Nik Gostar'], ['رادیاتور پنلی', 'Mac Tec'], ['هیتر گازی', 'Nik Gostar'], ['شومینه گازی', 'Mac Tec']],
  sanitary: [['پانل دوش', 'Lido'], ['روشویی کابینتی', 'Lido'], ['سرویس بهداشتی', 'Lido'], ['علم دوش', 'Zarsham'], ['سیفون', 'Shaden'], ['فلاش‌تانک', 'Lido']],
  'pipes-fittings': [['زانو', 'Polyca'], ['سه‌راهی', 'Polyca'], ['مانیسمان', 'Polyca'], ['بست لوله', 'Polyca'], ['شیر فلکه', 'Mohajer'], ['لوله پلی‌اتیلن', 'Polyca']],
  kitchen: [['اجاق گاز', 'Clay Berg'], ['سینک استیل', 'Clay Berg'], ['فر توکار', 'Midea'], ['هود شومینه‌ای', 'Clay Berg'], ['ظرفشویی', 'Midea'], ['سینک کاسه‌ای', 'Clay Berg']],
  cooling: [['کولر گازی', 'Midea'], ['کولر آبی', 'Tek'], ['کولر پلیمری', 'Tek'], ['فن سقفی', 'Tek'], ['اسپلیت', 'Midea'], ['کولر پرتابل', 'Tek']],
  'drip-irrigation': [['شلنگ قطره‌ای', 'Rain Point'], ['شیر برقی', 'Rain Point'], ['اتصال سه‌راهی', 'Rain Point'], ['فیلتر آبیاری', 'Rain Point'], ['تایمر آبیاری', 'Rain Point'], ['رابط شلنگ', 'Rain Point']],
  cleaning: [['جرم‌گیر', 'Almas Kavir'], ['پولیش', 'Yusan'], ['شوینده', 'Nanoshin'], ['لکه‌بر', 'Yusan'], ['ضدعفونی', 'Nanoshin'], ['براق‌کننده', 'Almas Kavir']],
  tools: [['دریل شارژی', 'Makita'], ['آچار', 'Parkside'], ['پمپ آب', 'Makita'], ['متر لیزری', 'Parkside'], ['سنگ فرز', 'Makita'], ['جعبه ابزار', 'Parkside']],
  'tiles-ceramics': [['کاشی دیواری مات', 'Clay Berg'], ['کاشی کف طرح چوب', 'Clay Berg'], ['سرامیک پرکار', 'Quaxel'], ['کاشی نما', 'Quaxel'], ['کاشی بین‌کابینتی', 'Clay Berg'], ['گرانیت کف', 'Quaxel']],
}
let nextId = 15 // ۱۳ و ۱۴ برای دو محصول نمونهٔ «کاشی و سرامیک» بالا استفاده شده‌اند
Object.entries(extra).forEach(([category, list]) => {
  list.forEach(([name, brand], i) => {
    const price = (i + 2) * 450000 + (category.length % 5) * 130000
    products.push({
      id: nextId++, slug: `mock-${category}-${i + 1}`, name: `${name} (نمونه)`, category, brand, price,
      oldPrice: i % 3 === 0 ? Math.round((price * 1.15) / 1000) * 1000 : undefined,
      inStock: !(category === 'tools' && i === 5), short: 'نمونه نمایشی.', specs: [],
    })
  })
})
export const findProduct = (slug) => products.find((p) => p.slug === slug)
export const discountPercent = (p) => (p.oldPrice ? Math.round((1 - p.price / p.oldPrice) * 100) : 0)
