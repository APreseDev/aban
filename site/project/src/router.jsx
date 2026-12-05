import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

const Ctx = createContext(null)
const norm = (p) => (p.endsWith('/') ? p : p + '/')
// پشتیبانی از استقرار زیرپوشه‌ای (کارت پایهٔ Vite): مسیرهای داخلی همیشه «منطقی»اند (/shop/) و
// فقط هنگام نوشتن در history/لینک/asset با BASE_URL پیشوند می‌گیرند؛ با base ریشه هم بدون تغییر کار می‌کند.
const BASE = import.meta.env.BASE_URL || '/'
const hasBase = (p) => BASE !== '/' && (p === BASE || p.startsWith(BASE))

/** مسیر داخلی → مسیر واقعی با پایه؛ idempotent است و URL بیرونی را دست نمی‌زند */
export const withBase = (to) => {
  if (typeof to !== 'string' || !to.startsWith('/') || to.startsWith('//')) return to
  if (hasBase(to)) return to
  return BASE === '/' ? to : BASE.replace(/\/$/, '') + to
}
/** مسیر واقعی → مسیر منطقی بدون پایه (برای تطبیق مسیرها) */
export const stripBase = (p) => (hasBase(p) ? p.slice(BASE.length - 1) : p)

const read = () => ({ path: norm(stripBase(window.location.pathname)), search: window.location.search })

export function Router({ children }) {
  const [loc, setLoc] = useState(read)
  useEffect(() => {
    const f = () => setLoc(read())
    window.addEventListener('popstate', f)
    return () => window.removeEventListener('popstate', f)
  }, [])
  const navigate = useCallback((to, { replace = false } = {}) => {
    window.history[replace ? 'replaceState' : 'pushState'](null, '', withBase(to))
    setLoc(read())
    if (!replace) window.scrollTo(0, 0)
  }, [])
  const value = useMemo(() => ({ ...loc, navigate, base: BASE }), [loc, navigate])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useRouter = () => useContext(Ctx)
export const useSearchParams = () => new URLSearchParams(useRouter().search)

export function matchRoute(pattern, path) {
  const a = pattern.split('/').filter(Boolean)
  const b = path.split('/').filter(Boolean)
  if (a.length !== b.length) return null
  const params = {}
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) params[a[i].slice(1)] = decodeURIComponent(b[i])
    else if (a[i] !== b[i]) return null
  }
  return params
}

export function Link({ to, children, onClick, ...rest }) {
  const { navigate } = useRouter()
  return (
    <a
      href={withBase(to)}
      {...rest}
      onClick={(e) => {
        onClick?.(e)
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
        e.preventDefault()
        navigate(to)
      }}
    >
      {children}
    </a>
  )
}
