// قیمت ویژهٔ همکار — عیناً همان فرمول backend/src/pricing.js (partnerPrice)؛ هر تغییری باید در هر دو اعمال شود.
export function partnerPrice(price, pct) {
  if (!(pct > 0)) return price
  const raw = (price * (100 - pct)) / 100
  const r = raw >= 10000 ? Math.round(raw / 1000) * 1000 : Math.round(raw)
  return Math.max(1, Math.min(price, r))
}
export const SEGMENTS = { partner: 'همکار', installer: 'نصاب', contractor: 'پیمانکار' }

// کارت ۶.۳ — درصد کمپین فعال برای یک کالا: بیشترین کمپینی که دستهٔ کالا (یا دستهٔ والدش) را پوشش می‌دهد.
// همان منطق سمت سرور (backend/src/campaigns.js)؛ هر تغییری باید در هر دو اعمال شود.
export function campaignPctFor(campaigns, catSlug, categories = []) {
  const parent = categories.find((c) => (c.children || []).some((x) => x.slug === catSlug))?.slug
  let pct = 0
  for (const c of campaigns || []) {
    if (!c.categorySlug || c.categorySlug === catSlug || c.categorySlug === parent) pct = Math.max(pct, c.discountPercent || 0)
  }
  return pct
}
