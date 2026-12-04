// کارت ۴.۷ — «شبیه‌ساز ارسال» (پیش‌فرض): یک موتور قیمت‌گذاری قطعی و آزمایشی.
//
// ⚠️ این ارائه‌دهنده آزمایشی است (test: true) و هرگز به‌عنوان اتصال واقعی به پست/تیپاکس/باربری
// معرفی نمی‌شود. قیمت‌ها از «هزینهٔ پایهٔ» تنظیمات فروشگاه ضرب در ضریب روش و ناحیه ساخته می‌شوند؛
// هیچ تماسی با سرویس بیرونی نمی‌گیرد و وضعیت مرسوله تولید نمی‌کند.
// اتصال واقعی: فایلی به همین رابط (quote) بسازید و SHIPPING_PROVIDER را روی نام آن بگذارید.
const METHODS = {
  post: { label: 'پست پیشتاز', factor: 1, eta: '۳ تا ۶ روز کاری' },
  tipax: { label: 'تیپاکس', factor: 1.7, eta: '۱ تا ۳ روز کاری' },
  barbari: { label: 'باربری', factor: 2.4, eta: '۲ تا ۵ روز کاری' },
}
// مقصد خارج از تهران برای روش‌های سریع/باربری گران‌تر است؛ «پست» همان هزینهٔ پایه می‌ماند
// تا رفتارِ قدیمیِ فروشگاه (یک هزینهٔ ثابت برای همهٔ شهرها) عیناً حفظ شود.
const OUT_ZONE = 1.15
const round1000 = (n) => Math.round(n / 1000) * 1000

export default {
  test: true,
  label: 'شبیه‌ساز ارسال (آزمایشی)',
  async quote({ baseFee = 0, province = '' } = {}) {
    const fee = Number(baseFee) || 0
    const p = String(province || '').trim()
    const zone = !p || p.includes('تهران') ? 1 : OUT_ZONE
    return Object.entries(METHODS).map(([method, m]) => ({
      method,
      label: m.label,
      cost: method === 'post' ? Math.round(fee) : round1000(fee * m.factor * zone),
      eta: m.eta,
      available: true,
    }))
  },
}
