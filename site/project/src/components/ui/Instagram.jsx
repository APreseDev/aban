import { useData } from '../../context/DataContext.jsx'
import { formatCount } from '../../utils/format.js'

export const InstagramGlyph = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.3" cy="6.7" r="1" fill="currentColor" stroke="none" />
  </svg>
)

// لینک مستقیم به صفحه اینستاگرام (تب جدید) + تعداد دنبال‌کننده‌ها؛ اگر اینستاگرام تنظیم نشده باشد چیزی نمایش نمی‌دهد.
export function InstagramCard({ className = '' }) {
  const { site } = useData()
  const ig = site.instagram
  if (!ig?.url) return null
  return (
    <a href={ig.url} target="_blank" rel="noopener noreferrer" className={`group flex items-center gap-3 rounded-xl border border-silver/70 bg-white p-3 transition-colors hover:border-primary ${className}`}>
      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-primary text-white"><InstagramGlyph size={22} /></span>
      <span className="min-w-0 text-[13px] leading-6">
        <span className="block font-semibold">ما را در اینستاگرام دنبال کنید</span>
        <span dir="ltr" className="block truncate text-start text-subtle">@{ig.username}</span>
        {ig.followers != null && <span className="block text-primary"><strong>{formatCount(ig.followers)}</strong> دنبال‌کننده</span>}
      </span>
    </a>
  )
}
