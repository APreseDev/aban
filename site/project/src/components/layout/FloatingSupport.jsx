import { useState } from 'react'
import { useData } from '../../context/DataContext.jsx'
import { useRouter } from '../../router.jsx'

// در صفحهٔ محصول (موبایل) نوار «افزودن به سبد» پایین صفحه است؛ دکمه را بالاتر می‌بریم تا روی آن نیفتد.
// کلیک: شماره کپی می‌شود و پیام موقت نشان داده می‌شود.
export default function FloatingSupport() {
  const { site } = useData()
  const { path } = useRouter()
  const [copied, setCopied] = useState(false)
  if (!site.phones?.[0]) return null
  const lift = path.startsWith('/product/') ? 'bottom-20 md:bottom-4' : 'bottom-4'
  const copy = async (e) => {
    e.preventDefault()
    const phone = site.phones[0]
    try { await navigator.clipboard.writeText(phone) } catch {
      const ta = document.createElement('textarea'); ta.value = phone; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove()
    }
    setCopied(true)
    window.clearTimeout(copy._t)
    copy._t = window.setTimeout(() => setCopied(false), 2200)
  }
  return (
    <button
      type="button"
      aria-label="کپی شماره پشتیبانی تلفنی"
      onClick={copy}
      className={`group fixed ${lift} end-4 z-30 flex flex-col items-start gap-2 print:hidden`}
    >
      <span className={`rounded-full px-3 py-1.5 text-[12px] shadow-raised transition-all duration-200 ${copied ? 'bg-green-600 text-white' : 'bg-white text-ink'}`}>
        {copied ? 'شماره تماس کپی شد ✓' : 'پشتیبانی تلفنی'}
      </span>
      <span className="grid h-14 w-14 place-items-center self-end rounded-full bg-primary-dark text-white shadow-raised transition-transform duration-200 group-hover:scale-105">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.15 12.81 19.79 19.79 0 0 1 1.08 4.16 2 2 0 0 1 3.06 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L7.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
        </svg>
      </span>
    </button>
  )
}
