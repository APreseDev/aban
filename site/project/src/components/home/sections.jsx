import { Link } from '../../router.jsx'
import { Container, Badge, Button } from '../ui/index.jsx'
import Carousel from '../ui/Carousel.jsx'
import { assetUrl } from '../../api/client.js'
import { useData } from '../../context/DataContext.jsx'
import { ProductImage } from '../shop/ProductCard.jsx'
import { categoryPath } from '../../data/categories.js'
import { discountPercent } from '../../data/products.js'
import { formatPrice, faNum, toFa, compactCount, faDigits } from '../../utils/format.js'
import { InstagramGlyph } from '../ui/Instagram.jsx'

export const byCategory = (products, slug, n = 8) => products.filter((p) => p.category === slug).slice(0, n)

/* ---------- دسته‌ها ---------- */
export function CategoryStrip() {
  const { categories } = useData()
  return (
    <section className="pt-6" aria-label="دسته‌بندی محصولات">
      <Container>
        <Carousel label="دسته‌بندی‌ها">
          {categories.map((c) => (
            <Link key={c.slug} to={categoryPath(c.slug)} className="group w-[140px] shrink-0 snap-start rounded-lg border border-silver/60 border-b-[3px] border-b-primary bg-white px-3 pb-3 pt-4 text-center transition-shadow duration-200 hover:shadow-raised sm:w-[150px]">
              {c.image ? <img src={assetUrl(c.image)} alt="" loading="lazy" className="mx-auto mb-3 h-[70px] w-full object-contain" /> : <div className="mx-auto mb-3 grid h-[70px] place-items-center text-silver" aria-hidden>
                <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="4" /><circle cx="9" cy="9" r="1.5" /><path d="m21 15-5-5L5 21" /></svg>
              </div>}
              <span className="text-[13px] font-medium group-hover:text-primary">{c.name}</span>
            </Link>
          ))}
        </Carousel>
      </Container>
    </section>
  )
}

/* ---------- نوار ارسال و تخفیف ---------- */
export function PromoStrip() {
  const { products } = useData()
  const sale = products.filter((p) => p.oldPrice && p.inStock).slice(0, 8)
  return (
    <section className="pt-6" aria-label="تخفیف‌ها">
      <Container>
        <div className="flex gap-[10px] rounded-xl bg-snow p-3">
          <div className="hidden w-[150px] shrink-0 flex-col items-center justify-center gap-2 rounded-lg bg-charcoal p-3 text-center text-white sm:flex">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7z" /><circle cx="7" cy="17.5" r="1.6" /><circle cx="17" cy="17.5" r="1.6" /></svg>
            <span className="text-[14px] font-semibold leading-6">ارسال سریع<br />درب منزل</span>
          </div>
          <Carousel label="تخفیف‌های ویژه" className="min-w-0 flex-1">
            {sale.map((p) => (
              <Link key={p.id} to={`/product/${p.slug}/`} className="flex w-[260px] shrink-0 snap-start items-center gap-3 rounded-lg bg-white p-2 transition-shadow duration-200 hover:shadow-raised">
                <ProductImage className="w-[84px] shrink-0 rounded-md" src={p.image} alt={p.name} />
                <div className="min-w-0">
                  <p className="line-clamp-2 text-[12px] leading-5">{p.name}</p>
                  <p className="mt-1 text-end text-[12px] font-bold">{faNum(p.price)} <span className="text-[10px] font-normal">تومان</span></p>
                </div>
              </Link>
            ))}
          </Carousel>
          <Link to="/shop/?sale=1" className="flex w-[96px] shrink-0 flex-col items-center justify-center gap-1 rounded-lg bg-primary p-2 text-center text-white transition-colors duration-200 hover:bg-primary-dark sm:w-[130px]">
            <span aria-hidden className="grid h-10 w-10 place-items-center rounded-md border-2 border-white text-[20px] font-bold">٪</span>
            <span className="text-[14px] font-semibold">تخفیف ویژه</span>
            <span className="text-[11px]">مشاهده همه ›</span>
          </Link>
        </div>
      </Container>
    </section>
  )
}

/* ---------- پنل محصولات ---------- */
const tones = {
  dark: { box: 'bg-charcoal', title: 'text-white', link: 'text-white' },
  gray: { box: 'bg-silver', title: 'text-ink', link: 'text-graphite' },
  outline: { box: 'bg-white border border-primary', title: 'text-ink', link: 'text-graphite' },
}

