import { createContext, useCallback, useContext, useEffect, useState } from 'react'

// مقایسهٔ محصولات (حداکثر ۴ کالا)؛ فقط شناسه‌ها در مرورگر نگه داشته می‌شود.
const KEY = 'aban-compare-v1'
export const MAX_COMPARE = 4
const Ctx = createContext(null)
const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.filter(Number.isInteger).slice(0, MAX_COMPARE) : [] } catch { return [] } }

export function CompareProvider({ children }) {
  const [ids, setIds] = useState(load)
  const [msg, setMsg] = useState('')
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(ids)) } catch { /* */ } }, [ids])
  const toggle = useCallback((id) => {
    setMsg('')
    setIds((l) => {
      if (l.includes(id)) return l.filter((x) => x !== id)
      if (l.length >= MAX_COMPARE) { setMsg(`حداکثر ${MAX_COMPARE.toLocaleString('fa-IR')} کالا را می‌توان مقایسه کرد.`); return l }
      return [...l, id]
    })
  }, [])
  const clear = useCallback(() => { setIds([]); setMsg('') }, [])
  return <Ctx.Provider value={{ ids, has: (id) => ids.includes(id), toggle, clear, msg }}>{children}</Ctx.Provider>
}
export const useCompare = () => useContext(Ctx)
