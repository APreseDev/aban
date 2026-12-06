import { useEffect, useState } from 'react'
import { Files, AlertBox, Questions, useRelated } from '../components/shop/ProductExtras.jsx'
import CompareToggle from '../components/shop/CompareToggle.jsx'
import { Container, Button, Badge, MockBadge, Breadcrumb } from '../components/ui/index.jsx'
import { ProductImage, Price } from '../components/shop/ProductCard.jsx'
import ShopCard from '../components/shop/ShopCard.jsx'
import { Stars, WishButton } from '../components/shop/bits.jsx'
import { Link } from '../router.jsx'
import { categoryPath } from '../data/categories.js'
import { useData } from '../context/DataContext.jsx'
import { api, assetUrl } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import { useCart, makeCartItem } from '../context/CartContext.jsx'
import { useWishlist } from '../context/WishlistContext.jsx'
import { formatPrice, toFa, faDateTime, stockOf, lowStockText } from '../utils/format.js'
import { partnerPrice, campaignPctFor } from '../utils/partner.js'
import { useSeo } from '../utils/seo.js'
import { ProductPanel } from '../components/home/sections.jsx'
import NotFound from './NotFound.jsx'

const TRUST = [['ارسال سریع به سراسر کشور'], ['اصالت و ضمانت کالا'], ['پشتیبانی تلفنی'], ['خرید نقدی و اقساطی']]