function PanelCard({ p, cta }) {
  return (
    <Link to={`/product/${p.slug}/`} className="relative flex w-[165px] shrink-0 snap-start flex-col rounded-lg bg-white p-2 transition-shadow duration-200 hover:shadow-raised sm:w-[190px]">
      <ProductImage className="rounded-md" fit="contain" src={p.image} alt={p.name} />
      <h3 className="mt-2 line-clamp-2 min-h-[44px] text-[13px] font-normal leading-[22px]">{p.name}</h3>
      <div className="mt-auto flex flex-col items-end pt-2 text-[13px]">
        {cta ? (
          <span className="inline-block rounded-sm bg-snow px-2 py-0.5 text-[12px] text-subtle ring-1 ring-silver">مشاهده محصول</span>
        ) : p.inStock ? (
          <>
            {p.oldPrice && <span className="text-[11px] leading-4 text-silver line-through decoration-1">{faNum(p.oldPrice)}</span>}
            <span><strong className="text-[14px] font-bold">{faNum(p.price)}</strong> <span className="text-[11px]">تومان</span></span>
          </>
        ) : <Badge>ناموجود</Badge>}
      </div>
    </Link>
  )
}

export function ProductPanel({ title, to, tone = 'gray', items, cta = false }) {
  const t = tones[tone]
  if (!items.length) return null
  return (
    <section className="pt-6" aria-label={title}>
      <Container>
        <div className={`rounded-xl p-3 sm:p-4 ${t.box}`}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className={`text-[15px] font-semibold ${t.title}`}>{title}</h2>
            <Link to={to} className={`text-[12px] hover:underline ${t.link}`}>مشاهده همه ›</Link>
          </div>
          <Carousel label={title}>{items.map((p) => <PanelCard key={p.id} p={p} cta={cta} />)}</Carousel>
        </div>
      </Container>
    </section>
  )
}

