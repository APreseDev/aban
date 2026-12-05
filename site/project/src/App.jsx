import { lazy, Suspense, useEffect } from 'react'
import { useRouter, matchRoute, withBase } from './router.jsx'
import Header from './components/layout/Header.jsx'
import Footer from './components/layout/Footer.jsx'
import FloatingSupport from './components/layout/FloatingSupport.jsx'
import Home from './pages/Home.jsx'
import Shop from './pages/Shop.jsx'
import Product from './pages/Product.jsx'
import Cart from './pages/Cart.jsx'
import About from './pages/About.jsx'
import Faq from './pages/Faq.jsx'
import Rules from './pages/Rules.jsx'
import Privacy from './pages/Privacy.jsx'
import Wishlist from './pages/Wishlist.jsx'
import Brands from './pages/Brands.jsx'
import Contact from './pages/Contact.jsx'
import NotFound from './pages/NotFound.jsx'
// پنل مدیریت فقط برای مدیران لازم است؛ با lazy بودن، کد آن از chunk اصلی سایت جدا می‌شود
const AdminApp = lazy(() => import('./admin/AdminApp.jsx'))
import Auth from './pages/Auth.jsx'
import Account from './pages/Account.jsx'
import TrackOrder from './pages/TrackOrder.jsx'
import Unsubscribe from './pages/Unsubscribe.jsx'
import Offline from './pages/Offline.jsx'
import Pay from './pages/Pay.jsx'
import PayFake from './pages/PayFake.jsx'
import PayReturn from './pages/PayReturn.jsx'
import Invoice from './pages/Invoice.jsx'
import OtpAuth from './pages/OtpAuth.jsx'
import Compare from './pages/Compare.jsx'
import Returns from './pages/Returns.jsx'
import { Blog, Article } from './pages/Blog.jsx'
import { Partner, Materials, Rfq } from './pages/B2b.jsx'
import { Calculators, Warranty, Service } from './pages/Tasisat.jsx'
import CompareBar from './components/shop/CompareBar.jsx'
import CartSync from './components/shop/CartSync.jsx'
import { Container, Button } from './components/ui/index.jsx'
import { useData } from './context/DataContext.jsx'
import { applySeo, useSeo } from './utils/seo.js'
import { categoryPath } from './data/categories.js'

function Category({ parent, child }) {
  const { findCategory, site } = useData()
  const c = findCategory(parent)
  const sub = c?.children?.find((x) => x.slug === child)
  const cat = sub || c
  const seo = cat && !(child && !sub) ? {
    title: `${cat.name} | ${site.name}`, description: `خرید آنلاین ${cat.name} با قیمت روز از ${site.name}؛ مشاهده مشخصات، موجودی و ثبت سفارش`, siteName: site.name, image: cat.image || undefined,
    jsonLd: { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'فروشگاه', item: `${window.location.origin}${withBase('/shop/')}` }, ...(sub ? [{ '@type': 'ListItem', position: 2, name: c.name, item: window.location.origin + withBase(categoryPath(c.slug)) }] : []), { '@type': 'ListItem', position: sub ? 3 : 2, name: cat.name }] },
  } : { title: `صفحه یافت نشد | ${site.name}`, description: '', noindex: true, siteName: site.name }
  useSeo(seo)
  if (!c || (child && !sub)) return <NotFound />
  if (sub) return <Shop category={sub.slug} parent={c} title={sub.name} />
  return <Shop category={c.slug} title={c.name} />
}

