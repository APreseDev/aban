import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

// کارت ۷.۵ — ساختار چندزبانه: فرهنگ لغت با کلید، پیش‌فرض فارسی (RTL)؛ زبان‌های جدید فقط یک شیء اضافه می‌کنند.
// کلیدی که در زبان فعلی نیست به فارسی برمی‌گردد؛ فارسی همیشه کامل است. با تغییر زبان، lang و dir روی <html>
// تنظیم می‌شود (fa = rtl) — چیدمان با ویژگی‌های منطقی (ps-/pe-/start-/end-) نوشته شده و LTR هم بی‌ریختگی ندارد.
// ترجمهٔ کامل همهٔ صفحه‌ها تدریجی است؛ هر رشته‌ای که کلید نداشته باشد همان متن فارسی را نشان می‌دهد.

const fa = {
  'nav.home': 'خانه',
  'nav.shop': 'فروشگاه',
  'nav.about': 'درباره ما',
  'nav.contact': 'تماس با ما',
  'nav.track': 'پیگیری سفارشات',
  'nav.store': 'فروشگاه حضوری',
  'top.account': 'حساب کاربری',
  'top.login': 'ورود / ثبت‌نام',
  'top.wishlist': 'علاقه‌مندی‌ها',
  'top.theme': 'حالت نمایش',
  'top.lang': 'زبان',
  'top.search': 'جستجو',
  'top.searchPlaceholder': 'جستجو در محصولات...',
}

const en = {
  'nav.home': 'Home',
  'nav.shop': 'Shop',
  'nav.about': 'About us',
  'nav.contact': 'Contact us',
  'nav.track': 'Track orders',
  'nav.store': 'Physical store',
  'top.account': 'Account',
  'top.login': 'Sign in / Register',
  'top.wishlist': 'Wishlist',
  'top.theme': 'Display mode',
  'top.lang': 'Language',
  'top.search': 'Search',
  'top.searchPlaceholder': 'Search products...',
}

export const LANGS = [
  { code: 'fa', name: 'فارسی', dir: 'rtl' },
  { code: 'en', name: 'English', dir: 'ltr' },
]
const DICTS = { fa, en }
const KEY = 'aban-lang'
const read = () => { try { const v = localStorage.getItem(KEY); return DICTS[v] ? v : 'fa' } catch { return 'fa' } }

const Ctx = createContext(null)

export function LangProvider({ children }) {
  const [lang, setLang] = useState(read)
  useEffect(() => {
    const meta = LANGS.find((l) => l.code === lang) || LANGS[0]
    document.documentElement.lang = meta.code
    document.documentElement.dir = meta.dir
    try { localStorage.setItem(KEY, lang) } catch { /* حافظه در دسترس نیست */ }
  }, [lang])
  const t = useCallback((key, fallback) => DICTS[lang]?.[key] ?? DICTS.fa[key] ?? fallback ?? key, [lang])
  const value = useMemo(() => ({ lang, setLang, t, dir: lang === 'fa' ? 'rtl' : 'ltr', langs: LANGS }), [lang, t])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
export const useLang = () => useContext(Ctx)
