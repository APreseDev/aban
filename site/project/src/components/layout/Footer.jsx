import { Link } from '../../router.jsx'
import { useData } from '../../context/DataContext.jsx'
import { Container } from '../ui/index.jsx'
import { Logo, Icon, icons } from './Header.jsx'
import { InstagramGlyph } from '../ui/Instagram.jsx'
import { assetUrl } from '../../api/client.js'
import { faDigits } from '../../utils/format.js'

const quick = [['صفحه اصلی', '/'], ['فروشگاه', '/shop/'], ['وبلاگ', '/blog/'], ['درباره ما', '/about-us/'], ['تماس با ما', '/contact/'], ['سبد خرید', '/cart/']]
// فقط لینک‌های پرکاربرد؛ بقیهٔ مسیرها از هدر و صفحات خودشان در دسترس‌اند تا فوتر جمع‌وجور بماند
const useful = [['پیگیری سفارشات', '/track-order/'], ['پیگیری مرسوله پست', 'https://tracking.post.ir'], ['فروشگاه حضوری', '/contact/#store'], ['سوالات متداول', '/faq/'], ['مرجوعی کالا', '/returns/'], ['قوانین و مقررات', '/rules/'], ['حریم خصوصی', '/privacy/']]
const isExternal = (to) => /^https?:\/\//i.test(to)
const linkCls = 'inline-block transition duration-200 hover:-translate-x-0.5 hover:text-primary motion-reduce:hover:translate-x-0'

const Col = ({ title, links }) => (
  <nav aria-label={title}>
    <h2 className="mb-3 border-s-4 border-primary ps-2 text-[14px] font-semibold">{title}</h2>
    <ul className="space-y-1.5 text-[13px] text-muted">
      {links.map(([t, to]) => (
        <li key={t}>
          {isExternal(to)
            ? <a href={to} target="_blank" rel="noopener noreferrer" className={linkCls}>{t}</a>
            : <Link to={to} className={linkCls}>{t}</Link>}
        </li>
      ))}
    </ul>
  </nav>
)

export default function Footer() {
  const { site } = useData()
  return (
    <footer className="mt-16 bg-white">
      <Container>
        <div className="flex justify-end">
          <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-[13px] font-medium text-white transition-colors duration-200 hover:bg-primary-dark">
            بازگشت به بالا <span aria-hidden>⌃</span>
          </button>
        </div>
        <div className={`grid gap-8 border-b border-silver/60 py-8 ${site.trustImage ? 'md:grid-cols-[1.6fr_1fr_1fr_1.5fr_.8fr]' : 'md:grid-cols-[1.6fr_1fr_1fr_1.4fr]'}`}>
          <div>
            <Logo />
            {site.logo && <p className="mt-1 text-[14px] font-semibold">{site.name}</p>}
            <p className="mt-3 text-[13px] leading-7 text-muted">
              {site.footerText || `${site.name} فعالیت خود را${site.founded ? ` از سال ${site.founded}` : ''} با هدف عرضه برندهای برتر تجهیزات تأسیسات و ساختمانی آغاز کرد. با تأکید بر کیفیت، اصالت کالا و رضایت مشتری، خرید نقدی و اقساطی و ارسال سراسری.`}
            </p>
          </div>
          <Col title="دسترسی سریع" links={quick} />
          <Col title="لینک‌های مفید" links={useful} />
          <div>
            <h2 className="mb-3 border-s-4 border-primary ps-2 text-[14px] font-semibold">ارتباط با ما</h2>
            <ul className="space-y-3 text-[13px] text-muted">
              {site.address && <li className="flex items-start gap-2"><span className="mt-1 shrink-0 text-primary"><Icon d={icons.pin} /></span><span>{site.address}</span></li>}
              {site.hours && <li className="flex items-center gap-2"><span className="shrink-0 text-primary"><Icon d={icons.clock} /></span><span>{site.hours}</span></li>}
              {site.phones.map((p, i) => (
                <li key={p} className="flex items-center gap-2"><span className="text-primary"><Icon d={i ? icons.headset : icons.phone} /></span><a dir="ltr" className="inline-block transition-colors duration-200 hover:text-primary" href={`tel:${p}`}>{faDigits(p)}</a></li>
              ))}
              {site.email && <li className="flex items-center gap-2"><span className="text-primary"><Icon d={icons.mail} /></span><a dir="ltr" className="transition-colors duration-200 hover:text-primary" href={`mailto:${site.email}`}>{site.email}</a></li>}
            </ul>
            {(site.instagram?.url || site.telegram || site.whatsapp) && (
              <div className="mt-3 flex gap-2">
                {site.instagram?.url && <a href={site.instagram.url} target="_blank" rel="noopener noreferrer" aria-label="اینستاگرام" className="grid size-9 place-items-center rounded-md border border-primary text-primary transition-colors duration-200 hover:bg-primary hover:text-white"><InstagramGlyph size={18} /></a>}
                {site.telegram && <a href={site.telegram} target="_blank" rel="noopener noreferrer" aria-label="تلگرام" className="grid size-9 place-items-center rounded-md border border-primary text-primary transition-colors duration-200 hover:bg-primary hover:text-white"><Icon d={icons.telegram} size={17} /></a>}
                {site.whatsapp && <a href={site.whatsapp} target="_blank" rel="noopener noreferrer" aria-label="واتس‌اپ" className="grid size-9 place-items-center rounded-md border border-primary text-primary transition-colors duration-200 hover:bg-primary hover:text-white"><Icon d={icons.whatsapp} size={17} /></a>}
              </div>
            )}
            {(site.torobUrl || site.digikalaUrl) && (
              <ul className="mt-3 space-y-1.5 text-[12px] text-muted">
                {site.torobUrl && <li><a href={site.torobUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 transition-colors duration-200 hover:text-primary"><span className="text-primary"><Icon d={icons.store} size={16} /></span>فروشگاه ما در ترب</a></li>}
                {site.digikalaUrl && <li><a href={site.digikalaUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 transition-colors duration-200 hover:text-primary"><span className="text-primary"><Icon d={icons.store} size={16} /></span>فروشگاه ما در دیجی‌کالا</a></li>}
              </ul>
            )}
          </div>
          {site.trustImage && (
            <div>
              <h2 className="mb-3 border-s-4 border-primary ps-2 text-[14px] font-semibold">نماد اعتماد</h2>
              {(() => { const img = <img src={assetUrl(site.trustImage)} alt="نماد اعتماد" loading="lazy" className="h-[84px] w-[84px] rounded-md border border-silver/70 bg-white object-contain p-1" />; return site.trustUrl ? <a href={site.trustUrl} target="_blank" rel="noopener noreferrer">{img}</a> : img })()}
            </div>
          )}
        </div>
        <p className="flex items-center gap-1.5 py-4 text-[12px] text-ink"><span aria-hidden className="text-primary">©</span><span>تمام حقوق مادی و معنوی متعلق به آبان است</span></p>
      </Container>
    </footer>
  )
}