const routes = [
  ['/', () => <Home />, null],
  ['/shop/', () => <Shop />, 'فروشگاه'],
  ['/blog/', () => <Blog />, null, true],
  ['/blog/:slug/', (p) => <Article key={p.slug} slug={p.slug} />, null, true],
  ['/cart/', () => <Cart />, 'سبد خرید'],
  ['/about-us/', () => <About />, 'درباره ما'],
  ['/faq/', () => <Faq />, 'پرسش‌های متداول'],
  ['/rules/', () => <Rules />, 'قوانین و مقررات'],
  ['/privacy/', () => <Privacy />, 'حریم خصوصی'],
  ['/wishlist/', () => <Wishlist />, 'علاقه‌مندی‌ها'],
  ['/brand/', () => <Brands />, 'برندها'],
  ['/contact/', () => <Contact />, 'تماس با ما'],
  ['/login/', () => <Auth mode="login" />, 'ورود'],
  ['/register/', () => <Auth mode="register" />, 'ثبت‌نام'],
  ['/account/', () => <Account />, 'حساب کاربری'],
  ['/track-order/', () => <TrackOrder />, 'پیگیری سفارش'],
  ['/unsubscribe/', () => <Unsubscribe />, 'لغو عضویت پیام‌های تبلیغاتی'],
  ['/offline/', () => <Offline />, 'اتصال برقرار نیست'],
  ['/login/otp/', () => <OtpAuth mode="login" />, 'ورود با پیامک'],
  ['/forgot/', () => <OtpAuth mode="reset" />, 'فراموشی رمز'],
  ['/compare/', () => <Compare />, 'مقایسه محصولات'],
  ['/returns/', () => <Returns />, 'مرجوعی'],
  ['/partner/', () => <Partner />, 'همکاری و قیمت ویژه'],
  ['/materials/', () => <Materials />, 'آپلود لیست متریال'],
  ['/rfq/', () => <Rfq />, 'درخواست قیمت پروژه'],
  ['/calculators/', () => <Calculators />, 'ماشین‌حساب تاسیساتی'],
  ['/warranty/', () => <Warranty />, 'ثبت و استعلام گارانتی'],
  ['/service/', () => <Service />, 'درخواست نصب و تعمیر'],
  ['/pay/', () => <Pay />, 'پرداخت سفارش'],
  ['/pay/fake/', () => <PayFake kind="payment" />, 'شبیه‌ساز درگاه'],
  ['/pay/dana-fake/', () => <PayFake kind="installment" />, 'شبیه‌ساز دانا'],
  ['/pay/return/', () => <PayReturn />, 'نتیجه پرداخت'],
  ['/invoice/', () => <Invoice kind="invoice" />, 'فاکتور'],
  ['/proforma/', () => <Invoice kind="proforma" />, 'پیش‌فاکتور'],
  // عنوان و توضیحات این دو را خود صفحه (با نام محصول/دسته) تنظیم می‌کند
  ['/product-category/:parent/', (p) => <Category {...p} />, null, true],
  ['/product-category/:parent/:child/', (p) => <Category {...p} />, null, true],
  ['/product/:slug/', (p) => <Product key={p.slug} {...p} />, null, true],
]
const PRIVATE = new Set(['/cart/', '/login/', '/register/', '/account/', '/track-order/', '/wishlist/', '/login/otp/', '/forgot/', '/returns/', '/partner/', '/materials/', '/rfq/', '/warranty/', '/service/', '/compare/', '/pay/', '/pay/fake/', '/pay/dana-fake/', '/pay/return/', '/invoice/', '/proforma/', '/unsubscribe/'])

function ErrorScreen() {
  const { retry } = useData()
  return (
    <Container className="py-20 text-center">
      <p className="text-[40px]" aria-hidden>⚠</p>
      <h1 className="mt-2 text-[20px] font-semibold">ارتباط با فروشگاه برقرار نشد</h1>
      <p className="mx-auto mt-2 max-w-md text-[14px] leading-7 text-muted">اتصال اینترنت خود را بررسی کنید و دوباره تلاش کنید. اگر مشکل ادامه داشت، از بخش تماس با ما با فروشگاه در ارتباط باشید.</p>
      <div className="mt-6"><Button onClick={retry}>تلاش مجدد</Button></div>
    </Container>
  )
}

