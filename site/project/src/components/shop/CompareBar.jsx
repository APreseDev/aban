import { Link, useRouter } from '../../router.jsx'
import { useCompare } from '../../context/CompareContext.jsx'
import { toFa } from '../../utils/format.js'

// نوار شناور مقایسه؛ فقط وقتی حداقل یک کالا انتخاب شده و در صفحهٔ مقایسه نیستیم.
export default function CompareBar() {
  const { ids, clear, msg } = useCompare()
  const { path } = useRouter()
  if (!ids.length || path.startsWith('/compare')) return null
  return (
    <div role="region" aria-label="مقایسه" className="fixed inset-x-3 bottom-16 z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl bg-ink px-4 py-2.5 text-[13px] text-white shadow-raised md:bottom-4">
      <span>{toFa(ids.length)} کالا برای مقایسه{msg && <span role="status" className="block text-[11px] text-gold">{msg}</span>}</span>
      <span className="flex items-center gap-3">
        <button type="button" onClick={clear} className="text-[12px] opacity-80 hover:opacity-100">پاک کردن</button>
        {ids.length >= 2 ? <Link to="/compare/" className="rounded-md bg-primary px-3 py-1.5 font-medium">مقایسه</Link> : <span className="text-[11px] opacity-70">یک کالای دیگر انتخاب کنید</span>}
      </span>
    </div>
  )
}
