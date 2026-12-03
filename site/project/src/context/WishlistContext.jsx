import { createContext, useCallback, useContext, useEffect, useState } from 'react'

// علاقه‌مندی‌ها و بازدیدهای اخیر؛ فقط در مرورگر کاربر ذخیره می‌شوند.
const WKEY = 'aban-wishlist-v1'
const RKEY = 'aban-recent-v1'
const Ctx = createContext(null)
const load = (k) => { try { const v = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* ignore */ } }

export function WishlistProvider({ children }) {
  const [ids, setIds] = useState(() => load(WKEY))
  const [recent, setRecent] = useState(() => load(RKEY))
  useEffect(() => save(WKEY, ids), [ids])
  useEffect(() => save(RKEY, recent), [recent])
  const toggle = useCallback((id) => setIds((l) => (l.includes(id) ? l.filter((x) => x !== id) : [id, ...l].slice(0, 200))), [])
  const pushRecent = useCallback((id) => setRecent((l) => (l[0] === id ? l : [id, ...l.filter((x) => x !== id)].slice(0, 12))), [])
  return <Ctx.Provider value={{ ids, has: (id) => ids.includes(id), toggle, recent, pushRecent }}>{children}</Ctx.Provider>
}
export const useWishlist = () => useContext(Ctx)
