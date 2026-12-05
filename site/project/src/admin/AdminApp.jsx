import { useCallback, useEffect, useState } from 'react'
import { Link, useRouter } from '../router.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { btn, Field, Input, Toast, useToast } from './kit.jsx'
import Crud from './Crud.jsx'
import Products from './Products.jsx'
import Settings from './Settings.jsx'
import Rate from './Rate.jsx'
import Instagram from './Instagram.jsx'
import Dashboard from './Dashboard.jsx'
import Inventory from './Inventory.jsx'
import { Orders, Messages, Reviews, Users } from './Lists.jsx'
import { Questions, Returns, Files, Notifications } from './Support.jsx'
import { Marketing } from './Marketing.jsx'
import { Push } from './Push.jsx'
import { Wallet } from './Wallet.jsx'
import { Errors } from './Errors.jsx'
import Audit from './Audit.jsx'
import Tickets from './Tickets.jsx'
import { Partners, Rfqs, Warranties, Services } from './B2b.jsx'
import { slideCfg, bannerCfg, categoryCfg, brandCfg, couponCfg, articleCfg, campaignCfg } from './configs.jsx'
import { can, NAV_PERM, ROLE_NAMES } from './perms.js'

const nav = [
  ['', 'داشبورد'], ['products', 'محصولات'], ['inventory', 'موجودی'], ['categories', 'دسته‌بندی‌ها'], ['brands', 'برندها'], ['slides', 'اسلایدر'], ['banners', 'بنرها'], ['campaigns', 'فروش ویژه'], ['marketing', 'پیام تبلیغاتی'], ['push', 'اعلان وب'], ['wallet', 'کیف پول'], ['articles', 'وبلاگ'],
  ['rate', 'نرخ دلار'], ['instagram', 'اینستاگرام'], ['orders', 'سفارش‌ها'], ['returns', 'مرجوعی‌ها'], ['partners', 'همکاران'], ['rfqs', 'درخواست قیمت'], ['warranties', 'گارانتی‌ها'], ['services', 'نصب و تعمیر'], ['questions', 'پرسش و پاسخ'], ['files', 'کاتالوگ و دیتاشیت'], ['notifications', 'پیامک و ایمیل‌ها'], ['coupons', 'کد تخفیف'], ['messages', 'پیام‌ها'], ['reviews', 'نظرات'], ['users', 'کاربران'], ['audit', 'تاریخچه تغییرات'], ['errors', 'پایش خطا'], ['tickets', 'تیکت‌ها'], ['settings', 'تنظیمات سایت'],
]

function Login() {
  const { login, logout } = useAuth()
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try {
      const u = await login(phone, password)
      if (u.role !== 'admin') { logout(); setErr('این حساب دسترسی مدیر ندارد.') }
    } catch (x) { setErr(x.status === 0 ? 'سرور در دسترس نیست. بک‌اند را اجرا کنید.' : x.message) } finally { setBusy(false) }
  }
  return (
    <div className="grid min-h-screen place-items-center bg-snow p-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-xl bg-white p-6 shadow-raised" noValidate>
        <p className="text-[22px] font-bold text-primary">آبان</p>
        <h1 className="mb-4 text-[16px] font-semibold">ورود به پنل مدیریت</h1>
        <div className="grid gap-3">
          <Field label="شماره موبایل"><Input dir="ltr" inputMode="numeric" autoComplete="username" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
          <Field label="رمز عبور"><Input dir="ltr" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          {err && <p role="alert" className="text-[12px] text-primary">{err}</p>}
          <button type="submit" className={btn.primary} disabled={busy}>{busy ? 'در حال ورود…' : 'ورود'}</button>
          <Link to="/" className="text-center text-[12px] text-primary hover:underline">بازگشت به سایت</Link>
        </div>
      </form>
    </div>
  )
}

