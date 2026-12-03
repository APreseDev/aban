import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useRouter } from '../../router.jsx'
import { Container } from '../ui/index.jsx'
import { categoryPath } from '../../data/categories.js'
import { useData } from '../../context/DataContext.jsx'
import { useCart } from '../../context/CartContext.jsx'
import { assetUrl } from '../../api/client.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { useWishlist } from '../../context/WishlistContext.jsx'
import { toFa, faDigits, normalizeFa, searchKeys } from '../../utils/format.js'
import { api } from '../../api/client.js'

export function Logo({ light }) {
  const { site } = useData()
  return (
    <Link to="/" aria-label={`${site.name} - صفحه اصلی`} className={`text-[26px] font-bold tracking-tight ${light ? 'text-white' : 'text-primary'}`}>
      {site.logo ? <img src={assetUrl(site.logo)} alt={site.name} className="h-10 w-auto max-w-[160px] object-contain" /> : (
        <span className="inline-flex items-center gap-2"><img src="/logo.png" alt="" aria-hidden className={`h-9 w-auto ${light ? 'invert' : ''}`} />{site.name}</span>
      )}
    </Link>
  )
}

const Icon = ({ d, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>
)
const icons = {
  truck: <><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7z" /><circle cx="7" cy="17.5" r="1.6" /><circle cx="17" cy="17.5" r="1.6" /></>,
  card: <><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M3 10h18" /></>,
  phone: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" />,
  cart: <><path d="M3 4h2l2.4 10.2a1 1 0 0 0 1 .8h8.8a1 1 0 0 0 1-.8L20 8H6.2" /><circle cx="9" cy="19" r="1.4" /><circle cx="17" cy="19" r="1.4" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
  pin: <><path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.800 7 11 7 11z" /><circle cx="12" cy="10" r="2.5" /></>,
  headset: <><path d="M4 14v-2a8 8 0 0 1 16 0v2" /><rect x="3" y="14" width="4" height="6" rx="1.5" /><rect x="17" y="14" width="4" height="6" rx="1.5" /></>,
  shield: <><path d="M12 3 5 6v6c0 4.500 3 7.500 7 9 4-1.500 7-4.500 7-9V6z" /><path d="m9 12 2 2 4-4" /></>,
  login: <><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" /><path d="M10 8 6 12l4 4M6 12h10" /></>,
}
export { Icon, icons }

const navLinks = [['خانه', '/'], ['فروشگاه', '/shop/'], ['درباره ما', '/about-us/'], ['تماس با ما', '/contact/'], ['پیگیری سفارشات', '/track-order/'], ['فروشگاه حضوری', '/contact/#store']]

export default function Header() {
  const { path, navigate } = useRouter()
  const { count } = useCart()
  const { user } = useAuth()
  const { categories, notice, products, site, online } = useData()
  const { ids: wishIds } = useWishlist()
  const [focusId, setFocusId] = useState(null)
  const [drawer, setDrawer] = useState(false)
  const [cats, setCats] = useState(false)
  const [q, setQ] = useState('')
  const catRef = useRef(null)

  useEffect(() => { setDrawer(false); setCats(false) }, [path])
  useEffect(() => {
    if (!cats) return
    const off = (e) => { if (!catRef.current?.contains(e.target)) setCats(false) }
    const esc = (e) => e.key === 'Escape' && setCats(false)
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc) }
  }, [cats])

  const submit = (e) => { e.preventDefault(); navigate(q.trim() ? `/shop/?q=${encodeURIComponent(q.trim())}` : '/shop/') }
  // «فروشگاه حضوری» به همان صفحهٔ تماس می‌رود (بخش نشانی)؛ فقط «تماس با ما» فعال علامت می‌خورد.
  const active = (to) => (to === '/' ? path === '/' : !to.includes('#') && path.startsWith(to))
  // پیشنهاد لحظه‌ای: با تأخیر ۱۵۰ms (نه با هر کلید) و بدون نرمال‌سازی دوبارهٔ هزاران محصول
  const [dq, setDq] = useState('')
  useEffect(() => { const id = setTimeout(() => setDq(q), 150); return () => clearTimeout(id) }, [q])
  // وقتی سرور در دسترس است پیشنهاد از سرور می‌آید (نرمال‌سازی فارسی + تحمل غلط املایی روی کل کاتالوگ)
  const [remote, setRemote] = useState({ products: [], categories: [], brands: [], fuzzy: false })
  useEffect(() => {
    if (!online || normalizeFa(dq).length < 2) { setRemote({ products: [], categories: [], brands: [], fuzzy: false }); return }
    let off = false
    api(`/api/search/suggest?q=${encodeURIComponent(dq)}`).then((r) => { if (!off) setRemote({ fuzzy: false, ...r }) }).catch(() => { if (!off) setRemote({ products: [], categories: [], brands: [], fuzzy: false }) })
    return () => { off = true }
  }, [dq, online])
  const local = useMemo(() => {
    const t = normalizeFa(dq)
    if (online || t.length < 2) return []
    const out = []
    for (const p of products) { if (searchKeys(p).head.includes(t)) { out.push(p); if (out.length === 6) break } }
    return out
  }, [dq, products, online])
  const sugg = online ? remote.products.map((p) => ({ ...p, id: p.slug })) : local

  const search = (id) => (
    <form onSubmit={(e) => { setFocusId(null); submit(e) }} role="search" className="relative w-full"
      onFocus={() => setFocusId(id)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFocusId(null) }}
      onKeyDown={(e) => e.key === 'Escape' && setFocusId(null)}>
      <label className="sr-only" htmlFor={id}>جستجو</label>
      <input id={id} value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجو در محصولات..." autoComplete="off"
        className="h-10 w-full rounded-lg border border-transparent bg-snow ps-10 pe-4 text-[13px] text-ink placeholder:text-subtle focus:border-primary focus:bg-white" />
      <button type="submit" aria-label="جستجو" className="absolute start-2 top-1/2 -translate-y-1/2 text-primary"><Icon d={icons.search} size={20} /></button>
      {focusId === id && (sugg.length > 0 || (online && (remote.categories.length > 0 || remote.brands.length > 0))) && (
        <ul aria-label="پیشنهاد محصولات" className="absolute inset-x-0 top-11 z-50 overflow-hidden rounded-lg border border-silver/60 bg-white shadow-raised">
          {online && remote.fuzzy && <li className="px-3 pt-2 text-[11px] text-subtle">منظور شما این بود؟</li>}
          {online && remote.categories.map((c) => <li key={`c-${c.slug}`}><Link to={c.parent ? `/product-category/${c.parent}/${c.slug}/` : `/product-category/${c.slug}/`} onClick={() => setFocusId(null)} className="block px-3 py-2 text-[12px] text-primary hover:bg-snow">دسته: {c.name}</Link></li>)}
          {online && remote.brands.map((b) => <li key={`b-${b}`}><Link to={`/shop/?brand=${encodeURIComponent(b)}`} onClick={() => setFocusId(null)} className="block px-3 py-2 text-[12px] text-primary hover:bg-snow">برند: {b}</Link></li>)}
          {sugg.map((p) => (
            <li key={p.id}><Link to={`/product/${p.slug}/`} onClick={() => setFocusId(null)} className="flex items-center justify-between gap-3 px-3 py-2 text-[13px] hover:bg-snow hover:text-primary"><span className="line-clamp-1">{p.name}</span><span className="shrink-0 text-[11px] text-subtle" dir="ltr">{p.brand}</span></Link></li>
          ))}
          <li><Link to={`/shop/?q=${encodeURIComponent(q.trim())}`} onClick={() => setFocusId(null)} className="block border-t border-silver/60 px-3 py-2 text-center text-[12px] text-primary hover:bg-snow">نمایش همهٔ نتایج</Link></li>
        </ul>
      )}
    </form>
  )

  return (
    <>
      {notice && <div className="bg-gold px-4 py-1 text-center text-[12px] font-medium text-ink">{notice}</div>}
      <div className="border-t-2 border-primary bg-charcoal text-white">
        <Container className="flex h-9 items-center justify-between text-[12px]">
          <div className="flex items-center gap-3">
            <Link to={user ? '/account/' : '/login/'} className="flex items-center gap-1.5 font-medium hover:text-gold"><Icon d={icons.login} />{user ? user.name.split(' ')[0] : 'حساب کاربری'}</Link>
            <span aria-hidden className="h-4 w-px bg-white/30" />
            <Link to="/wishlist/" className="flex items-center gap-1.5 font-medium hover:text-gold" aria-label={`علاقه‌مندی‌ها، ${toFa(wishIds.length)} کالا`}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.600-7 10-7 10z" /></svg>
              <span className="hidden sm:inline">علاقه‌مندی‌ها</span>{wishIds.length > 0 && <span className="grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[11px] leading-none">{toFa(wishIds.length)}</span>}
            </Link>
            <span aria-hidden className="h-4 w-px bg-white/30" />
            <Link to="/cart/" className="flex items-center gap-2 font-medium hover:text-gold" aria-label={`سبد خرید، ${toFa(count)} کالا`}>
              <Icon d={icons.cart} /> سبد خرید
              <span className="grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[11px] leading-none">{toFa(count)}</span>
            </Link>
          </div>
          <ul className="hidden items-center gap-5 md:flex">
            <li className="flex items-center gap-1.5"><Icon d={icons.shield} /> ضمانت اصالت کالا</li>
            <li className="flex items-center gap-1.5"><Icon d={icons.truck} /> ارسال سریع</li>
            {site.phones?.[0] ? <li><a href={`tel:${site.phones[0]}`} className="flex items-center gap-1.5 hover:text-gold"><Icon d={icons.headset} /> پشتیبانی تلفنی: <span dir="ltr">{faDigits(site.phones[0])}</span></a></li> : <li className="flex items-center gap-1.5"><Icon d={icons.headset} /> پشتیبانی تلفنی</li>}
          </ul>
        </Container>
      </div>

      <div className="sticky top-0 z-40 border-b border-silver/50 bg-white">
        <Container className="flex h-[68px] items-center gap-3 lg:gap-5">
          <button type="button" className="rounded-md p-2 lg:hidden" aria-label="باز کردن منو" aria-expanded={drawer} onClick={() => setDrawer(!drawer)}>
            <Icon d={icons.menu} size={22} />
          </button>
          <Logo />

          <div ref={catRef} className="relative hidden lg:block">
            <button type="button" aria-expanded={cats} aria-haspopup="true" onClick={() => setCats(!cats)}
              className="flex h-10 items-center gap-2 rounded-lg border border-silver bg-white px-3 text-[13px] font-semibold transition-colors duration-200 hover:border-primary">
              <Icon d={icons.menu} size={18} /> دسته بندی
            </button>
            {cats && (
              <div className="absolute start-0 top-12 z-50 w-72 rounded-lg border border-silver/60 bg-white p-2 shadow-raised">
                <ul>
                  {categories.map((c) => (
                    <li key={c.slug}>
                      <Link to={categoryPath(c.slug)} className="block rounded-md px-3 py-2 text-[13px] hover:bg-snow hover:text-primary">{c.name}</Link>
                      {c.children?.map((x) => <Link key={x.slug} to={categoryPath(c.slug, x.slug)} className="block rounded-md px-3 py-1.5 ps-6 text-[12px] text-subtle hover:bg-snow hover:text-primary">{x.name}</Link>)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="hidden max-w-[300px] flex-1 lg:block xl:max-w-[360px]">{search('hs')}</div>

          <nav aria-label="منوی اصلی" className="me-auto hidden lg:block">
            <ul className="flex items-center gap-1">
              {navLinks.map(([t, to]) => (
                <li key={t}>
                  <Link to={to} aria-current={active(to) ? 'page' : undefined}
                    className={`block whitespace-nowrap border-b-2 px-2.5 py-2 text-[13px] transition-colors duration-200 hover:text-primary ${active(to) ? 'border-primary font-semibold text-primary' : 'border-transparent'}`}>{t}</Link>
                </li>
              ))}
            </ul>
          </nav>
        </Container>

        <Container className="pb-3 lg:hidden">{search('hs2')}</Container>

        {drawer && (
          <nav aria-label="منوی موبایل" className="max-h-[70vh] overflow-y-auto border-t border-silver/50 bg-white lg:hidden">
            <Container className="py-2">
              <ul>
                {[...navLinks, [user ? 'حساب کاربری' : 'ورود / ثبت‌نام', user ? '/account/' : '/login/']].map(([t, to]) => <li key={t}><Link to={to} className="block rounded-md px-3 py-2.5 text-[14px] font-medium hover:text-primary">{t}</Link></li>)}
              </ul>
              <p className="mt-2 border-t border-silver/50 px-3 pt-3 text-[12px] text-subtle">دسته‌بندی‌ها</p>
              <ul>
                {categories.map((c) => <li key={c.slug}><Link to={categoryPath(c.slug)} className="block rounded-md px-3 py-2 text-[13px] hover:text-primary">{c.name}</Link></li>)}
              </ul>
            </Container>
          </nav>
        )}
      </div>
    </>
  )
}