// کارت ۵.۴ — تحلیل بازدید: اسکریپت گوگل فقط با شناسهٔ معتبرِ تنظیم‌شده در پنل بارگذاری می‌شود؛
// بدون مقدار، هیچ درخواست بیرونی نمی‌رود. کد تأیید Search Console هم فقط با الگوی امن تزریق می‌شود.
function Analytics() {
  const { site } = useData()
  const { path } = useRouter()
  const gid = typeof site.gaMeasurementId === 'string' ? site.gaMeasurementId.trim() : ''
  const gsc = typeof site.gscVerification === 'string' ? site.gscVerification.trim() : ''
  useEffect(() => {
    if (path.startsWith('/admin')) return
    if (/^[A-Za-z0-9_-]{10,80}$/.test(gsc) && !document.head.querySelector('meta[name="google-site-verification"]')) {
      const m = document.createElement('meta')
      m.name = 'google-site-verification'
      m.content = gsc
      document.head.append(m)
    }
    if (/^G-[A-Z0-9]{4,20}$/.test(gid) && !document.head.querySelector('script[data-ga="1"]')) {
      const s = document.createElement('script')
      s.async = true
      s.src = `https://www.googletagmanager.com/gtag/js?id=${gid}`
      s.setAttribute('data-ga', '1')
      document.head.append(s)
      const c = document.createElement('script')
      c.setAttribute('data-ga', '1')
      c.text = `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${gid}')`
      document.head.append(c)
    }
  }, [gid, gsc, path])
  return null
}

function Site() {
  const { path } = useRouter()
  const { loading, error, site } = useData()
  useEffect(() => {
    // کارت ۶.۶ — ثبت سرویس‌ورکر (اعلان وب + رفتار آفلاین محدود)؛ در محیط‌های بدون SW خطا نادیده گرفته می‌شود
    if ('serviceWorker' in navigator) navigator.serviceWorker.register(withBase('/sw.js')).catch(() => {})
  }, [])
  let el = <NotFound />, title = null, managed = false, matched = false
  for (const [pattern, render, t, own] of routes) {
    const params = matchRoute(pattern, path)
    if (params) { el = render(params); title = t; managed = !!own; matched = true; break }
  }
  useEffect(() => {
    if (managed || !matched) return // محصول/دسته/۴۰۴ خودشان سئو را تنظیم می‌کنند
    const d = { '/': site.tagline, '/about-us/': `آشنایی با ${site.name}، سابقه و حوزه فعالیت`, '/faq/': `پاسخ پرسش‌های متداول درباره خرید، ارسال و ضمانت در ${site.name}`, '/rules/': `قوانین و مقررات خرید از ${site.name}`, '/privacy/': `حریم خصوصی و نحوهٔ نگهداری اطلاعات مشتریان ${site.name}`, '/brand/': `برندهای عرضه‌شده در ${site.name}`, '/contact/': `اطلاعات تماس و نشانی ${site.name}`, '/track-order/': `پیگیری سفارش در ${site.name}` }[path] || `${site.name}؛ ${site.tagline}`
    const origin = window.location.origin + withBase('/').replace(/\/$/, '')
    const org = path === '/' ? [{
      '@context': 'https://schema.org', '@type': 'Store', name: site.name, description: site.tagline, url: origin + '/',
      ...(site.logo ? { logo: site.logo } : {}), ...(site.address ? { address: { '@type': 'PostalAddress', streetAddress: site.address, addressCountry: 'IR' } } : {}),
      ...(site.phones?.[0] ? { telephone: site.phones[0] } : {}), ...(site.hours ? { openingHours: site.hours } : {}),
    }, { '@context': 'https://schema.org', '@type': 'WebSite', name: site.name, url: origin + '/', potentialAction: { '@type': 'SearchAction', target: `${origin}/shop/?q={search_term_string}`, 'query-input': 'required name=search_term_string' } }] : null
    applySeo({ title: title ? `${title} | ${site.name}` : `${site.name} | ${site.tagline}`, description: d, siteName: site.name, noindex: PRIVATE.has(path), jsonLd: org })
  }, [path, title, site, managed, matched])
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-2">پرش به محتوا</a>
      <div className="print:hidden"><Header /></div>
      <main id="main">{loading ? <p role="status" className="py-24 text-center text-muted">در حال بارگذاری…</p> : error ? <ErrorScreen /> : el}</main>
      <div className="print:hidden"><Footer /></div>
      <FloatingSupport />
      <Analytics />
      <CompareBar />
      <CartSync />
    </>
  )
}

export default function App() {
  const { path } = useRouter()
  if (path.startsWith('/admin')) return <Suspense fallback={<p role="status" className="py-24 text-center text-muted">در حال بارگذاری…</p>}><AdminApp /></Suspense>
  return <Site />
}