function ReviewForm({ slug }) {
  const { user, token } = useAuth()
  const { online } = useData()
  const [rating, setRating] = useState(5)
  const [body, setBody] = useState('')
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  if (!online) return null
  if (!user) return <p className="mt-4 text-[13px] text-muted">برای ثبت نظر <Link to={`/login/?next=/product/${slug}/`} className="text-primary hover:underline">وارد شوید</Link>.</p>
  const submit = async (e) => {
    e.preventDefault(); setMsg(null); setBusy(true)
    try { const r = await api(`/api/products/${encodeURIComponent(slug)}/reviews`, { method: 'POST', token, body: { rating, body } }); setMsg({ ok: true, t: r.message }); setBody('') }
    catch (x) { setMsg({ t: x.details ? Object.values(x.details)[0] : x.message }) } finally { setBusy(false) }
  }
  return (
    <form onSubmit={submit} className="mt-4 space-y-3 rounded-xl bg-white p-4 shadow-raised" noValidate>
      <h3 className="text-[14px] font-semibold">ثبت نظر</h3>
      <div><label htmlFor="rv-r" className="mb-1 block text-[13px]">امتیاز</label>
        <select id="rv-r" value={rating} onChange={(e) => setRating(Number(e.target.value))} className="h-10 rounded-md border border-silver bg-white px-2 text-[14px]">{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{toFa(n)} از ۵</option>)}</select></div>
      <div><label htmlFor="rv-b" className="mb-1 block text-[13px]">نظر شما</label>
        <textarea id="rv-b" rows={3} maxLength={800} value={body} onChange={(e) => setBody(e.target.value)} className="w-full rounded-md border border-silver p-2 text-[14px] focus:border-primary" /></div>
      <Button type="submit" disabled={busy}>{busy ? 'در حال ارسال…' : 'ارسال نظر'}</Button>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-[13px] ${msg.ok ? 'text-green-700' : 'text-primary'}`}>{msg.t}</p>}
    </form>
  )
}


// گالری تصاویر: تصویر اصلی + بندانگشتی‌ها؛ با کلیک روی تصویر نمای بزرگ (لایت‌باکس) باز می‌شود.
function Gallery({ images, name }) {
  const [i, setI] = useState(0)
  const [open, setOpen] = useState(false)
  const list = images.length ? images : [undefined]
  const cur = list[Math.min(i, list.length - 1)]
  useEffect(() => {
    if (!open) return
    const k = (e) => { if (e.key === 'Escape') setOpen(false); if (e.key === 'ArrowLeft') setI((v) => (v + 1) % list.length); if (e.key === 'ArrowRight') setI((v) => (v + list.length - 1) % list.length) }
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  }, [open, list.length])
  return (
    <div>
      <button type="button" disabled={!cur} onClick={() => setOpen(true)} aria-label={cur ? 'نمایش بزرگ تصویر' : undefined} className="block w-full cursor-zoom-in overflow-hidden rounded-xl bg-white shadow-raised disabled:cursor-default">
        <ProductImage fit="contain" eager size={600} className="w-full" src={cur} alt={name} />
      </button>
      {list.length > 1 && (
        <ul className="mt-2 flex gap-2 overflow-x-auto" aria-label="تصاویر محصول">
          {list.map((src, idx) => (
            <li key={src + idx}>
              <button type="button" aria-label={`تصویر ${toFa(idx + 1)}`} aria-current={idx === i} onClick={() => setI(idx)}
                className={`block h-16 w-16 overflow-hidden rounded-md border-2 bg-white ${idx === i ? 'border-primary' : 'border-transparent opacity-80 hover:opacity-100'}`}>
                <img src={assetUrl(src)} alt="" width="64" height="64" loading="lazy" decoding="async" className="h-full w-full object-contain" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && cur && (
        <div role="dialog" aria-modal="true" aria-label={`تصویر بزرگ ${name}`} className="fixed inset-0 z-[60] grid place-items-center bg-black/80 p-4" onClick={() => setOpen(false)}>
          <img src={assetUrl(cur)} alt={name} className="max-h-full max-w-full rounded-lg bg-white object-contain" onClick={(e) => e.stopPropagation()} />
          <button type="button" autoFocus aria-label="بستن" onClick={() => setOpen(false)} className="absolute end-4 top-4 grid h-10 w-10 place-items-center rounded-full bg-white text-[20px] text-ink">×</button>
          {list.length > 1 && <>
            <button type="button" aria-label="تصویر قبلی" onClick={(e) => { e.stopPropagation(); setI((i + list.length - 1) % list.length) }} className="absolute start-4 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-white text-[20px] text-ink"><span dir="ltr">›</span></button>
            <button type="button" aria-label="تصویر بعدی" onClick={(e) => { e.stopPropagation(); setI((i + 1) % list.length) }} className="absolute end-4 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-white text-[20px] text-ink"><span dir="ltr">‹</span></button>
          </>}
        </div>
      )}
    </div>
  )
}

function ShareButton({ title }) {
  const [done, setDone] = useState(false)
  const share = async () => {
    const url = window.location.href
    try {
      if (navigator.share) { await navigator.share({ title, url }); return }
      await navigator.clipboard.writeText(url)
      setDone(true); setTimeout(() => setDone(false), 2000)
    } catch { /* کاربر منصرف شد */ }
  }
  return <button type="button" onClick={share} className="text-[12px] text-primary hover:underline">{done ? 'پیوند کپی شد ✓' : 'اشتراک‌گذاری'}</button>
}

export default function Product({ slug }) {
  const { findProduct, findCategory, online, site, products = [], categories = [], campaigns = [] } = useData()
  const { partner } = useAuth()
  const { recent, pushRecent } = useWishlist()
  const base = findProduct(slug)
  const [reviews, setReviews] = useState([])
  const [fresh, setFresh] = useState(null)
  // موجودی/قیمت زنده: کاتالوگ هر ۵ دقیقه تازه می‌شود، ولی صفحهٔ محصول با هر بازدید موجودی دقیق را از سرور می‌گیرد.
  useEffect(() => {
    if (!online || !slug) return
    let off = false
    api(`/api/products/${encodeURIComponent(slug)}`).then((d) => { if (off) return; setReviews(d.reviews || []); setFresh(d) }).catch(() => {})
    return () => { off = true }
  }, [online, slug])
  const p = base && fresh?.slug === base.slug ? { ...base, price: fresh.price, oldPrice: fresh.oldPrice, inStock: fresh.inStock, stock: fresh.stock, variants: fresh.variants, description: fresh.description, images: fresh.images, specs: fresh.specs, sku: fresh.sku } : base
  useEffect(() => { if (p) pushRecent(p.id) }, [p?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const { dispatch } = useCart()
  const [vi, setVi] = useState(null) // null = اولین مدل موجود
  const [qty, setQty] = useState(1)
  useEffect(() => { setVi(null); setQty(1) }, [slug])
  const [added, setAdded] = useState(false)
  const relatedServer = useRelated(slug, online) // پیش از return زودهنگام (قوانین هوک‌ها)

  const cat = p ? findCategory(p.category) : null
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  useSeo(p ? {
    title: `${p.name} | ${site.name}`,
    description: `${p.name}${p.brand ? ` برند ${p.brand}` : ''}${cat ? ` از دسته ${cat.name}` : ''}. ${(p.short || '').slice(0, 140)}`.trim(),
    image: p.image, type: 'product', siteName: site.name,
    jsonLd: [{
      '@context': 'https://schema.org', '@type': 'Product', name: p.name, description: p.description || p.short || p.name,
      image: (p.images?.length ? p.images : p.image ? [p.image] : []).map((u) => new URL(assetUrl(u), origin).href),
      ...(p.sku ? { sku: p.sku } : {}), ...(p.brand ? { brand: { '@type': 'Brand', name: p.brand } } : {}),
      offers: { '@type': 'Offer', priceCurrency: 'IRR', price: String((p.variants?.length ? Math.min(...p.variants.map((x) => x.price)) : p.price) * 10), availability: p.inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock', url: `${origin}/product/${encodeURIComponent(p.slug)}/` },
      ...(p.reviewCount > 0 ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: String(p.rating), reviewCount: String(p.reviewCount) } } : {}),
    }, {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: [{ '@type': 'ListItem', position: 1, name: 'فروشگاه', item: `${origin}/shop/` }, { '@type': 'ListItem', position: 2, name: cat?.name || 'دسته‌بندی', item: origin + categoryPath(p.category) }, { '@type': 'ListItem', position: 3, name: p.name }],
    }],
  } : { title: `صفحه یافت نشد | ${site.name}`, description: '', noindex: true, siteName: site.name })

  if (!p) return <NotFound />
  const firstOk = p.variants ? p.variants.findIndex((x) => x.inStock) : -1
  const vIdx = vi ?? (firstOk >= 0 ? firstOk : 0)
  const v = p.variants?.[vIdx]
  const th = site.lowStockThreshold ?? 5
  // تخفیف (قیمت قبل) فقط برای مدلی که قیمتش با قیمت پایهٔ محصول برابر است معنا دارد
  const cur = { ...p, price: v?.price ?? p.price, inStock: v ? v.inStock : p.inStock, oldPrice: !v || v.price === p.price ? p.oldPrice : undefined, selectedVariant: !!v }
  const stock = stockOf(p, v) // موجودی عددی مدل انتخاب‌شده (یا خود محصول)
  const maxQty = Math.max(1, Math.min(99, stock ?? 99))
  const qtyNow = Math.min(qty, maxQty)
  const related = relatedServer || products.filter((x) => x.category === p.category && x.id !== p.id).slice(0, 10)
  const seen = recent.filter((id) => id !== p.id).map((id) => products.find((x) => x.id === id)).filter(Boolean).slice(0, 4)
  const add = () => {
    dispatch({ type: 'add', item: makeCartItem(p, v, qtyNow) })
    setAdded(true); setTimeout(() => setAdded(false), 2000)
  }
  const lowText = cur.inStock ? lowStockText(stock, th) : '' // «تنها ۳ عدد در انبار باقی مانده»
  const campaignPct = p ? campaignPctFor(campaigns, p.category, categories) : 0 // ثبت سفارش همان درصد را سمت سرور اعمال می‌کند
  return (
    <Container className="pb-24 md:pb-6">
      <Breadcrumb items={[['خانه', '/'], ['فروشگاه', '/shop/'], [cat?.name || 'دسته‌بندی', categoryPath(p.category)], [p.name]]} />
      <div className="grid gap-6 md:grid-cols-2">
        <Gallery key={p.id} images={p.images || (p.image ? [p.image] : [])} name={p.name} />
        <div className="space-y-4">
          <div className="flex items-center gap-2">{p.isMock && <MockBadge />}<span className="text-[12px] text-subtle">{cat?.name} · <span dir="ltr">{p.brand}</span></span></div>
          <div className="flex items-start justify-between gap-3">
            <h1 className="text-[22px] font-semibold leading-9">{p.name}</h1>
            <div className="mt-1 flex shrink-0 items-center gap-2"><CompareToggle id={p.id} name={p.name} className="h-9" /><WishButton id={p.id} name={p.name} className="border border-silver" /></div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {p.reviewCount > 0 ? <a href="#rv" className="hover:underline"><Stars rating={p.rating} count={p.reviewCount} /></a> : <span className="text-[12px] text-subtle">هنوز نظری ثبت نشده</span>}
            <ShareButton title={p.name} />
          </div>
          <p className="text-[14px] leading-7 text-muted">{p.short}</p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-subtle">
            {p.brand && <li>برند: <Link to={`/shop/?brand=${encodeURIComponent(p.brand)}`} className="text-primary hover:underline" dir="ltr">{p.brand}</Link></li>}
            <li>دسته: <Link to={categoryPath(p.category)} className="text-primary hover:underline">{cat?.name}</Link></li>
            {p.sku && <li>کد محصول: <span dir="ltr">{p.sku}</span></li>}
            <li>وضعیت: <span className={cur.inStock ? 'text-green-700' : 'text-primary'}>{cur.inStock ? 'موجود' : 'ناموجود'}</span></li>
            {p.sold > 0 && <li>{toFa(p.sold)} فروش</li>}
          </ul>

          {p.variants && (
            <fieldset>
              <legend className="mb-2 text-[13px] font-medium">انتخاب مدل</legend>
              <div className="flex flex-wrap gap-2">
                {p.variants.map((x, i) => (
                  <label key={x.id ?? i} className={`cursor-pointer rounded-md border px-3 py-1.5 text-[13px] transition-colors duration-200 ${i === vIdx ? 'border-primary bg-primary/5 text-primary' : 'border-silver'} ${!x.inStock ? 'opacity-60' : ''}`}>
                    <input type="radio" name="variant" className="sr-only" checked={i === vIdx} onChange={() => { setVi(i); setQty(1) }} />{x.name}{!x.inStock && <span className="ms-1 text-[11px] text-primary">ناموجود</span>}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <div className="rounded-xl bg-white p-4 shadow-raised">
            {cur.inStock ? <Price p={cur} large /> : <Badge>ناموجود</Badge>}
            {cur.inStock && partner?.discountPercent > 0 && <p className="mt-1 text-[14px] font-semibold text-green-700">قیمت ویژهٔ {partner.segmentText}: {formatPrice(partnerPrice(cur.price, partner.discountPercent))}</p>}
            {cur.inStock && campaignPct > 0 && <p className="mt-1 text-[14px] font-semibold text-red-600">فروش ویژه ({toFa(campaignPct)}٪ تخفیف): {formatPrice(partnerPrice(cur.price, campaignPct))} تومان</p>}
            {online && <AlertBox slug={p.slug} inStock={cur.inStock} hasVariants={!!p.variants} variantId={v?.id} />}
            {lowText && <p role="status" className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-primary/10 px-2.5 py-1 text-[13px] font-medium text-primary"><span aria-hidden className="size-2 rounded-full bg-primary" />{lowText}</p>}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-[13px]">تعداد
                <input type="number" min="1" max={maxQty} value={qtyNow} onChange={(e) => setQty(Math.max(1, Math.min(maxQty, Number(e.target.value) || 1)))} className="h-[38px] w-20 rounded-md border border-silver bg-white px-2 text-center" />
              </label>
              <Button onClick={add} disabled={!cur.inStock}>افزودن به سبد خرید</Button>
            </div>
            {p.priceUsd != null && <p className="mt-2 text-[12px] text-subtle">قیمت بر اساس نرخ روز دلار{site.rateSource ? ` (منبع نرخ: ${site.rateSource})` : ''} محاسبه می‌شود و ممکن است تغییر کند.{site.rateUpdatedAt ? ` آخرین به‌روزرسانی: ${faDateTime(site.rateUpdatedAt)}` : ''}</p>}
            <p role="status" className="mt-2 min-h-5 text-[12px] text-primary">{added ? 'به سبد خرید اضافه شد.' : ''}</p>
          </div>
          <ul className="grid grid-cols-2 gap-2 text-[12px]">
            {TRUST.map(([t]) => <li key={t} className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 shadow-raised"><span aria-hidden className="text-primary">✓</span>{t}</li>)}
          </ul>
        </div>
      </div>

      {p.description && (
        <section className="mt-10" aria-labelledby="ds">
          <h2 id="ds" className="mb-3 border-s-4 border-ink ps-2 text-[16px] font-semibold">توضیحات</h2>
          <div className="space-y-3 rounded-xl bg-white p-4 text-[14px] leading-8 shadow-raised">{p.description.split(/\n{1,}/).filter(Boolean).map((t, i) => <p key={i}>{t}</p>)}</div>
        </section>
      )}

      {p.variants && (
        <section className="mt-10" aria-labelledby="vt">
          <h2 id="vt" className="mb-3 border-s-4 border-ink ps-2 text-[16px] font-semibold">جدول قیمت مدل‌ها</h2>
          <div className="overflow-x-auto rounded-xl bg-white shadow-raised">
            <table className="w-full text-[13px]">
              <thead className="bg-snow text-start"><tr><th className="p-3 text-start">مدل</th><th className="p-3 text-start">قیمت</th><th className="p-3 text-start">وضعیت</th></tr></thead>
              <tbody>{p.variants.map((x) => <tr key={x.id ?? x.name} className="border-t border-silver/60"><td className="p-3">{x.name}</td><td className="p-3">{formatPrice(x.price)}</td><td className="p-3">{!x.inStock ? 'ناموجود' : lowStockText(x.stock, th) ? <span className="text-primary">تنها {toFa(x.stock)} عدد</span> : 'موجود'}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      )}

      {p.specs.length > 0 && (
        <section className="mt-10" aria-labelledby="sp">
          <h2 id="sp" className="mb-3 border-s-4 border-ink ps-2 text-[16px] font-semibold">مشخصات</h2>
          <dl className="divide-y divide-silver/60 rounded-xl bg-white shadow-raised">
            {p.specs.map(([k, val]) => <div key={k} className="grid grid-cols-[120px_1fr] gap-3 p-3 text-[13px]"><dt className="text-subtle">{k}</dt><dd>{val}</dd></div>)}
          </dl>
        </section>
      )}

      <Files files={fresh?.slug === p.slug ? fresh.files : undefined} />
      {online && <Questions slug={p.slug} />}

      <section className="mt-10" aria-labelledby="rv">
        <h2 id="rv" className="mb-3 border-s-4 border-ink ps-2 text-[16px] font-semibold">نظرات مشتریان</h2>
        {reviews.length ? (
          <ul className="space-y-3">
            {reviews.map((r, i) => (
              <li key={i} className="rounded-xl bg-white p-4 shadow-raised">
                <p className="text-[13px] font-semibold">{r.name} <span className="font-normal text-primary" aria-label={`امتیاز ${toFa(r.rating)} از ۵`}>{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</span></p>
                {r.body && <p className="mt-1 text-[13px] leading-7 text-muted">{r.body}</p>}
              </li>
            ))}
          </ul>
        ) : <p className="rounded-lg bg-snow p-6 text-center text-[13px] text-muted">هنوز نظری ثبت نشده است.</p>}
        <ReviewForm slug={p.slug} />
      </section>
      <div className="-mx-4 sm:mx-0">
        <ProductPanel title="محصولات مرتبط" to={categoryPath(p.category)} items={related} />
      </div>
      {seen.length > 0 && (
        <section className="mt-8" aria-labelledby="rc">
          <h2 id="rc" className="mb-3 border-s-4 border-ink ps-2 text-[16px] font-semibold">بازدیدهای اخیر شما</h2>
          <div className="grid grid-cols-2 gap-[10px] md:grid-cols-4">{seen.map((x) => <ShopCard key={x.id} p={x} />)}</div>
        </section>
      )}
      {cur.inStock && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-silver bg-white p-3 md:hidden">
          <div className="min-w-0"><strong className="block text-[15px]">{formatPrice(cur.price)}</strong>{lowText && <span className="block truncate text-[11px] text-primary">{lowText}</span>}</div>
          <Button onClick={add}>افزودن به سبد</Button>
        </div>
      )}
    </Container>
  )
}