export default function AdminApp() {
  const { path, navigate } = useRouter()
  const { token, user, checking, logout } = useAuth()
  const [tick, setTick] = useState(0)
  const [toast, show] = useToast()
  const bump = useCallback(() => setTick((t) => t + 1), [])

  useEffect(() => { document.title = 'پنل مدیریت | آبان'; const m = document.createElement('meta'); m.name = 'robots'; m.content = 'noindex'; document.head.append(m); return () => m.remove() }, [])
  if (checking) return <p role="status" className="p-10 text-center text-muted">در حال بررسی ورود…</p>
  if (!token || !user || user.role !== 'admin') return <Login />

  const section = path.replace(/^\/admin\/?/, '').split('/')[0]
  // کارت ۴.۴ — مجوزها از سرور می‌آیند (user.perms)؛ منو و صفحه فقط بر اساس همان فهرست نمایش داده می‌شوند.
  // اعمال واقعی همیشه سمت سرور است: درخواستِ بدون مجوز همان‌جا 403 می‌گیرد.
  const perms = user.perms || []
  const staffRole = user.staffRole || null
  const allowed = can(perms, NAV_PERM[section] ?? '')
  const props = { token, toast: show, onChanged: bump, perms, staffRole }
  const page = !allowed ? (
    <p className="rounded-md bg-gold/20 p-4 text-[13px]">شما مجوز این بخش را ندارید. در صورت نیاز، با مدیر کل تماس بگیرید.</p>
  ) : {
    '': <Dashboard token={token} tick={tick} />, products: <Products {...props} />, inventory: <Inventory {...props} />, categories: <Crud key="c" cfg={categoryCfg} {...props} />, brands: <Crud key="b" cfg={brandCfg} {...props} />,
    slides: <Crud key="s" cfg={slideCfg} {...props} />, banners: <Crud key="n" cfg={bannerCfg} {...props} />, campaigns: <Crud key="cmp" cfg={campaignCfg} {...props} />, marketing: <Marketing {...props} />, push: <Push {...props} />, wallet: <Wallet {...props} />, articles: <Crud key="art" cfg={articleCfg} {...props} />, orders: <Orders {...props} />, returns: <Returns {...props} />, partners: <Partners {...props} />, rfqs: <Rfqs {...props} />, warranties: <Warranties {...props} />, services: <Services {...props} />, questions: <Questions {...props} />, files: <Files {...props} />, notifications: <Notifications {...props} />, coupons: <Crud key="cp" cfg={couponCfg} {...props} />, messages: <Messages {...props} />, reviews: <Reviews {...props} />, users: <Users {...props} />, audit: <Audit {...props} />, errors: <Errors {...props} />, tickets: <Tickets {...props} />, settings: <Settings {...props} />, rate: <Rate {...props} />, instagram: <Instagram {...props} />,
  }[section]

  return (
    <div className="min-h-screen bg-snow md:flex">
      <aside className="bg-charcoal text-white md:min-h-screen md:w-56 md:shrink-0">
        <div className="flex items-center justify-between px-4 py-3 md:block">
          <p className="text-[18px] font-bold">آبان <span className="text-[12px] font-normal opacity-70">مدیریت</span></p>
          <p className="hidden pt-1 text-[11px] opacity-60 md:block">{user.name}{staffRole && <span className="block opacity-80">نقش: {ROLE_NAMES[staffRole] || staffRole}</span>}</p>
        </div>
        <nav aria-label="منوی مدیریت" className="flex gap-1 overflow-x-auto px-2 pb-2 md:block md:space-y-0.5 md:overflow-visible md:pb-0">
          {nav.filter(([to]) => can(perms, NAV_PERM[to] ?? '')).map(([to, label]) => (
            <Link key={to} to={`/admin/${to ? to + '/' : ''}`} aria-current={section === to ? 'page' : undefined}
              className={`block whitespace-nowrap rounded-md px-3 py-2 text-[13px] transition-colors ${section === to ? 'bg-white/15 font-semibold' : 'hover:bg-white/10'}`}>{label}</Link>))}
        </nav>
        <div className="hidden space-y-1 px-2 pt-4 md:block">
          <Link to="/" className="block rounded-md px-3 py-2 text-[13px] hover:bg-white/10">مشاهده سایت ↗</Link>
          <button type="button" onClick={logout} className="block w-full rounded-md px-3 py-2 text-start text-[13px] hover:bg-white/10">خروج</button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-4 md:p-6" id="admin-main">
        {page || <p>صفحه پیدا نشد. <button type="button" className="text-primary underline" onClick={() => navigate('/admin/')}>داشبورد</button></p>}
        <div className="mt-6 md:hidden"><button type="button" onClick={logout} className={btn.ghost}>خروج</button></div>
      </main>
      <Toast toast={toast} />
    </div>
  )
}
