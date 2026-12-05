import { useEffect, useState } from 'react'
import { Link } from '../../router.jsx'
import { useData } from '../../context/DataContext.jsx'
import { toFa } from '../../utils/format.js'

// کارت ۶.۳ — بنر فروش ویژه: کمپین‌های فعال با شمارندهٔ پایان.
// اگر چند کمپین فعال باشد، بیشترین درصد بالا نمایش داده می‌شود (همان ترتیب سرور).
const pad = (n) => String(n).padStart(2, '0')
const left = (ms) => {
  if (ms <= 0) return null
  const s = Math.floor(ms / 1000)
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 }
}

export default function CampaignBanner() {
  const { campaigns = [], findCategory } = useData()
  const endsAt = campaigns.map((c) => c.endsAt).filter(Boolean).sort()[0] // نزدیک‌ترین پایان
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!endsAt) return undefined
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [endsAt])
  if (!campaigns.length) return null
  const top = [...campaigns].sort((a, b) => b.discountPercent - a.discountPercent)[0]
  const cat = top.categorySlug ? findCategory(top.categorySlug) : null
  const l = endsAt ? left(new Date(endsAt).getTime() - now) : null
  if (endsAt && !l) return null // کمپین تمام شد؛ تا تازه‌شدن داده بنر پنهان می‌شود
  const parts = l ? [
    l.d > 0 ? `${toFa(l.d)} روز` : null,
    `${pad(l.h)}:${pad(l.m)}:${pad(l.s)}`,
  ].filter(Boolean) : []
  return (
    <section aria-label="فروش ویژه" className="mx-auto my-6 w-full max-w-7xl px-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gradient-to-l from-red-600 to-red-500 px-5 py-4 text-white shadow-raised">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-[18px] font-bold">{top.title || 'فروش ویژه'}</span>
          <span className="text-[15px] font-semibold">تا {toFa(top.discountPercent)}٪ تخفیف</span>
          {cat && <span className="text-[13px] text-white/85">روی {cat.name}</span>}
        </div>
        <div className="flex items-center gap-3">
          {parts.length > 0 && (
            <span className="rounded-md bg-white/15 px-3 py-1 font-mono text-[15px] tabular-nums" dir="ltr" aria-label="زمان باقی‌مانده">
              {parts.join(' ')}
            </span>
          )}
          <Link to={cat ? `/product-category/${cat.slug}/` : '/shop/'} className="rounded-md bg-white px-4 py-1.5 text-[13px] font-semibold text-red-600 hover:bg-white/90">
            مشاهده
          </Link>
        </div>
      </div>
    </section>
  )
}