/* ---------- بنرها (از بک‌اند؛ هر تعداد، دوتا دوتا در ردیف) ---------- */
const bannerTones = {
  light: 'from-[#caced1] to-[#9da3a8] text-ink',
  dark: 'from-[#2b3033] to-[#555d63] text-white',
  brand: 'from-[#A40D19] to-[#6d0911] text-white',
}
export function BannerPair() {
  const { banners } = useData()
  if (!banners?.length) return null
  return (
    <section className="pt-6" aria-label="بنرهای تبلیغاتی">
      <Container className="grid gap-[10px] md:grid-cols-2">
        {banners.map((b) => (
          <div key={b.id} className={`relative flex h-[170px] items-center overflow-hidden rounded-xl bg-gradient-to-l px-6 md:h-[200px] ${bannerTones[b.tone] || bannerTones.light}`}>
            {b.image && <img src={assetUrl(b.image)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover opacity-40" />}
            <div className="relative">
              <h2 className="text-[20px] font-semibold md:text-[24px]">{b.title}</h2>
              {b.text && <p className="mt-1 text-[13px] opacity-85">{b.text}</p>}
              {b.to && <Button to={b.to} variant="dark" size="sm" className="mt-4 bg-black/60">{b.cta || 'مشاهده محصولات'}</Button>}
            </div>
          </div>
        ))}
      </Container>
    </section>
  )
}

/* ---------- برندها ---------- */
export function BrandStrip() {
  const { brandList } = useData()
  return (
    <section className="pt-6" aria-label="محبوب‌ترین برندها">
      <Container>
        <div className="flex items-center gap-3 rounded-xl bg-primary/25 p-3">
          <div className="hidden shrink-0 flex-col items-center gap-1 px-3 text-center text-primary sm:flex">
            <svg width="38" height="38" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="m12 2 2.4 2.2 3.2-.3 1 3 2.8 1.6-1 3.1 1 3.1-2.8 1.6-1 3-3.2-.3L12 22l-2.4-2.2-3.2.3-1-3-2.8-1.6 1-3.1-1-3.1 2.8-1.6 1-3 3.2.3z" /><path d="m12 7 1.4 3 3.2.4-2.4 2.2.7 3.2L12 14.200 9.100 15.800l.7-3.200L7.400 10.400l3.200-.4z" fill="#fff" /></svg>
            <span className="text-[13px] font-semibold">محبوب‌ترین برندها</span>
          </div>
          <Carousel label="برندها" className="min-w-0 flex-1">
            {brandList.slice(0, 14).map((b) => (
              <Link key={b.name} to={`/shop/?brand=${encodeURIComponent(b.name)}`} dir="ltr" aria-label={b.name} className="grid h-[72px] w-[140px] shrink-0 snap-start place-items-center rounded-lg bg-white px-2 text-center text-[14px] font-semibold text-graphite transition-shadow duration-200 hover:shadow-raised sm:w-[160px]">
                {b.logo ? <img src={assetUrl(b.logo)} alt={b.name} loading="lazy" className="max-h-[56px] w-full object-contain" /> : b.name}
              </Link>
            ))}
          </Carousel>
        </div>
      </Container>
    </section>
  )
}

/* ---------- پرطرفدار ---------- */
export function TopSellers() {
  const { products } = useData()
  const real = products.some((p) => p.sold > 0)
  const items = products.filter((p) => p.inStock).sort((a, b) => (real ? (b.sold || 0) - (a.sold || 0) : 0)).slice(0, 12)
  return (
    <section className="pt-6" aria-label="محصولات پرطرفدار">
      <Container>
        <div className="rounded-xl border border-primary p-3 sm:p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[15px] font-semibold">محصولات پرطرفدار{!real && <span className="text-[11px] font-normal text-subtle"> (نمایشی)</span>}</h2>
            <Link to="/shop/" className="text-[12px] text-graphite hover:underline">مشاهده همه ›</Link>
          </div>
          <ol className="grid divide-y divide-silver/60 sm:grid-cols-2 md:grid-flow-col md:grid-cols-4 md:grid-rows-3 md:divide-y-0">
            {items.map((p, i) => (
              <li key={p.id} className="border-silver/60 md:border-b md:border-s md:[&:nth-child(3n)]:border-b-0 md:[&:nth-child(n+10)]:border-s-0">
                <Link to={`/product/${p.slug}/`} className="flex items-center gap-3 p-3 transition-colors duration-200 hover:bg-snow">
                  <ProductImage className="w-14 shrink-0 rounded-md" fit="contain" src={p.image} alt={p.name} />
                  <span className="grid h-7 min-w-7 shrink-0 place-items-center rounded-sm bg-snow px-1 text-[14px] font-bold ring-1 ring-silver">{toFa(i + 1)}</span>
                  <span className="line-clamp-2 text-[12px] leading-5">{p.name}</span>
                </Link>
              </li>
            ))}
          </ol>
        </div>
      </Container>
    </section>
  )
}

/* ---------- جعبه قرمز عنوان‌دار (در مرجع: «دوره آموزشی») ----------
   محتوا نمایشی است؛ عنوان و کارت‌ها را از داده خودتان عوض کنید. */
export function FeaturedBox({ title = 'پیشنهادهای ویژه آبان' }) {
  const { products } = useData()
  const items = products.filter((p) => p.oldPrice && p.inStock).slice(0, 3)
  if (!items.length) return null
  return (
    <section className="pt-10" aria-label={title}>
      <Container>
        <div className="relative rounded-xl border-2 border-primary px-3 pb-4 pt-8 sm:px-5">
          <h2 className="absolute -top-4 start-1/2 -translate-x-1/2 whitespace-nowrap border-x-2 border-primary bg-white px-4 text-[15px] font-semibold text-primary rtl:translate-x-1/2">{title}</h2>
          <div className="grid gap-3 md:grid-cols-3">
            {items.map((p) => (
              <article key={p.id} className="rounded-xl bg-white p-3 shadow-raised">
                <Link to={`/product/${p.slug}/`} className="block">
                  <ProductImage className="aspect-[16/10] rounded-lg" src={p.image} alt={p.name} />
                  <h3 className="mt-3 text-[15px] font-medium">{p.name}</h3>
                </Link>
                <div className="mt-3 flex items-end justify-between gap-2">
                  <Link to={`/product/${p.slug}/`} className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-md bg-gold px-3 text-[13px] font-medium text-ink transition-colors duration-200 hover:brightness-95">
                    <span aria-hidden className="grid h-5 w-5 place-items-center rounded-full border border-ink text-[14px] leading-none">+</span> مشاهده محصول
                  </Link>
                  <div className="text-end">
                    <div className="flex items-center justify-end gap-1.5">
                      <span className="text-[11px] text-subtle line-through decoration-1">{faNum(p.oldPrice)}</span>
                      <span className="rounded-xs bg-primary px-1.5 text-[12px] leading-5 text-white">{toFa(discountPercent(p))}٪</span>
                    </div>
                    <span className="text-[15px] font-semibold">{faNum(p.price)}</span> <span className="text-[11px] text-subtle">تومان</span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </Container>
    </section>
  )
}

/* ---------- بنر گرادیانی (در مرجع: صفحه اینستاگرام) ----------
   بدون آمار و ادعای شبکه اجتماعی؛ با اطلاعات تماس آبان. */
export function ContactBanner() {
  const { site } = useData()
  return (
    <section className="pt-10" aria-label="ارتباط با ما">
      <Container>
        <div className="flex flex-col items-stretch overflow-hidden rounded-2xl bg-gradient-to-l from-[#8134AF] via-[#DD2A7B] to-[#F58529] text-white shadow-[0_10px_28px_0_rgba(221,42,123,0.16)] md:flex-row">
          <div className="flex flex-1 flex-col items-start justify-center gap-3 p-6 md:ps-8">
            <h2 className="text-[17px] font-semibold">با {site.name} در ارتباط باشید</h2>
            <Button to="/contact/" variant="outlineLight" size="sm" className="px-5">تماس با ما</Button>
          </div>
          <div aria-hidden className="relative hidden w-[190px] shrink-0 items-end justify-center border-x-4 border-[#F58529] bg-white/10 md:flex">
            <svg width="130" height="120" viewBox="0 0 130 120" fill="none"><circle cx="65" cy="38" r="26" fill="#fff" opacity=".9" /><path d="M10 120c4-34 26-48 55-48s51 14 55 48z" fill="#fff" opacity=".9" /></svg>
          </div>
          <div className="flex flex-1 items-center justify-center gap-4 p-6">
            <span aria-hidden className="grid h-14 w-14 place-items-center rounded-2xl border-[3px] border-white">
              <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" /></svg>
            </span>
            <div className="text-[13px]">
              <p className="mb-1 font-semibold">پشتیبانی تلفنی</p>
              {site.phones.map((ph) => <a key={ph} dir="ltr" href={`tel:${ph}`} className="block text-[17px] font-bold leading-6 hover:underline">{faDigits(ph)}</a>)}
            </div>
          </div>
        </div>
      </Container>
    </section>
  )
}

/* ---------- بنر اینستاگرام (مثل مرجع: متن+دکمه | عکس | آمار) ----------
   آمار از اتصال اینستاگرام پنل ادمین می‌آید؛ آمار نامشخص نمایش داده نمی‌شود. */
export function InstagramBanner() {
  const { site } = useData()
  const ig = site.instagram
  if (!ig?.url) return null
  const stats = [['posts', ig.posts], ['followers', ig.followers], ['following', ig.following]].filter(([, n]) => n != null)
  const photo = site.igPhoto
  return (
    <section className={photo ? 'pt-20' : 'pt-10'} aria-label="اینستاگرام">
      <Container>
        <div className={`grid md:items-stretch ${photo ? 'md:grid-cols-[1fr_190px_1fr]' : 'md:grid-cols-2'}`}>
          <div className="flex items-center justify-between gap-3 rounded-t-2xl bg-gradient-to-l from-[#8134AF] to-[#DD2A7B] p-5 text-white md:rounded-s-2xl md:rounded-te-none md:px-8 md:py-6">
            <div>
              <h2 className="text-[16px] font-semibold leading-8">صفحه رسمی {site.name} در اینستاگرام</h2>
              <a href={ig.url} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex h-9 items-center rounded-lg border border-white/80 px-6 text-[13px] font-medium transition-colors duration-200 hover:bg-white/15">دنبال کنید</a>
            </div>
          </div>
          {photo && (
            <div aria-hidden className="relative hidden border-x-4 border-x-[#F58529] md:block md:[border-inline-start-color:#8134AF]">
              <img src={assetUrl(photo)} alt="" loading="lazy" className="absolute bottom-0 left-1/2 h-[200px] max-w-none -translate-x-1/2 object-contain" />
            </div>
          )}
          <div dir="ltr" className="flex items-center justify-center gap-5 rounded-b-2xl bg-gradient-to-l from-[#DD2A7B] to-[#F58529] p-5 text-white md:rounded-e-2xl md:rounded-bs-none md:py-6">
            <a href={ig.url} target="_blank" rel="noopener noreferrer" aria-label="اینستاگرام" className="grid size-14 shrink-0 place-items-center rounded-2xl border-[3px] border-white"><InstagramGlyph size={30} /></a>
            {stats.map(([label, n]) => (
              <div key={label} className="text-center">
                <div className="text-[26px] font-bold leading-8">{compactCount(n)}</div>
                <div className="text-[12px]">{label}</div>
              </div>
            ))}
          </div>
        </div>
      </Container>
    </section>
  )
}
