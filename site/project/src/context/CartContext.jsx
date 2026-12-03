import { createContext, useContext, useEffect, useReducer } from 'react'
import { useData } from './DataContext.jsx'

// سبد نمایشی: فقط در مرورگر ذخیره می‌شود و هیچ سفارشی ثبت نمی‌شود.
const KEY = 'aban-cart-v2'
const Ctx = createContext(null)

function reducer(items, a) {
  switch (a.type) {
    case 'add': {
      const i = items.findIndex((x) => x.key === a.item.key)
      if (i >= 0) return items.map((x, j) => (j === i ? { ...x, ...a.item, qty: Math.min(a.item.stock ?? 99, 99, x.qty + a.item.qty) } : x))
      return [...items, { ...a.item, qty: Math.min(a.item.stock ?? 99, 99, a.item.qty) }]
    }
    case 'qty': return items.map((x) => (x.key === a.key ? { ...x, qty: Math.max(1, Math.min(x.stock ?? 99, 99, a.qty)) } : x))
    case 'remove': return items.filter((x) => x.key !== a.key)
    case 'clear': return []
    // همگام‌سازی با کاتالوگ زنده: قیمت/موجودی به‌روز می‌شود و کالاهای حذف‌شده از سبد می‌روند.
    case 'sync': {
      let changed = false
      const next = []
      for (const x of items) {
        if (!x.productId) { next.push(x); continue }
        const p = a.products.find((q) => q.id === x.productId)
        if (!p) { changed = true; continue }
        const v = x.variantId ? p.variants?.find((q) => q.id === x.variantId) : null
        if (x.variantId && !v) { changed = true; continue }
        const price = v ? v.price : p.price
        const inStock = v ? v.inStock : p.inStock
        const stock = v ? v.stock : p.stock
        const qty = stock != null ? Math.max(1, Math.min(x.qty, stock)) : x.qty
        if (price !== x.price || inStock !== x.inStock || stock !== x.stock || qty !== x.qty || p.image !== x.image) { changed = true; next.push({ ...x, price, inStock, stock, qty, image: p.image }) } else next.push(x)
      }
      return changed ? next : items
    }
    default: return items
  }
}

function load() {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : [] } catch { return [] }
}

export function CartProvider({ children }) {
  const [items, dispatch] = useReducer(reducer, [], load)
  const { online, products } = useData()
  useEffect(() => { if (online) dispatch({ type: 'sync', products }) }, [online, products])
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(items)) } catch { /* ignore */ } }, [items])
  const count = items.reduce((s, x) => s + x.qty, 0)
  const total = items.reduce((s, x) => s + x.qty * x.price, 0)
  return <Ctx.Provider value={{ items, count, total, dispatch }}>{children}</Ctx.Provider>
}
export const useCart = () => useContext(Ctx)

// آیتم سبد از روی محصول (و مدل انتخابی)؛ کلید بر اساس شناسهٔ مدل است نه ردیف آن.
export const makeCartItem = (p, v, qty = 1) => ({
  key: `${p.id}-${v?.id ?? 0}`, productId: p.id, variantId: v?.id, slug: p.slug, name: p.name + (v ? ` — ${v.name}` : ''),
  price: v ? v.price : p.price, qty, image: p.image, stock: v ? v.stock : p.stock,
})
