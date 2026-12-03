import { useEffect, useState } from 'react'
import { Container, PageTitle, Button } from '../components/ui/index.jsx'
import { Link } from '../router.jsx'
import { useCompare } from '../context/CompareContext.jsx'
import { api, assetUrl } from '../api/client.js'
import { formatPrice } from '../utils/format.js'

// جدول مقایسهٔ مشخصات: ردیف‌ها اجتماع عنوان مشخصه‌هاست؛ ردیفی که مقدارش بین کالاها فرق دارد پررنگ می‌شود.
export default function Compare() {
  const { ids, toggle, clear } = useCompare()
  const [items, setItems] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!ids.length) { setItems([]); return }
    let off = false
    api(`/api/products?ids=${ids.join(',')}`).then((r) => { if (!off) setItems(r.items) }).catch((e) => { if (!off) setErr(e.message) })
    return () => { off = true }
  }, [ids.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps
  const keys = items ? [...new Set(items.flatMap((p) => p.specs.map((s) => s[0])))] : []
  const val = (p, k) => p.specs.find((s) => s[0] === k)?.[1] ?? '—'
  return (
    <>
      <PageTitle>مقایسه محصولات</PageTitle>
      <Container className="pb-10">
        {err && <p role="alert" className="text-center text-primary">{err}</p>}
        {items && items.length < 2 && <div className="rounded-xl bg-snow p-8 text-center text-muted"><p>برای مقایسه حداقل دو کالا انتخاب کنید (دکمهٔ «مقایسه» روی کارت یا صفحهٔ محصول).</p><Button to="/shop/" className="mt-4">رفتن به فروشگاه</Button></div>}
        {items && items.length >= 2 && (
          <div className="overflow-x-auto rounded-xl bg-white shadow-raised">
            <table className="w-full min-w-[560px] text-[13px]">
              <caption className="sr-only">مقایسهٔ مشخصات محصولات</caption>
              <thead>
                <tr className="align-top">
                  <th scope="col" className="w-32 p-3 text-start font-normal text-subtle"><button type="button" onClick={clear} className="text-primary hover:underline">پاک کردن همه</button></th>
                  {items.map((p) => (
                    <th key={p.id} scope="col" className="p-3 text-start font-normal">
                      {p.image && <img src={assetUrl(p.image)} alt="" className="mb-2 h-24 w-24 rounded-md object-contain" />}
                      <Link to={`/product/${p.slug}/`} className="line-clamp-2 font-medium hover:text-primary">{p.name}</Link>
                      <button type="button" onClick={() => toggle(p.id)} className="mt-1 text-[11px] text-primary hover:underline">حذف</button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[['قیمت', (p) => formatPrice(p.price)], ['برند', (p) => p.brand || '—'], ['وضعیت', (p) => (p.inStock ? 'موجود' : 'ناموجود')]].map(([l, f]) => <tr key={l} className="border-t border-silver/60"><th scope="row" className="p-3 text-start font-normal text-subtle">{l}</th>{items.map((p) => <td key={p.id} className="p-3">{f(p)}</td>)}</tr>)}
                {keys.map((k) => {
                  const vals = items.map((p) => val(p, k)), diff = new Set(vals).size > 1
                  return <tr key={k} className={`border-t border-silver/60 ${diff ? 'bg-gold/10' : ''}`}><th scope="row" className="p-3 text-start font-normal text-subtle">{k}</th>{vals.map((x, i) => <td key={i} className={`p-3 ${diff ? 'font-medium' : ''}`}>{x}</td>)}</tr>
                })}
              </tbody>
            </table>
          </div>
        )}
        {items && items.length >= 2 && <p className="mt-2 text-[11px] text-subtle">ردیف‌های زردرنگ مشخصه‌هایی هستند که بین این کالاها فرق دارند.</p>}
      </Container>
    </>
  )
}
