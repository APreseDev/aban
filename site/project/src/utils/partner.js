// قیمت ویژهٔ همکار — عیناً همان فرمول backend/src/pricing.js (partnerPrice)؛ هر تغییری باید در هر دو اعمال شود.
export function partnerPrice(price, pct) {
  if (!(pct > 0)) return price
  const raw = (price * (100 - pct)) / 100
  const r = raw >= 10000 ? Math.round(raw / 1000) * 1000 : Math.round(raw)
  return Math.max(1, Math.min(price, r))
}
export const SEGMENTS = { partner: 'همکار', installer: 'نصاب', contractor: 'پیمانکار' }
