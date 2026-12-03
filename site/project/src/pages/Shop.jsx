import { useEffect, useMemo, useState } from 'react'
import { Container } from '../components/ui/index.jsx'
import ShopCard from '../components/shop/ShopCard.jsx'
import { useRouter, useSearchParams, Link } from '../router.jsx'
import { categoryPath } from '../data/categories.js'
import { useData } from '../context/DataContext.jsx'
import { toFa, faNum, normalizeFa, startPrice, searchKeys } from '../utils/format.js'
import { assetUrl } from '../api/client.js'
import ShopServer from './ShopServer.jsx'

// «پرفروش‌ترین»: بر اساس تعداد فروش واقعی (سفارش‌های لغوشده حساب نمی‌شوند)؛ در تساوی، جدیدتر جلوتر.
const sorts = [['new', 'جدیدترین'], ['cheap', 'ارزان ترین'], ['exp', 'گران ترین'], ['best', 'پرفروش ترین']]

const SideTitle = ({ children }) => <h2 className="mb-3 border-s-4 border-ink ps-2 text-[14px] font-semibold">{children}</h2>

function ShopLocal({ category, title, parent }) {
  const { products, categories, findCategory, brandList: brandInfo } = useData()
  const { path, navigate } = useRouter()
  const sp = useSearchParams()
  const q = sp.get('q') || ''
  const brand = sp.get('brand') || ''
  const hideOut = sp.get('stock') === '1'
  const sale = sp.get('sale') === '1'
  const sort = sp.get('sort') || 'new'
  const [fOpen, setFOpen] = useState(false)
  const [shown, setShown] = useState(16)

  // دستهٔ اصلی شامل محصولات زیردسته‌هایش هم می‌شود
  const cat = category ? findCategory(category) : null
  const slugs = useMemo(() => (category ? new Set([category, ...(cat?.children || []).map((c) => c.slug)]) : null), [category, cat])
  const base = useMemo(() => products.filter((p) => !slugs || slugs.has(p.category)), [products, slugs])
  const bounds = useMemo(() => {
    const v = base.map((p) => startPrice(p))
    if (!v.length) return [0, 0]
    return [Math.floor(Math.min(...v) / 1000) * 1000, Math.ceil(Math.max(...v) / 1000) * 1000]
  }, [base])
  const [range, setRange] = useState(bounds)
  useEffect(() => setRange(bounds), [bounds])

  const set = (k, v) => { const n = new URLSearchParams(sp); v ? n.set(k, v) : n.delete(k); const s = n.toString(); navigate(path + (s ? `?${s}` : ''), { replace: true }) }
  const brandList = useMemo(() => [...new Set(base.map((p) => p.brand))].sort(), [base])
  const priceActive = range[0] > bounds[0] || range[1] < bounds[1]
  const anyFilter = !!(q || brand || hideOut || sale || priceActive)

  const list = useMemo(() => {
    // جستجو: یکسان‌سازی «ی/ک»، ارقام فارسی/عربی و نیم‌فاصله؛ همهٔ کلمه‌ها باید در نام/برند/کد محصول باشند
    const words = normalizeFa(q).split(' ').filter(Boolean)
    let r = base.filter((p) => {
      const hay = searchKeys(p).all
      const sp = startPrice(p)
      return words.every((w) => hay.includes(w)) && (!brand || p.brand === brand) && (!hideOut || p.inStock) && (!sale || p.oldPrice) && sp >= range[0] && sp <= range[1]
    })
    if (sort === 'cheap') r = [...r].sort((a, b) => startPrice(a) - startPrice(b))
    if (sort === 'exp') r = [...r].sort((a, b) => startPrice(b) - startPrice(a))
    if (sort === 'best') r = [...r].sort((a, b) => (b.sold || 0) - (a.sold || 0) || b.id - a.id)
    return r
  }, [base, q, brand, hideOut, sale, range, sort])

  useEffect(() => setShown(16), [q, brand, hideOut, sale, sort, range, category])
  const crumbs = [['خانه', '/'], ['فروشگاه', '/shop/'], ...(parent ? [[parent.name, categoryPath(parent.slug)]] : []), ...(cat ? [[title || cat.name]] : [])]
  const clear = () => { setRange(bounds); navigate(path, { replace: true }) }

  const pct = (v) => ((v - bounds[0]) / Math.max(1, bounds[1] - bounds[0])) * 100
  const box = 'rounded-md bg-snow px-3 py-2 text-[12px] text-graphite'

  const filters = (
    <div className="space-y-5 text-[13px]">
      <div>
        <label htmlFor="q" className="sr-only">جستجو</label>
        <input id="q" defaultValue={q} key={q} placeholder="جستجو نام یا برند"
          onKeyDown={(e) => e.key === 'Enter' && set('q', e.currentTarget.value.trim())}
          onBlur={(e) => e.currentTarget.value.trim() !== q && set('q', e.currentTarget.value.trim())}
          className="h-9 w-full rounded-md border border-silver bg-white px-3 text-[13px] focus:border-primary" />
      </div>
      <nav aria-label="دسته‌بندی">
        <SideTitle>دسته‌بندی</SideTitle>
        <ul className="max-h-52 space-y-1 overflow-y-auto pe-1">
          {categories.map((c) => (
            <li key={c.slug}>
              <Link to={categoryPath(c.slug)} aria-current={category === c.slug ? 'page' : undefined} className={`flex items-center gap-2 rounded-md border border-silver/50 px-3 py-2 hover:border-primary ${category === c.slug ? 'font-semibold text-primary' : ''}`}>
                <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-primary" />{c.name}
              </Link>
              {c.children?.map((x) => (
                <Link key={x.slug} to={categoryPath(c.slug, x.slug)} aria-current={category === x.slug ? 'page' : undefined} className={`mt-1 flex items-center gap-2 rounded-md px-3 py-1.5 ps-7 text-[12px] hover:text-primary ${category === x.slug ? 'font-semibold text-primary' : 'text-subtle'}`}>{x.name}</Link>
              ))}
            </li>
          ))}
        </ul>
      </nav>
      <div>
        <SideTitle>قیمت</SideTitle>
        <div className="mb-3 flex items-center justify-between gap-2">
          <span className={box}>از {faNum(range[0])} تومان</span>
          <span className={box}>تا {faNum(range[1])} تومان</span>
        </div>
        <div className="range-dual" dir="rtl">
          <div className="rail" />
          <div className="track" style={{ insetInlineStart: `${pct(range[0])}%`, width: `${pct(range[1]) - pct(range[0])}%` }} />
          <input type="range" aria-label="حداقل قیمت" min={bounds[0]} max={bounds[1]} step="1000" value={range[0]} onChange={(e) => setRange([Math.min(+e.target.value, range[1]), range[1]])} />
          <input type="range" aria-label="حداکثر قیمت" min={bounds[0]} max={bounds[1]} step="1000" value={range[1]} onChange={(e) => setRange([range[0], Math.max(+e.target.value, range[0])])} />
        </div>
      </div>
      <div>
        <SideTitle>برند</SideTitle>
        <ul className="max-h-48 space-y-1 overflow-y-auto pe-1">
          {brandList.map((b) => (
            <li key={b}>
              <button type="button" aria-pressed={brand === b} onClick={() => set('brand', brand === b ? '' : b)} dir="ltr"
                className={`flex w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-[13px] transition-colors duration-200 ${brand === b ? 'border-primary bg-primary/5 text-primary' : 'border-silver/50 hover:border-primary'}`}>{(() => { const lg = brandInfo.find((x) => x.name === b)?.logo; return lg ? <img src={assetUrl(lg)} alt="" loading="lazy" className="h-7 w-7 shrink-0 rounded-sm object-contain" /> : <span className="h-7 w-7 shrink-0" aria-hidden /> })()}<span className="min-w-0 truncate">{b}</span></button>
            </li>
          ))}
        </ul>
      </div>
      <div className="space-y-2 border-t border-silver/60 pt-4">
        {[['stock', 'عدم نمایش ناموجود', hideOut], ['sale', 'فقط کالاهای تخفیف‌دار', sale]].map(([k, label, on]) => (
          <div key={k} className="flex items-center justify-between rounded-md border border-silver/50 px-3 py-2">
            <span id={`sw-${k}`}>{label}</span>
            <button type="button" role="switch" aria-checked={on} aria-labelledby={`sw-${k}`} onClick={() => set(k, on ? '' : '1')}
              className={`relative h-5 w-9 rounded-full transition-colors duration-200 ${on ? 'bg-primary' : 'bg-silver'}`}>
              <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all duration-200 ${on ? 'start-0.5' : 'start-[18px]'}`} />
            </button>
          </div>
        ))}
        <button type="button" onClick={clear} disabled={!anyFilter} className="h-10 w-full rounded-md bg-silver/60 text-[13px] font-medium text-graphite transition-colors duration-200 enabled:bg-primary enabled:text-white enabled:hover:bg-primary-dark disabled:cursor-not-allowed">پاک کردن فیلترها</button>
      </div>
    </div>
  )

  return (
    <>
      <Container>
        <nav aria-label="مسیر" className="py-4 text-[13px]">
          <ol className="flex flex-wrap items-center gap-1.5">
            {crumbs.map(([l, to], i) => <li key={l} className="flex items-center gap-1.5">{i > 0 && <span aria-hidden className="text-subtle">/</span>}{to ? <Link to={to} className="text-primary hover:underline">{l}</Link> : <span className="text-ink">{l}</span>}</li>)}
          </ol>
        </nav>
        <div className="grid gap-6 pb-4 lg:grid-cols-[290px_1fr]">
          <div className="lg:hidden">
            <button type="button" aria-expanded={fOpen} aria-controls="filters" onClick={() => setFOpen(!fOpen)} className="flex h-11 w-full items-center justify-between rounded-lg bg-white px-4 text-[13px] font-medium shadow-raised">فیلترها<span aria-hidden className={`transition-transform duration-200 ${fOpen ? 'rotate-180' : ''}`}>⌄</span></button>
          </div>
          <aside id="filters" aria-label="فیلترها" className={`${fOpen ? 'block' : 'hidden'} h-fit rounded-xl bg-white p-4 shadow-raised lg:block`}>{filters}</aside>
          <div>
            <div role="tablist" aria-label="مرتب‌سازی" className="no-scrollbar mb-4 flex justify-end gap-3 overflow-x-auto">
              {sorts.map(([k, l]) => (
                <button key={k} type="button" role="tab" aria-selected={sort === k} onClick={() => set('sort', k === 'new' ? '' : k)}
                  className={`shrink-0 border-b-2 px-3 py-1.5 text-[13px] transition-colors duration-200 ${sort === k ? 'border-primary font-semibold text-primary' : 'border-primary/30 text-graphite hover:border-primary'}`}>{l}</button>
              ))}
            </div>
            <h1 className="mb-1 text-center text-[16px] font-medium">{title || (q ? `نتایج جستجو برای «${q}»` : 'همه محصولات')}</h1>
            <p role="status" className="mb-4 text-center text-[12px] text-subtle">{toFa(list.length)} محصول</p>
            {list.length ? (
              <div className="grid grid-cols-2 gap-[10px] md:grid-cols-3 xl:grid-cols-4">{list.slice(0, shown).map((p) => <ShopCard key={p.id} p={p} />)}</div>
            ) : <p className="rounded-xl bg-snow p-8 text-center text-muted">محصولی با این مشخصات پیدا نشد.</p>}
            {list.length > shown ? (
              <div className="mt-6 text-center"><button type="button" onClick={() => setShown(shown + 16)} className="h-10 rounded-md bg-primary px-6 text-[13px] font-medium text-white transition-colors duration-200 hover:bg-primary-dark">نمایش محصولات بیشتر</button></div>
            ) : list.length > 0 && <p className="mt-6 text-center text-[13px] text-subtle">محصول بیشتری وجود ندارد</p>}
          </div>
        </div>
      </Container>
    </>
  )
}

// با سرور: جست‌وجو/فیلتر/صفحه‌بندی سمت سرور. بدون سرور (نسخهٔ نمایشی): همان منطق محلی.
export default function Shop(props) {
  const { online } = useData()
  return online ? <ShopServer {...props} /> : <ShopLocal {...props} />
}
