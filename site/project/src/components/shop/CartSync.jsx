import { useEffect, useRef } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { useCart } from '../../context/CartContext.jsx'
import { useData } from '../../context/DataContext.jsx'
import { api } from '../../api/client.js'

// سبد کاربر واردشده را (با تأخیر ۳ ثانیه) در سرور ذخیره می‌کند تا یادآوری «سبد رها شده» ممکن باشد. چیزی نمایش نمی‌دهد.
export default function CartSync() {
  const { token } = useAuth()
  const { items } = useCart()
  const { online } = useData()
  const last = useRef('')
  useEffect(() => {
    if (!token || !online) return
    const payload = items.filter((i) => i.productId).map((i) => ({ productId: i.productId, variantId: i.variantId || undefined, qty: i.qty }))
    const sig = JSON.stringify(payload)
    if (sig === last.current) return
    const t = setTimeout(() => { api('/api/cart', { method: 'PUT', token, body: { items: payload } }).then(() => { last.current = sig }).catch(() => {}) }, 3000)
    return () => clearTimeout(t)
  }, [items, token, online])
  return null
}
