import { useRef } from 'react'
import { Swiper, SwiperSlide } from 'swiper/react'
import { FreeMode } from 'swiper/modules'
import 'swiper/css'
import 'swiper/css/free-mode'

// ردیف اسکرول‌شوندهٔ کارت‌ها با کتابخانهٔ Swiper: با موس/لمس قابل کشیدن است (grab + free mode)
// و در RTL هم درست کار می‌کند. ظاهر و دکمه‌های فلش مثل قبل حفظ شده‌اند.
export default function Carousel({ children, label, arrows = true, className = '' }) {
  const api = useRef(null)
  const btn = 'absolute top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white text-ink shadow-raised transition-colors duration-200 hover:bg-snow md:grid'
  return (
    <div className={`relative ${className}`}>
      <Swiper
        modules={[FreeMode]}
        onSwiper={(s) => { api.current = s }}
        role="region"
        aria-label={label}
        slidesPerView="auto"
        spaceBetween={10}
        freeMode={{ enabled: true, momentumBounce: false }}
        grabCursor
      >
        {/* اسلاید flex است تا کارت‌ها (لینک‌های inline) عرض ثابتشان اعمال شود؛ عرض اسلاید = عرض خود کارت.
            height:auto لازم است تا همهٔ اسلایدها به قد بلندترین کارت کشیده شوند و کارت‌ها هم‌ارتفاع بمانند. */}
        {Array.isArray(children)
          ? children.map((child, i) => <SwiperSlide key={i} style={{ width: 'auto', height: 'auto', display: 'flex', maxWidth: '100%' }}>{child}</SwiperSlide>)
          : <SwiperSlide style={{ width: 'auto', height: 'auto', display: 'flex', maxWidth: '100%' }}>{children}</SwiperSlide>}
      </Swiper>
      {arrows && (
        <>
          {/* در RTL فلش سمت راست به آیتم‌های بعدی و فلش سمت چپ به آیتم‌های قبلی می‌رود. */}
          <button type="button" aria-label="بعدی" onClick={() => api.current?.slideNext()} className={`${btn} start-1`}><span aria-hidden dir="ltr">›</span></button>
          <button type="button" aria-label="قبلی" onClick={() => api.current?.slidePrev()} className={`${btn} end-1`}><span aria-hidden dir="ltr">‹</span></button>
        </>
      )}
    </div>
  )
}
