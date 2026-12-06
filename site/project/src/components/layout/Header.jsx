import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useRouter, withBase } from '../../router.jsx'
import { Container } from '../ui/index.jsx'
import { categoryPath } from '../../data/categories.js'
import { useData } from '../../context/DataContext.jsx'
import { useCart } from '../../context/CartContext.jsx'
import { assetUrl } from '../../api/client.js'
import { telClick } from '../../utils/tel.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { useWishlist } from '../../context/WishlistContext.jsx'
import { toFa, faDigits, normalizeFa, searchKeys } from '../../utils/format.js'
import { api } from '../../api/client.js'
import { useTheme } from '../../context/ThemeContext.jsx'
import { useLang } from '../../i18n/index.jsx'

export function Logo({ light }) {
  const { site } = useData()
  return (
    <Link to="/" aria-label={`${site.name} - صفحه اصلی`} className={`text-[26px] font-bold tracking-tight ${light ? 'text-white' : 'text-primary'}`}>
      {site.logo ? <img src={assetUrl(site.logo)} alt={site.name} className="h-10 w-auto max-w-[160px] object-contain" /> : (
        <span className="inline-flex items-center gap-2"><img src={withBase('/logo.png')} alt="" aria-hidden className={`h-9 w-auto ${light ? 'invert' : ''}`} />{site.name}</span>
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
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  store: <><path d="M4 9h16l-1-4H5z" /><path d="M5 9v10h14V9" /><path d="M9 19v-5h6v5" /></>,
  telegram: <><path d="m22 2-7 20-4-9-9-4z" /><path d="M22 2 11 13" /></>,
  whatsapp: <><path d="M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 21l2.1-5.3A8.5 8.5 0 1 1 21 11.5z" /><path d="M8.6 8.4c.2-.5.5-.5.8-.5h.5c.2 0 .4.1.5.5l.6 1.4c.1.2 0 .4-.1.6l-.5.6c.5 1 1.3 1.8 2.3 2.3l.6-.5c.2-.1.4-.2.6-.1l1.4.6c.4.1.5.3.5.5v.5c0 .3 0 .6-.5.8-.1.5-1.5 1.3-2.7 1-3-.7-5.3-3-6-6-.3-1.2.5-2.6 1-2.7z" /></>,
}
export { Icon, icons }

// آیکون کوچک هر دسته در منوی کشویی هدر (خط‌بندی ساده، هم‌راستا با آیکون‌های سایت)
const catIcons = {
  faucets: <><path d="M6 8h7a3 3 0 0 1 3 3v3" /><path d="M3 8h3M18 14h3M9 5v6" /></>,
  heating: <path d="M12 3c3 4 5 6 5 9a5 5 0 0 1-10 0c0-1.5.8-2.8 2-4 .3 1.2 1 2 2 2.4C11 8 11 5.5 12 3z" />,
  sanitary: <path d="M12 3s6 6.2 6 10a6 6 0 0 1-12 0c0-3.8 6-10 6-10z" />,
  'pipes-fittings': <><path d="M4 8h6a2 2 0 0 1 2 2v4a2 2 0 0 0 2 2h6" /><path d="M4 5v6M20 13v6" /></>,
  'drip-irrigation': <><path d="M4 6h16M8 6v5M16 6v8" /><circle cx="8" cy="14" r="1.5" /><circle cx="16" cy="17" r="1.5" /></>,
  cleaning: <><path d="m12 3 1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8z" /><path d="M18 15l.9 2.1L21 18l-2.1.9L18 21l-.9-2.1L15 18l2.1-.9z" /></>,
  kitchen: <><path d="M8 3v8M6 3v5a2 2 0 0 0 4 0V3M8 11v10" /><path d="M17 3c-1.4 0-2.5 1.7-2.5 4S15.6 11 17 11h.5V3zM17.5 11v10" /></>,
  cooling: <><path d="M12 3v18M4.7 7.5l14.6 9M19.3 7.5l-14.6 9" /><path d="m9 5 3 2 3-2M9 19l3-2 3 2" /></>,
  tools: <path d="M14.5 6.5a4 4 0 0 0-5.2 5.2L4 17l3 3 5.3-5.3a4 4 0 0 0 5.2-5.2l-2.6 2.6-2-2z" />,
  'tiles-ceramics': <><rect x="4" y="4" width="7" height="7" rx="1" /><rect x="13" y="4" width="7" height="7" rx="1" /><rect x="4" y="13" width="7" height="7" rx="1" /><rect x="13" y="13" width="7" height="7" rx="1" /></>,
  default: <circle cx="12" cy="12" r="3" />,
}

const navLinks = [['nav.home', '/'], ['nav.shop', '/shop/'], ['nav.about', '/about-us/'], ['nav.contact', '/contact/'], ['nav.track', '/track-order/'], ['nav.store', '/contact/#store']]

// کلید حالت نمایش در نوار بالای هدر؛ انتخاب در localStorage می‌ماند. سوییچ زبان حذف شد و سایت فقط فارسی است.
export function ThemeAndLang() {
  const { dark, toggle } = useTheme()
  const { t } = useLang()
  return (
    <button type="button" onClick={toggle} aria-label={t('top.theme')} title={t('top.theme')} className="hover:text-gold" aria-pressed={dark}>
      {dark
        ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5 5l1.7 1.7M17.3 17.3 19 19M19 5l-1.7 1.7M6.7 17.3 5 19" /></svg>
        : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z" /></svg>}
    </button>
  )
}

export default function Header() {
  const { path, navigate } = useRouter()
  const { count } = useCart()
  const { user } = useAuth()
  const { t: tr } = useLang()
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
            <span aria-hidden className="h-4 w-px bg-white/30" />
            <ThemeAndLang />
          </div>
          <ul className="hidden items-center gap-5 md:flex">
            <li className="flex items-center gap-1.5"><Icon d={icons.shield} /> ضمانت اصالت کالا</li>
            <li className="flex items-center gap-1.5"><Icon d={icons.truck} /> ارسال سریع</li>
            {site.phones?.[0] ? <li><a href={`tel:${site.phones[0]}`} title="موبایل: تماس — دسکتاپ: کپی شماره" onClick={(e) => telClick(e, site.phones[0])} className="flex cursor-pointer items-center gap-1.5 hover:text-gold"><Icon d={icons.headset} /> پشتیبانی تلفنی: <span dir="ltr">{faDigits(site.phones[0])}</span></a></li> : <li className="flex items-center gap-1.5"><Icon d={icons.headset} /> پشتیبانی تلفنی</li>}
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
              className={`flex h-10 items-center gap-2 rounded-lg border px-3 text-[13px] font-semibold transition-colors duration-200 ${cats ? 'border-primary text-primary' : 'border-silver text-ink hover:border-primary hover:text-primary'}`}>
              <Icon d={icons.menu} size={18} /> دسته بندی
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={`text-silver transition-transform duration-200 ${cats ? 'rotate-180 text-primary' : ''}`}><path d="m6 9 6 6 6-6" /></svg>
            </button>
            {cats && (
              <div className="absolute start-0 top-[52px] z-50 w-[21rem] overflow-hidden rounded-xl border border-silver/60 bg-white shadow-[0_14px_34px_rgba(0,0,0,0.14)] ring-1 ring-black/[0.02]">
                <div className="flex items-center justify-between border-b border-silver/40 bg-snow px-4 py-2.5">
                  <span className="text-[12px] font-semibold text-ink">دسته‌بندی محصولات</span>
                  <Link to="/shop/" className="text-[11px] font-medium text-primary hover:underline">مشاهده همه</Link>
                </div>
                <ul className="max-h-[68vh] overflow-y-auto p-1.5">
                  {categories.map((c) => (
                    <li key={c.slug} className="group">
                      <Link to={categoryPath(c.slug)} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-ink transition-colors duration-150 hover:bg-primary/5 hover:text-primary">
                        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-primary/[0.07] text-primary transition-colors duration-150 group-hover:bg-primary group-hover:text-white">
                          <Icon d={catIcons[c.slug] || catIcons.default} size={15} />
                        </span>
                        <span className="flex-1">{c.name}</span>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="text-silver transition-colors duration-150 group-hover:text-primary"><path d="m15 18-6-6 6-6" /></svg>
                      </Link>
                      {c.children?.length > 0 && (
                        <ul className="mb-1 ms-[26px] border-s border-silver/50 ps-2">
                          {c.children.map((x) => (
                            <li key={x.slug}>
                              <Link to={categoryPath(c.slug, x.slug)} className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12px] text-subtle transition-colors duration-150 hover:bg-primary/5 hover:text-primary">
                                <span className="h-1 w-1 rounded-full bg-silver transition-colors duration-150 group-hover:bg-primary" aria-hidden />{x.name}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="hidden max-w-[300px] flex-1 lg:block xl:max-w-[360px]">{search('hs')}</div>

          <nav aria-label="منوی اصلی" className="me-auto hidden lg:block">
            <ul className="flex items-center gap-1">
              {navLinks.map(([key, to]) => (
                <li key={key}>
                  <Link to={to} aria-current={active(to) ? 'page' : undefined}
                    className={`block whitespace-nowrap border-b-2 px-2.5 py-2 text-[13px] transition-colors duration-200 hover:text-primary ${active(to) ? 'border-primary font-semibold text-primary' : 'border-transparent'}`}>{tr(key)}</Link>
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
                {[...navLinks, [user ? 'top.account' : 'top.login', user ? '/account/' : '/login/']].map(([key, to]) => <li key={key}><Link to={to} className="block rounded-md px-3 py-2.5 text-[14px] font-medium hover:text-primary">{tr(key)}</Link></li>)}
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
