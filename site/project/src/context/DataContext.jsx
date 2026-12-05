import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api/client.js'
import { site as siteDefaults } from '../data/site.js'
import { categories as mockCategories } from '../data/categories.js'
import { brands as mockBrands } from '../data/brands.js'
import { products as mockProducts } from '../data/products.js'
import { slides as mockSlides } from '../data/slides.js'
import { banners as mockBanners } from '../data/banners.js'

// داده‌ها از API می‌آیند. داده نمایشی (Mock) فقط در حالت توسعه (یا با VITE_ALLOW_MOCK=true) جایگزین می‌شود؛
// در سایت واقعی اگر سرور در دسترس نباشد، به‌جای نمایش قیمت‌های فیک، صفحهٔ خطا با «تلاش مجدد» نشان داده می‌شود.
const Ctx = createContext(null)
const ALLOW_MOCK = !!(import.meta.env?.DEV || import.meta.env?.VITE_ALLOW_MOCK === 'true')
const empty = { categories: [], brands: [], brandList: [], products: [], slides: [], banners: [], settings: null, campaigns: [] }
const mock = { categories: mockCategories, brands: mockBrands, products: mockProducts, slides: mockSlides, banners: mockBanners, brandList: mockBrands.map((name) => ({ name })), settings: null }

// همهٔ محصولات: نسخهٔ «سبک» (بدون توضیحات کامل/گالری/مشخصات که فقط صفحهٔ خود محصول لازم دارد) و صفحه‌ها هم‌زمان، نه پشت‌سرهم.
// (سرور پاسخ را فشرده و کش می‌کند؛ تا حدود چند هزار کالا همین روش کافی است.)
const PAGE = 500
async function fetchAllProducts() {
  // سقف ۱۰ ثانیه برای هر صفحه: درخت بارگذاری نباید پشت یک درخواست معلق بماند؛ پاسخ سرور فشرده و کش‌شده است
  const url = (page) => `/api/products?limit=${PAGE}&page=${page}&fields=lite`
  const first = await api(url(1), { timeout: 10000 })
  const pages = Math.min(Math.ceil(first.total / PAGE), 40)
  if (pages <= 1) return first.items
  const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => api(url(i + 2), { timeout: 10000 })))
  return first.items.concat(...rest.map((r) => r.items))
}
const jitter = (ms) => Math.round(ms * (0.75 + Math.random() * 0.5)) // پراکندن تلاش‌های مجدد؛ با برگشتن سرور همهٔ مرورگرها هم‌زمان هجوم نمی‌آورند

// دسته‌ها و محصولات ضروری‌اند؛ خطای برند/اسلاید/بنر/تنظیمات کل سایت را از کار نمی‌اندازد.
async function loadAll() {
  const soft = (path, fb) => api(path).catch(() => fb)
  const [categories, products, brands, slides, banners, settings, campaigns] = await Promise.all([
    api('/api/categories'), fetchAllProducts(), soft('/api/brands', []), soft('/api/slides', []), soft('/api/banners', []), soft('/api/settings', null), soft('/api/campaigns', []),
  ])
  return { categories, brands: brands.map((b) => b.name), brandList: brands, slides, banners, settings, products, campaigns }
}

export function DataProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', ...empty })
  const runRef = useRef(() => {})
  const refreshRef = useRef(async () => {})

  useEffect(() => {
    let off = false
    let timer
    const run = async (attempt = 0) => {
      clearTimeout(timer)
      try {
        const d = await loadAll()
        if (!off) setState({ status: 'api', ...d })
      } catch {
        if (off) return
        if (attempt < 2) { timer = setTimeout(() => run(attempt + 1), jitter(800 * (attempt + 1))); return }
        setState((s) => (s.status === 'api' ? s : ALLOW_MOCK ? { status: 'mock', ...mock } : { status: 'error', ...empty }))
        timer = setTimeout(() => run(0), jitter(20_000)) // تا برگشتن سرور تقریباً هر ۲۰ ثانیه دوباره تلاش می‌شود
      }
    }
    runRef.current = () => run(0)
    run()
    // قیمت‌ها با نرخ دلار عوض می‌شوند؛ هر ۵ دقیقه (و هنگام بازگشت به تب) کالاها و تنظیمات تازه می‌شود.
    let last = Date.now()
    const refresh = async () => {
      last = Date.now()
      try {
        const [settings, products] = await Promise.all([api('/api/settings'), fetchAllProducts()])
        if (!off) setState((s) => (s.status === 'api' ? { ...s, settings, products } : s))
      } catch { /* خطا نادیده: داده قبلی می‌ماند */ }
    }
    refreshRef.current = refresh
    const t = setInterval(() => { if (document.visibilityState === 'visible') refresh() }, 5 * 60_000) // تب پنهان کاتالوگ را دانلود نمی‌کند
    // با هر بازگشت به تب کل کاتالوگ دوباره دانلود نشود؛ فقط اگر بیش از ۲ دقیقه گذشته باشد
    const vis = () => { if (document.visibilityState === 'visible' && Date.now() - last > 120_000) refresh() }
    document.addEventListener('visibilitychange', vis)
    return () => { off = true; clearTimeout(timer); clearInterval(t); document.removeEventListener('visibilitychange', vis) }
  }, [])

  // تازه‌سازی سبکِ قیمت/موجودی چند کالا (مثلاً کالاهای سبد) بدون دانلود کل کاتالوگ
  const syncStock = useMemo(() => async (ids) => {
    const list = [...new Set(ids)].filter(Boolean).slice(0, 60)
    if (!list.length) return
    try {
      const rows = await api(`/api/stock?ids=${list.join(',')}`, { fresh: true })
      const m = new Map(rows.map((r) => [r.id, r]))
      setState((s) => (s.status !== 'api' ? s : { ...s, products: s.products.map((p) => { const r = m.get(p.id); return r ? { ...p, price: r.price, oldPrice: r.oldPrice, inStock: r.inStock, stock: r.stock, variants: r.variants } : p }) }))
    } catch { /* خطا نادیده: داده قبلی می‌ماند و سرور هنگام ثبت سفارش دوباره کنترل می‌کند */ }
  }, [])

  const value = useMemo(() => {
    const { status, products } = state
    const site = state.settings ? { ...siteDefaults, ...state.settings } : siteDefaults
    const bySlug = new Map(products.map((p) => [p.slug, p])) // جست‌وجوی O(1) به‌جای پیمایش همهٔ کالاها در هر رندر
    let notice = null
    if (site.showMockNotice) {
      if (status === 'mock') notice = 'سرور در دسترس نیست؛ داده‌ها نمایشی‌اند و ثبت سفارش غیرفعال است.'
      else if (status === 'api' && products.some((p) => p.isMock)) notice = 'نسخه آزمایشی: محصولات و قیمت‌ها نمایشی‌اند.'
    }
    return {
      ...state, site, loading: status === 'loading', online: status === 'api', error: status === 'error', notice, retry: () => runRef.current(), refresh: () => refreshRef.current(), syncStock,
      findProduct: (slug) => bySlug.get(slug),
      findCategory: (slug) => state.categories.find((c) => c.slug === slug) || state.categories.flatMap((c) => c.children || []).find((c) => c.slug === slug),
    }
  }, [state, syncStock])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
export const useData = () => useContext(Ctx)
