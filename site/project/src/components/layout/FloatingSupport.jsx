import { useData } from '../../context/DataContext.jsx'
import { useRouter } from '../../router.jsx'

// در صفحهٔ محصول (موبایل) نوار «افزودن به سبد» پایین صفحه است؛ دکمه را بالاتر می‌بریم تا روی آن نیفتد.
export default function FloatingSupport() {
  const { site } = useData()
  const { path } = useRouter()
  if (!site.phones?.[0]) return null
  const lift = path.startsWith('/product/') ? 'bottom-20 md:bottom-4' : 'bottom-4'
  return (
    <a href={`tel:${site.phones[0]}`} aria-label="تماس با پشتیبانی تلفنی" className={`group fixed ${lift} end-4 z-30 flex flex-col items-start gap-2 print:hidden`}>
      <span className="rounded-full bg-white px-3 py-1 text-[12px] shadow-raised">پشتیبانی تلفنی</span>
      <span className="grid h-14 w-14 place-items-center self-end rounded-full bg-primary-dark text-white shadow-raised transition-transform duration-200 group-hover:scale-105">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" /></svg>
      </span>
    </a>
  )
}
