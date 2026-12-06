import { useRef } from 'react'

// کاروسل افقی با اسکرول-اسنپ؛ در RTL درست کار می‌کند.
export default function Carousel({ children, label, arrows = true, className = '' }) {
  const ref = useRef(null)
  const go = (dir) => {
    const el = ref.current
    if (!el) return
    el.scrollBy({ left: dir * -1 * el.clientWidth * 0.8, behavior: 'smooth' })
  }
  const btn = 'absolute top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white text-ink shadow-raised transition-colors duration-200 hover:bg-snow md:grid'
  return (
    <div className={`relative ${className}`}>
      <div ref={ref} role="region" aria-label={label} tabIndex={0} className="no-scrollbar flex snap-x snap-mandatory gap-[10px] overflow-x-auto scroll-smooth">
        {children}
      </div>
      {arrows && (
        <>
          <button type="button" aria-label="بعدی" onClick={() => go(1)} className={`${btn} start-1`}><span aria-hidden dir="ltr">›</span></button>
          <button type="button" aria-label="قبلی" onClick={() => go(-1)} className={`${btn} end-1`}><span aria-hidden dir="ltr">‹</span></button>
        </>
      )}
    </div>
  )
}
