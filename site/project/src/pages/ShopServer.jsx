import { useEffect, useRef, useState } from 'react'
import { Container } from '../components/ui/index.jsx'
import ShopCard from '../components/shop/ShopCard.jsx'
import { useRouter, useSearchParams, Link } from '../router.jsx'
import { categoryPath } from '../data/categories.js'
import { useData } from '../context/DataContext.jsx'
import { toFa, faNum } from '../utils/format.js'
import { api } from '../api/client.js'

// فروشگاه با جست‌وجو، فیلتر و صفحه‌بندی سمت سرور: فقط یک صفحه (۲۴ کالا) به مرورگر می‌رسد، پس با ده‌ها هزار محصول هم سریع می‌ماند.
// فیلتر مشخصات فنی (قطر، فشار، ظرفیت…) از فِست‌های سرور ساخته می‌شود و فقط شامل مشخصه‌های واقعاً موجود در همین نتایج است.
const LIMIT = 24
const sorts = [['', 'مرتبط/جدیدترین'], ['cheap', 'ارزان ترین'], ['exp', 'گران ترین'], ['best', 'پرفروش ترین']]
const SideTitle = ({ children }) => <h2 className="mb-3 border-s-4 border-ink ps-2 text-[14px] font-semibold">{children}</h2>
const parseSpecs = (raw) => { try { const a = JSON.parse(raw || '[]'); return Array.isArray(a) ? a.filter((x) => Array.isArray(x) && x.length === 2) : [] } catch { return [] } }

