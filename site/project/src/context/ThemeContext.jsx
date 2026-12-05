import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

// کارت ۷.۵ — حالت روشن/تاریک: انتخاب کاربر در localStorage می‌ماند و با data-theme روی <html> اعمال می‌شود.
// پالت تاریک فقط متغیرهای رنگ را عوض می‌کند (styles/index.css)؛ ساختار و چیدمان RTL دست نمی‌خورد.
const KEY = 'aban-theme'
const read = () => { try { const v = localStorage.getItem(KEY); return v === 'dark' ? 'dark' : 'light' } catch { return 'light' } }

const Ctx = createContext(null)

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(read)
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try { localStorage.setItem(KEY, theme) } catch { /* حافظه در دسترس نیست */ }
  }, [theme])
  const toggle = useCallback(() => setTheme((t) => (t === 'dark' ? 'light' : 'dark')), [])
  const value = useMemo(() => ({ theme, toggle, dark: theme === 'dark' }), [theme, toggle])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
export const useTheme = () => useContext(Ctx)
