import { Link } from '../../router.jsx'
import { Badge } from '../ui/index.jsx'
import { discountPercent } from '../../data/products.js'
import { assetUrl } from '../../api/client.js'
import { useData } from '../../context/DataContext.jsx'
import { formatPrice, faNum, toFa, startPrice, hasPriceRange, lowStockText, variantsLowStock } from '../../utils/format.js'
import { Stars } from './bits.jsx'

export function ProductImage({ className = '', src, alt, fit = 'cover', eager = false, size = 400 }) {
  if (src) return <img src={assetUrl(src)} alt={alt || ''} width={size} height={size} decoding="async" loading={eager ? 'eager' : 'lazy'} className={`${className.includes('aspect-') ? '' : 'aspect-square'} ${fit === 'contain' ? 'bg-white object-contain' : 'bg-snow object-cover'} ${className}`} />
  return (
    <div className={`grid ${className.includes('aspect-') ? '' : 'aspect-square'} place-items-center bg-snow text-silver ${className}`} role="img" aria-label="تصویر نمایشی محصول">
      <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="9" cy="9" r="1.5" /><path d="m21 15-5-5L5 21" /></svg>
    </div>
  )
}

export function Price({ p, large, badge = true }) {
  const range = hasPriceRange(p) && !p.selectedVariant // کالای چندمدلی بدون مدل انتخاب‌شده: «از ارزان‌ترین»
  const price = range ? startPrice(p) : p.price
  const d = range ? 0 : discountPercent({ ...p, price })
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className={`${large ? 'text-[22px]' : 'text-[15px]'} font-semibold text-ink`}>{range && <span className="me-1 text-[12px] font-normal text-subtle">از</span>}{formatPrice(price)}</span>
      {d > 0 && <><span className="text-[12px] text-subtle line-through decoration-1">{faNum(p.oldPrice)}</span>{badge && <Badge tone="brand">{toFa(d)}٪ تخفیف</Badge>}</>}
    </div>
  )
}

export default function ProductCard({ p, as: H = 'h3' }) {
  const { findCategory, site } = useData()
  const th = site.lowStockThreshold ?? 5
  const low = p.inStock ? (p.variants ? variantsLowStock(p, th) : lowStockText(p.stock, th)) : ''
  const cat = findCategory(p.category)
  return (
    <article className="group flex flex-col overflow-hidden rounded-lg border border-silver/70 bg-white transition-shadow duration-200 hover:shadow-raised">
      <Link to={`/product/${p.slug}/`} className="block">
        <div className="relative">
          <ProductImage src={p.image} alt={p.name} />
          {!hasPriceRange(p) && discountPercent(p) > 0 && p.inStock && <span className="absolute start-2 top-2"><Badge tone="brand">{toFa(discountPercent(p))}٪ تخفیف</Badge></span>}
        </div>
        <div className="space-y-1 p-3 pb-0">
          <p className="text-[12px] text-subtle">{cat?.name} · <span dir="ltr">{p.brand}</span></p>
          <H className="line-clamp-2 min-h-12 text-[14px] font-medium leading-6 group-hover:text-primary">{p.name}</H>
          <Stars rating={p.rating} count={p.reviewCount} />
        </div>
      </Link>
      <div className="mt-auto space-y-2 p-3">
        {p.inStock ? <Price p={p} badge={false} /> : <Badge>ناموجود</Badge>}
        {low && <p className="text-[11px] font-medium text-primary">{low}</p>}
      </div>
    </article>
  )
}
