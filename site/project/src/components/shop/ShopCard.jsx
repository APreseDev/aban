import { useState } from 'react'
import { Link } from '../../router.jsx'
import { ProductImage } from './ProductCard.jsx'
import { Stars, WishButton } from './bits.jsx'
import CompareToggle from './CompareToggle.jsx'
import { useCart, makeCartItem } from '../../context/CartContext.jsx'
import { discountPercent } from '../../data/products.js'
import { useData } from '../../context/DataContext.jsx'
import { toFa, faNum, startPrice, hasPriceRange, lowStockText, variantsLowStock } from '../../utils/format.js'

export default function ShopCard({ p }) {
  const { dispatch } = useCart()
  const { site } = useData()
  const [done, setDone] = useState(false)
  const range = hasPriceRange(p)
  const d = range ? 0 : discountPercent(p)
  const simple = !p.variants
  const add = () => {
    dispatch({ type: 'add', item: makeCartItem(p, null, 1) })
    setDone(true); setTimeout(() => setDone(false), 1500)
  }
  const out = !p.inStock
  const th = site.lowStockThreshold ?? 5
  const low = p.variants ? variantsLowStock(p, th) : lowStockText(p.stock, th) // «تنها ۳ عدد در انبار باقی مانده»
  return (
    <article className={`group relative flex flex-col rounded-lg bg-white p-2 transition-[border-color,box-shadow] duration-200 ${out ? 'border-2 border-primary/40' : 'border border-silver/60 hover:border-primary hover:shadow-raised'}`}>
      <Link to={`/product/${p.slug}/`} className="block">
        <div className="relative">
          <ProductImage className="rounded-md" src={p.image} alt={p.name} />
          {d > 0 && !out && <span className="absolute start-2 top-2 rounded-xs bg-primary px-1.5 text-[12px] leading-5 text-white">{toFa(d)}٪</span>}
        </div>
        <h2 className="mt-2 line-clamp-2 min-h-[48px] px-1 text-[13px] font-normal leading-6 group-hover:text-primary">{p.name}</h2>
      </Link>
      <WishButton id={p.id} name={p.name} className="absolute end-3 top-3" />
      <div className="flex items-center justify-between gap-2 px-1"><Stars rating={p.rating} count={p.reviewCount} /><CompareToggle id={p.id} name={p.name} /></div>
      {low && !out && <p className="px-1 pt-0.5 text-[11px] font-medium leading-5 text-primary">{low}</p>}
      <div className="mt-auto flex items-end justify-between gap-2 px-1 pb-1 pt-2">
        {out ? (
          <span className="rounded-sm bg-primary/10 px-2 py-0.5 text-[13px] text-primary">ناموجود</span>
        ) : (
          <>
            {simple
              ? <button type="button" onClick={add} className="h-7 whitespace-nowrap rounded-sm bg-primary/10 px-2.5 text-[12px] font-medium text-primary transition-[color,background-color,opacity] duration-200 hover:bg-primary hover:text-white focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100">{done ? 'افزوده شد ✓' : '+ افزودن'}</button>
              : <Link to={`/product/${p.slug}/`} className="inline-flex h-7 items-center whitespace-nowrap rounded-sm bg-primary/10 px-2 text-[12px] font-medium text-primary transition-colors duration-200 hover:bg-primary hover:text-white">مشاهده محصول</Link>}
            <div className="text-end">
              {!range && p.oldPrice && <div className="text-[11px] text-subtle line-through decoration-1">{faNum(p.oldPrice)}</div>}
              {range && <span className="text-[11px] text-subtle">از </span>}
              <span className="text-[13px] font-semibold">{faNum(startPrice(p))}</span> <span className="text-[11px] text-subtle">تومان</span>
            </div>
          </>
        )}
      </div>
    </article>
  )
}
