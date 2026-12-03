// ماشین‌حساب‌های انتخاب تجهیزات تاسیساتی. فرمول‌های تقریبی مهندسی برای «برآورد اولیه»‌اند، نه جایگزین محاسبهٔ مهندسی.
const num = (x, d = 0) => { const n = Number(String(x ?? '').replace(/[۰-۹]/g, (c) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/[,٬]/g, '')); return Number.isFinite(n) ? n : d }
const ceilTo = (x, step) => Math.ceil(x / step - 1e-9) * step
const round1 = (x) => Math.round(x * 10) / 10

export const INSULATION = { good: { label: 'عایق‌بندی خوب (ساختمان نوساز)', w: 70 }, medium: { label: 'متوسط', w: 100 }, poor: { label: 'ضعیف (ساختمان قدیمی)', w: 130 } }
export const CLIMATE = { cold: { label: 'سردسیر', f: 1.2 }, moderate: { label: 'معتدل', f: 1 }, warm: { label: 'گرمسیر', f: 0.8 } }

// بار گرمایی (کیلووات): مساحت × وات بر متر مربع × ضریب اقلیم × ضریب ارتفاع سقف
export function heatLoadKw({ area, insulation = 'medium', climate = 'moderate', ceiling = 2.7 }) {
  const a = num(area), h = num(ceiling, 2.7)
  if (!(a > 0) || !INSULATION[insulation] || !CLIMATE[climate]) return 0
  return (a * INSULATION[insulation].w * CLIMATE[climate].f * (h / 2.7)) / 1000
}

// پمپ: mode = 'circulation' (گرمایش مرکزی) | 'booster' (افزایش فشار آب)
export function pumpSelect(o) {
  if (o.mode === 'booster') {
    const units = Math.max(0, Math.floor(num(o.units)))
    const floors = Math.max(0, Math.floor(num(o.floors)))
    if (!units || !floors) return null
    // دبی هم‌زمان: هر واحد ~۰٫۳ مترمکعب بر ساعت با ضریب هم‌زمانی کاهشی
    const simult = units <= 4 ? 1 : units <= 10 ? 0.7 : units <= 30 ? 0.5 : 0.35
    const q = Math.max(0.5, units * 0.3 * simult)
    const head = floors * 3.2 + 25 + 3 // ارتفاع + فشار مورد نیاز ۲٫۵ بار + افت لوله
    return { mode: 'booster', flow: round1(q), head: Math.ceil(head), note: 'برای ۳ واحد به بالا پمپ دوقلو (یک رزرو) پیشنهاد می‌شود.', twin: units >= 3 }
  }
  const kw = num(o.kw), dt = num(o.deltaT, 20), len = num(o.pipeLength)
  if (!(kw > 0) || !(dt > 0) || !(len > 0)) return null
  const q = kw / (1.163 * dt) // m³/h
  const head = (len * 2 * 0.012 * 1.3) + 1.5 // رفت و برگشت، افت ~۱۲۰ پاسکال بر متر، ۳۰٪ اتصالات، ۱٫۵ متر شیرآلات/دیگ
  return { mode: 'circulation', flow: round1(q * 1.1), head: round1(head * 1.1), note: 'مقادیر با ۱۰٪ ضریب اطمینان‌اند؛ پمپ با سرعت متغیر (الکترونیکی) پیشنهاد می‌شود.', twin: false }
}

export const BOILER_SIZES = [18, 24, 28, 32, 35, 40, 50, 60, 80, 100]
// پکیج: توان گرمایی + (در صورت نیاز) آب گرم مصرفی
export function boilerSelect({ area, insulation, climate, ceiling, bathrooms = 1, dhw = true }) {
  const load = heatLoadKw({ area, insulation, climate, ceiling })
  if (!load) return null
  const withMargin = load * 1.15
  const dhwKw = dhw ? (num(bathrooms, 1) <= 1 ? 4 : 8) : 0 // اولویت آب گرم؛ توان گرمایش و آب گرم هم‌زمان جمع نمی‌شوند
  const need = Math.max(withMargin, dhw ? 20 + (num(bathrooms, 1) - 1) * 6 : 0) // پکیج‌های دیواری ≥۲۰ کیلووات برای دبی آب گرم
  const size = BOILER_SIZES.find((s) => s >= need) || ceilTo(need, 10)
  return { loadKw: round1(load), recommendedKw: size, dhwKw, wall: size <= 40, note: size > 40 ? 'برای این توان، موتورخانه با دیگ چدنی/فولادی مناسب‌تر از پکیج دیواری است.' : 'پکیج دیواری (کندانسینگ در صورت امکان برای صرفه‌جویی بیشتر).' }
}

// رادیاتور: تعداد پره بر اساس بار گرمایی اتاق و توان هر پره (وات، در ΔT50)
export function radiatorSelect({ area, ceiling = 2.7, insulation = 'medium', climate = 'moderate', externalWalls = 1, windows = 1, wattPerSection = 150 }) {
  let w = heatLoadKw({ area, insulation, climate, ceiling }) * 1000
  if (!w) return null
  w *= 1 + 0.05 * Math.max(0, Math.min(4, num(externalWalls, 1))) + 0.04 * Math.max(0, Math.min(6, num(windows, 1)))
  const per = num(wattPerSection, 150)
  if (!(per > 0)) return null
  const watts = Math.round(w / 10) * 10
  return { watts, sections: Math.max(1, Math.ceil(watts / per - 1e-9)), wattPerSection: per, note: 'توان هر پره را از مشخصات رادیاتور انتخابی بگیرید (معمولاً ۱۲۰ تا ۲۰۰ وات).' }
}
