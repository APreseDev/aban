// کارت ۶.۳ — کمپین و فروش ویژه: تخفیف درصدی زمان‌دار روی قیمت کالاها.
// محدوده: category_slug خالی = همهٔ کالاها؛ وگرنه فقط آن دسته (یا دسته‌های فرزندِ آن).
// گردکردن قیمت دقیقاً همان partnerPrice است (pricing.js و utils/partner.js فرانت) تا قیمت نمایش و پرداخت یکی بماند.
// درِ زمان: starts_at inclusive، ends_at exclusive؛ هر دو nullable (بدون مرز).
export async function activeCampaigns(db) {
  return db.prepare(`
    SELECT id, title, discount_percent, category_slug, starts_at, ends_at
    FROM campaigns
    WHERE active = 1 AND (starts_at IS NULL OR starts_at <= now()) AND (ends_at IS NULL OR ends_at > now())
    ORDER BY discount_percent DESC, id DESC
  `).all()
}

// بهترین (بیشترین) درصد کمپین برای یک کالا؛ categoryChain = آرایهٔ slug دستهٔ کالا و والدش.
export function campaignPctFor(campaigns, categoryChain) {
  let pct = 0
  for (const c of campaigns) {
    if (!c.category_slug || (categoryChain && categoryChain.includes(c.category_slug))) {
      if (c.discount_percent > pct) pct = c.discount_percent
    }
  }
  return pct
}
