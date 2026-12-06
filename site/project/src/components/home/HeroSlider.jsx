import { assetUrl } from '../../api/client.js'
import { useEffect, useRef, useState } from 'react'
import { Button, Container, MockBadge } from '../ui/index.jsx'
import { Link } from '../../router.jsx'
import { useData } from '../../context/DataContext.jsx'

const pad = (n) => n.toLocaleString('fa-IR', { minimumIntegerDigits: 2, useGrouping: false })

function Countdown({ endAt }) {
  const [end] = useState(() => (endAt ? Date.parse(endAt) : Date.now() + (4 * 86400 + 11 * 3600) * 1000))
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const left = Math.max(0, Math.floor((end - now) / 1000))
  const parts = [['روز', Math.floor(left / 86400)], ['ساعت', Math.floor(left / 3600) % 24], ['دقیقه', Math.floor(left / 60) % 60], ['ثانیه', left % 60]]
  return (
    <div className="text-center" role="timer" aria-label="زمان باقی‌مانده تا پایان جشنواره (نمایشی)">
      <p className="mb-2 text-[13px] font-medium text-white">زمان باقی مانده تا پایان جشنواره</p>
      <div className="flex gap-2" dir="rtl">
        {parts.map(([l, v]) => (
          <div key={l} className="w-[54px] rounded-lg border border-white/25 bg-white/10 py-2 text-white sm:w-[62px]">
            <div className="text-[20px] font-semibold leading-6 sm:text-[24px]">{pad(v)}</div>
            <div className="text-[11px] text-white/80">{l}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function HeroSlider() {
  const { slides } = useData()
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(false)
  const n = slides.length
  const x0 = useRef(null)
  const swipe = (e) => { if (x0.current === null) return; const dx = e.changedTouches[0].clientX - x0.current; x0.current = null; if (Math.abs(dx) > 50) setI((v) => (dx < 0 ? (v + 1) % n : (v + n - 1) % n)) }
  useEffect(() => {
    if (paused || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const t = setInterval(() => setI((x) => (x + 1) % n), 6000)
    return () => clearInterval(t)
  }, [paused, n])
  const arrow = 'absolute top-1/2 z-10 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white text-ink shadow-raised transition-colors duration-200 hover:bg-snow'

  if (!n) return null
  return (
    <section aria-roledescription="carousel" aria-label="بنرهای صفحه اصلی" className="pt-4"
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <Container>
        <div className="relative">
          <div className="relative h-[270px] overflow-hidden rounded-xl bg-charcoal sm:h-[330px] lg:h-[380px]" onTouchStart={(e) => { x0.current = e.touches[0].clientX }} onTouchEnd={swipe}>
            {slides.map((s, idx) => {
              const hasText = s.title || s.text || s.cta
              const img = (
                <picture>
                  {s.mobileImage && <source media="(max-width: 639px)" srcSet={assetUrl(s.mobileImage)} />}
                  <img src={assetUrl(s.image)} alt={hasText ? '' : s.alt} loading={idx === 0 ? 'eager' : 'lazy'} draggable="false" className="absolute inset-0 h-full w-full object-cover" />
                </picture>
              )
              return (
                <div key={s.id} role="group" aria-roledescription="slide" aria-label={`${idx + 1} از ${n}: ${s.alt}`} aria-hidden={idx !== i}
                  className={`absolute inset-0 transition-opacity duration-200 ease-[ease] ${idx === i ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
                  {img}
                  {s.mock && <span className="absolute start-3 top-3 z-[1]"><MockBadge /></span>}
                  {hasText ? (
                    <div className="relative flex h-full flex-col justify-center gap-5 px-14 sm:px-16 md:flex-row md:items-center md:justify-between">
                      <div className="max-w-md">
                        {s.title && <h2 className="text-[22px] font-semibold leading-[1.6] text-white md:text-[30px]">{s.title}</h2>}
                        {s.text && <p className="mt-2 text-[14px] text-white/85">{s.text}</p>}
                        {s.cta && s.to && <div className="mt-4"><Button to={s.to} variant={s.countdown ? 'brand' : 'primary'} tabIndex={idx === i ? 0 : -1} className="px-6">{s.cta}</Button></div>}
                      </div>
                      {s.countdown && <div className="hidden sm:block md:ms-6"><Countdown endAt={s.countdownEnd} /></div>}
                    </div>
                  ) : s.to ? (
                    <Link to={s.to} tabIndex={idx === i ? 0 : -1} aria-label={s.alt} className="absolute inset-0" />
                  ) : null}
                </div>
              )
            })}
          </div>
          <button type="button" aria-label="اسلاید بعدی" onClick={() => setI((i + 1) % n)} className={`${arrow} start-3`}><span aria-hidden dir="ltr">›</span></button>
          <button type="button" aria-label="اسلاید قبلی" onClick={() => setI((i + n - 1) % n)} className={`${arrow} end-3`}><span aria-hidden dir="ltr">‹</span></button>
        </div>
        <div className="mt-3 flex justify-center gap-1.5" role="tablist" aria-label="انتخاب اسلاید">
          {slides.map((s, idx) => (
            <button key={s.id} type="button" role="tab" aria-selected={idx === i} aria-label={`اسلاید ${idx + 1}`} onClick={() => setI(idx)}
              className={`h-1.5 rounded-full transition-all duration-200 ${idx === i ? 'w-5 bg-primary' : 'w-3 bg-silver'}`} />
          ))}
        </div>
      </Container>
    </section>
  )
}