export default function ShopServer({ category, title, parent }) {
  const { categories, findCategory } = useData()
  const { path, navigate } = useRouter()
  const sp = useSearchParams()
  const q = sp.get('q') || '', brand = sp.get('brand') || '', sort = sp.get('sort') || ''
  const hideOut = sp.get('stock') === '1', sale = sp.get('sale') === '1'
  const min = sp.get('min') || '', max = sp.get('max') || ''
  const specsRaw = sp.get('specs') || ''
  const specs = parseSpecs(specsRaw)
  const page = Math.max(1, parseInt(sp.get('page'), 10) || 1)
  const [fOpen, setFOpen] = useState(false)
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(true)
  const cat = category ? findCategory(category) : null

  const set = (patch, { keepPage = false } = {}) => {
    const n = new URLSearchParams(sp)
    for (const [k, v] of Object.entries(patch)) (v ? n.set(k, v) : n.delete(k))
    if (!keepPage) n.delete('page')
    const s = n.toString(); navigate(path + (s ? `?${s}` : ''), { replace: true })
  }

  const key = [category || '', q, brand, sort, hideOut, sale, min, max, specsRaw, page].join('\u0001')
  const reqId = useRef(0)
  useEffect(() => {
    const my = ++reqId.current
    setLoading(true); setErr('')
    const p = new URLSearchParams({ limit: String(LIMIT), page: String(page), facets: '1', fields: 'lite' })
    if (category) p.set('category', category)
    if (q) p.set('q', q)
    if (brand) p.set('brand', brand)
    if (sort) p.set('sort', sort)
    if (hideOut) p.set('stock', '1')
    if (sale) p.set('sale', '1')
    if (/^\d+$/.test(min)) p.set('min', min)
    if (/^\d+$/.test(max)) p.set('max', max)
    if (specs.length) p.set('specs', JSON.stringify(specs))
    api(`/api/products?${p}`, { timeout: 20000 }).then((r) => { if (my === reqId.current) { setData(r); setLoading(false) } }).catch((e) => { if (my === reqId.current) { setErr(e.message); setLoading(false) } })
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (data && page > 1) window.scrollTo({ top: 0 }) }, [page]) // eslint-disable-line react-hooks/exhaustive-deps

  const fx = data?.facets
  const selected = (k, v) => specs.some(([a, b]) => a === k && b === v)
  const toggleSpec = (k, v) => set({ specs: (selected(k, v) ? specs.filter(([a, b]) => !(a === k && b === v)) : [...specs, [k, v]]).length ? JSON.stringify(selected(k, v) ? specs.filter(([a, b]) => !(a === k && b === v)) : [...specs, [k, v]]) : '' })
  const anyFilter = !!(q || brand || hideOut || sale || min || max || specs.length)
  const crumbs = [['خانه', '/'], ['فروشگاه', '/shop/'], ...(parent ? [[parent.name, categoryPath(parent.slug)]] : []), ...(cat ? [[title || cat.name]] : [])]
  const pages = data?.pages || 0

  const filters = (
    <div className="space-y-5 text-[13px]">
      <div>
        <label htmlFor="q" className="sr-only">جستجو</label>
        <input id="q" defaultValue={q} key={q} placeholder="جستجو نام، برند یا کد" onKeyDown={(e) => e.key === 'Enter' && set({ q: e.currentTarget.value.trim() })} onBlur={(e) => e.currentTarget.value.trim() !== q && set({ q: e.currentTarget.value.trim() })} className="h-9 w-full rounded-md border border-silver bg-white px-3 text-[13px] focus:border-primary" />
      </div>
      <nav aria-label="دسته‌بندی">
        <SideTitle>دسته‌بندی</SideTitle>
        <ul className="max-h-52 space-y-1 overflow-y-auto pe-1">
          {categories.map((c) => (
            <li key={c.slug}>
              <Link to={categoryPath(c.slug)} aria-current={category === c.slug ? 'page' : undefined} className={`flex items-center gap-2 rounded-md border border-silver/50 px-3 py-2 hover:border-primary ${category === c.slug ? 'font-semibold text-primary' : ''}`}><span aria-hidden className="h-1.5 w-1.5 rounded-full bg-primary" />{c.name}</Link>
              {c.children?.map((x) => <Link key={x.slug} to={categoryPath(c.slug, x.slug)} aria-current={category === x.slug ? 'page' : undefined} className={`mt-1 flex items-center gap-2 rounded-md px-3 py-1.5 ps-7 text-[12px] hover:text-primary ${category === x.slug ? 'font-semibold text-primary' : 'text-subtle'}`}>{x.name}</Link>)}
            </li>
          ))}
        </ul>
      </nav>
      <div>
        <SideTitle>قیمت (تومان)</SideTitle>
        <div className="flex items-center gap-2">
          <input aria-label="حداقل قیمت" inputMode="numeric" dir="ltr" placeholder={fx ? String(fx.price.min) : 'از'} defaultValue={min} key={`mn${min}`} onBlur={(e) => { const v = e.currentTarget.value.replace(/\D/g, ''); v !== min && set({ min: v }) }} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} className="h-9 w-full rounded-md border border-silver px-2 text-[12px]" />
          <span aria-hidden>–</span>
          <input aria-label="حداکثر قیمت" inputMode="numeric" dir="ltr" placeholder={fx ? String(fx.price.max) : 'تا'} defaultValue={max} key={`mx${max}`} onBlur={(e) => { const v = e.currentTarget.value.replace(/\D/g, ''); v !== max && set({ max: v }) }} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} className="h-9 w-full rounded-md border border-silver px-2 text-[12px]" />
        </div>
      </div>
      {fx?.brands.length > 0 && (
        <div>
          <SideTitle>برند</SideTitle>
          <ul className="max-h-48 space-y-1 overflow-y-auto pe-1">
            {fx.brands.map((b) => (
              <li key={b.name}><button type="button" aria-pressed={brand === b.name} onClick={() => set({ brand: brand === b.name ? '' : b.name })} className={`flex w-full items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-[13px] ${brand === b.name ? 'border-primary bg-primary/5 text-primary' : 'border-silver/50 hover:border-primary'}`}><span dir="ltr" className="min-w-0 truncate">{b.name}</span><span className="text-[11px] text-subtle">{toFa(b.count)}</span></button></li>
            ))}
          </ul>
        </div>
      )}
      {fx?.specs.map((g) => (
        <fieldset key={g.key}>
          <legend className="mb-2 border-s-4 border-ink ps-2 text-[14px] font-semibold">{g.key}</legend>
          <ul className="max-h-40 space-y-1 overflow-y-auto pe-1">
            {g.values.map((x) => (
              <li key={x.value}><label className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-1.5 py-1 hover:bg-snow"><span className="flex items-center gap-2"><input type="checkbox" checked={selected(g.key, x.value)} onChange={() => toggleSpec(g.key, x.value)} />{x.value}</span><span className="text-[11px] text-subtle">{toFa(x.n)}</span></label></li>
            ))}
          </ul>
        </fieldset>
      ))}
      <div className="space-y-2 border-t border-silver/60 pt-4">
        {[['stock', 'عدم نمایش ناموجود', hideOut], ['sale', 'فقط کالاهای تخفیف‌دار', sale]].map(([k, label, on]) => (
          <div key={k} className="flex items-center justify-between rounded-md border border-silver/50 px-3 py-2">
            <span id={`sw-${k}`}>{label}</span>
            <button type="button" role="switch" aria-checked={on} aria-labelledby={`sw-${k}`} onClick={() => set({ [k]: on ? '' : '1' })} className={`relative h-5 w-9 rounded-full transition-colors duration-200 ${on ? 'bg-primary' : 'bg-silver'}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all duration-200 ${on ? 'start-0.5' : 'start-[18px]'}`} /></button>
          </div>
        ))}
        <button type="button" onClick={() => navigate(path, { replace: true })} disabled={!anyFilter} className="h-10 w-full rounded-md bg-silver/60 text-[13px] font-medium text-graphite transition-colors duration-200 enabled:bg-primary enabled:text-white enabled:hover:bg-primary-dark disabled:cursor-not-allowed">پاک کردن فیلترها</button>
      </div>
    </div>
  )

  const pageBtn = (n, label, disabled) => <button type="button" disabled={disabled} onClick={() => set({ page: n > 1 ? String(n) : '' }, { keepPage: true })} className="h-9 min-w-9 rounded-md border border-silver bg-white px-3 text-[13px] enabled:hover:border-primary disabled:opacity-40">{label}</button>
  const nums = []
  for (let n = Math.max(1, page - 2); n <= Math.min(pages, page + 2); n++) nums.push(n)

  return (
    <Container>
      <nav aria-label="مسیر" className="py-4 text-[13px]"><ol className="flex flex-wrap items-center gap-1.5">{crumbs.map(([l, to], i) => <li key={l} className="flex items-center gap-1.5">{i > 0 && <span aria-hidden className="text-subtle">/</span>}{to ? <Link to={to} className="text-primary hover:underline">{l}</Link> : <span className="text-ink">{l}</span>}</li>)}</ol></nav>
      <div className="grid gap-6 pb-4 lg:grid-cols-[290px_1fr]">
        <div className="lg:hidden"><button type="button" aria-expanded={fOpen} aria-controls="filters" onClick={() => setFOpen(!fOpen)} className="flex h-11 w-full items-center justify-between rounded-lg bg-white px-4 text-[13px] font-medium shadow-raised">فیلترها{anyFilter ? ' (فعال)' : ''}<span aria-hidden className={`transition-transform duration-200 ${fOpen ? 'rotate-180' : ''}`}>⌄</span></button></div>
        <aside id="filters" aria-label="فیلترها" className={`${fOpen ? 'block' : 'hidden'} h-fit rounded-xl bg-white p-4 shadow-raised lg:block`}>{filters}</aside>
        <div>
          <div role="tablist" aria-label="مرتب‌سازی" className="no-scrollbar mb-4 flex justify-end gap-3 overflow-x-auto">
            {sorts.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={sort === k} onClick={() => set({ sort: k })} className={`shrink-0 border-b-2 px-3 py-1.5 text-[13px] transition-colors duration-200 ${sort === k ? 'border-primary font-semibold text-primary' : 'border-primary/30 text-graphite hover:border-primary'}`}>{l}</button>)}
          </div>
          <h1 className="mb-1 text-center text-[16px] font-medium">{title || (q ? `نتایج جستجو برای «${q}»` : 'همه محصولات')}</h1>
          <p role="status" className="mb-4 text-center text-[12px] text-subtle">{loading ? 'در حال جست‌وجو…' : data ? `${faNum(data.total)} محصول` : ''}{data?.fuzzy && !loading ? ' — نتیجهٔ دقیقی پیدا نشد؛ نزدیک‌ترین‌ها نمایش داده می‌شود.' : ''}</p>
          {err && <p role="alert" className="rounded-xl bg-snow p-6 text-center text-primary">{err} <button type="button" className="underline" onClick={() => set({}, { keepPage: true })}>تلاش مجدد</button></p>}
          {data && !err && (data.items.length
            ? <div className={`grid grid-cols-2 gap-[10px] transition-opacity md:grid-cols-3 xl:grid-cols-4 ${loading ? 'opacity-50' : ''}`}>{data.items.map((p) => <ShopCard key={p.id} p={p} />)}</div>
            : <p className="rounded-xl bg-snow p-8 text-center text-muted">محصولی با این مشخصات پیدا نشد.</p>)}
          {pages > 1 && (
            <nav aria-label="صفحه‌بندی" className="mt-6 flex flex-wrap items-center justify-center gap-1.5">
              {pageBtn(page - 1, 'قبلی', page <= 1)}
              {nums[0] > 1 && <>{pageBtn(1, toFa(1))}<span aria-hidden>…</span></>}
              {nums.map((n) => <button key={n} type="button" aria-current={n === page ? 'page' : undefined} onClick={() => set({ page: n > 1 ? String(n) : '' }, { keepPage: true })} className={`h-9 min-w-9 rounded-md border px-3 text-[13px] ${n === page ? 'border-primary bg-primary text-white' : 'border-silver bg-white hover:border-primary'}`}>{toFa(n)}</button>)}
              {nums[nums.length - 1] < pages && <><span aria-hidden>…</span>{pageBtn(pages, toFa(pages))}</>}
              {pageBtn(page + 1, 'بعدی', page >= pages)}
            </nav>
          )}
        </div>
      </div>
    </Container>
  )
}
