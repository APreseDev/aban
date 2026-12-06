import { useEffect, useRef, useState } from 'react'

/**
 * نمایان‌شدن نرم محتوا هنگام ورود به دید.
 * props: as (تگ خروجی)، delay (میلی‌ثانیه، برای پله‌ای‌شدن)، y (مقدار جابه‌جایی اولیه)، className، بقیه به خود تگ می‌رسد.
 */
export default function Reveal({
  as: Tag = 'div',
  delay = 0,
  y = 24,
  className = '',
  children,
  ...rest
}) {
  const ref = useRef(null)
  const [shown, setShown] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (typeof IntersectionObserver === 'undefined') {
      setShown(true)
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setShown(true)
          io.disconnect()
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  return (
    <Tag
      ref={ref}
      className={`anim-reveal${shown ? ' is-in' : ''}${className ? ` ${className}` : ''}`}
      style={{ '--reveal-delay': `${delay}ms`, '--reveal-y': `${y}px` }}
      {...rest}
    >
      {children}
    </Tag>
  )
}
