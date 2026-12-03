import { useWishlist } from '../../context/WishlistContext.jsx'
import { toFa } from '../../utils/format.js'

// ستاره‌های امتیاز (فقط وقتی نظر تأییدشده وجود دارد)
export function Stars({ rating, count, className = '' }) {
  if (!count) return null
  return (
    <span className={`inline-flex items-center gap-1 text-[12px] text-subtle ${className}`} aria-label={`امتیاز ${toFa(rating)} از ۵ از ${toFa(count)} نظر`}>
      <span aria-hidden className="text-gold">★</span><span aria-hidden>{toFa(rating)}</span><span aria-hidden>({toFa(count)})</span>
    </span>
  )
}

// دکمهٔ قلب برای علاقه‌مندی‌ها
export function WishButton({ id, name, className = '' }) {
  const { has, toggle } = useWishlist()
  const on = has(id)
  return (
    <button type="button" aria-pressed={on} aria-label={on ? `حذف «${name}» از علاقه‌مندی‌ها` : `افزودن «${name}» به علاقه‌مندی‌ها`} onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggle(id) }}
      className={`grid h-8 w-8 place-items-center rounded-full bg-white/90 shadow-raised transition-colors duration-200 hover:text-primary ${on ? 'text-primary' : 'text-subtle'} ${className}`}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.600-7 10-7 10z" /></svg>
    </button>
  )
}
