import { useEffect, useRef, useState } from 'react'
import { Container, PageTitle, Button } from '../components/ui/index.jsx'
import { Link, withBase } from '../router.jsx'
import { useCart } from '../context/CartContext.jsx'
import { useData } from '../context/DataContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { partnerPrice } from '../utils/partner.js'
import { api, assetUrl } from '../api/client.js'
import { formatPrice, toFa, faDigits, lowStockText } from '../utils/format.js'
import OrderDetails from '../components/shop/OrderDetails.jsx'
import InstallmentTable from '../components/shop/InstallmentTable.jsx'
import TestBadge from '../components/shop/TestBadge.jsx'
import { writeLast } from './PayReturn.jsx'

const inp = 'h-10 w-full rounded-md border border-silver bg-white px-3 text-[14px] focus:border-primary'
const digits = (x) => String(x).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))

function Radio({ name, value, cur, onChange, children }) {
  return (
    <label className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-[13px] transition-colors duration-200 ${cur === value ? 'border-primary bg-primary/5 text-primary' : 'border-silver'}`}>
      <input type="radio" name={name} className="sr-only" checked={cur === value} onChange={() => onChange(value)} />
      <span aria-hidden className={`h-3.5 w-3.5 rounded-full border-2 ${cur === value ? 'border-primary bg-primary' : 'border-silver'}`} />{children}
    </label>
  )
}

function Checkout({ items, opts, payable, onDone }) {
  const { user, token } = useAuth()
  const { site, syncStock } = useData()
  const idem = useRef(null) // {sig, key}: کلید یکتای سفارش؛ تکرار همان درخواست (دوبار کلیک/قطع و وصل) سفارش دوباره نمی‌سازد
  const { shipMethod, setShipMethod, payment, setPayment, coupon, subtotal, quotes, setQuotes, points } = opts
  const prov = site.providers || {}
  const [months, setMonths] = useState(null)
  const [buyer, setBuyer] = useState({ company: '', economicCode: '', nationalId: '' })
  const [showBuyer, setShowBuyer] = useState(false)
  const [f, setF] = useState({ name: user?.name || '', phone: user?.phone || '', email: '', province: '', city: '', postal: '', address: '', note: '' })
  const [err, setErr] = useState({})
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (user) setF((s) => ({ ...s, name: s.name || user.name, phone: s.phone || user.phone })) }, [user])
  // نشانی آخرین سفارش کاربر واردشده، به‌عنوان پیش‌فرض فرم پر می‌شود
  useEffect(() => {
    if (!token) return
    let off = false
    api('/api/orders/mine', { token }).then((list) => {
      const o = list?.[0]
      if (off || !o) return
      setF((s) => ({ ...s, province: s.province || o.province || '', city: s.city || o.city || '', postal: s.postal || o.postal || '', address: s.address || (o.address === 'تحویل حضوری از فروشگاه' ? '' : o.address) || '' }))
    }).catch(() => {})
    return () => { off = true }
  }, [token])
  const on = (k) => (e) => { setF({ ...f, [k]: e.target.value }); if (err[k]) setErr({ ...err, [k]: undefined }) }
  const pickup = shipMethod === 'pickup'

  // کارت ۴.۷ — پیش‌نمایش هزینهٔ ارسال از سرور (ارائه‌دهندهٔ قابل تعویض)؛ با تأخیر کوتاه تا تایپِ نشانی
  useEffect(() => {
    if (typeof setQuotes !== 'function') return undefined
    let off = false
    const h = setTimeout(() => {
      api('/api/shipping/quote', { method: 'POST', body: { subtotal, province: f.province, city: f.city } })
        .then((r) => { if (!off) setQuotes(r) })
        .catch(() => { if (!off) setQuotes((q) => q ?? null) }) // پیش‌نمایش شکست خورد؛ همان نمایش قدیمی می‌ماند
    }, 300)
    return () => { off = true; clearTimeout(h) }
  }, [subtotal, f.province, f.city, setQuotes])
  // اگر روشِ انتخاب‌شده دیگر پیشنهاد نشود (یا تحویل حضوری در تنظیمات موجود نباشد)، اولین روشِ معتبر انتخاب می‌شود
  useEffect(() => {
    const offers = (quotes?.offers || []).filter((o) => o.available !== false && (o.method !== 'pickup' || site.address))
    if (offers.length && !offers.some((o) => o.method === shipMethod)) setShipMethod?.(offers[0].method)
  }, [quotes, site.address, shipMethod, setShipMethod])

  const submit = async (e) => {
    e.preventDefault(); setMsg('')
    const n = {}
    if (!f.name.trim()) n.name = 'نام را وارد کنید.'
    if (!/^09\d{9}$/.test(digits(f.phone).replace(/[\s-]/g, ''))) n.phone = 'شماره موبایل معتبر وارد کنید (مثال: 09123456789).'
    if (!f.city.trim()) n.city = 'شهر را وارد کنید.'
    if (f.postal.trim() && !/^\d{10}$/.test(digits(f.postal).replace(/[\s-]/g, ''))) n.postal = 'کد پستی باید ۱۰ رقم باشد.'
    if (!pickup && f.address.trim().length < 8) n.address = 'نشانی را کامل‌تر وارد کنید.'
    if (payment === 'installment' && !months) n.installmentMonths = 'مدت اقساط را انتخاب کنید.'
    setErr(n)
    if (Object.keys(n).length) { setMsg('لطفاً خطاهای فرم را اصلاح کنید.'); return }
    setBusy(true)
    try {
      const body = { customer: { ...f, ...buyer }, shipMethod, payment, installmentMonths: payment === 'installment' ? months : undefined, coupon: coupon?.code || undefined, points: Number(points) > 0 ? Number(points) : undefined, wallet: Number(opts.wallet) > 0 ? Number(opts.wallet) : undefined, items: items.map((i) => ({ productId: i.productId, variantId: i.variantId, qty: i.qty })) }
      const sig = JSON.stringify(body)
      if (idem.current?.sig !== sig) idem.current = { sig, key: (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`) }
      const order = await api('/api/orders', { method: 'POST', token: token || undefined, body, timeout: 20000, headers: { 'Idempotency-Key': idem.current.key } })
      idem.current = null
      writeLast({ code: order.code, phone: digits(f.phone).replace(/[\s-]/g, '') })
      // پرداخت آنلاین/اقساطی: مستقیم به درگاه (در حالت آزمایشی: شبیه‌ساز) می‌رویم
      if (payment !== 'cash') {
        try {
          const r = await api('/api/payments/start', { method: 'POST', token: token || undefined, timeout: 30000, body: { code: order.code, phone: digits(f.phone).replace(/[\s-]/g, ''), method: payment, months: payment === 'installment' ? months : undefined } })
          onDone(order, f, { redirecting: true }); window.location.assign(withBase(r.redirectUrl)); return
        } catch (x) { onDone(order, f, { payError: x.message }); return }
      }
      onDone(order, f)
    } catch (x) {
      if (x.status && x.status < 500) idem.current = null // خطای معتبرِ سرور (موجودی، اعتبارسنجی…): تلاش بعدی یک سفارش تازه است؛ فقط قطع ارتباط/خطای سرور با همان کلید تکرار می‌شود
      setErr(x.details || {})
      setMsg(x.details ? 'لطفاً خطاهای فرم را اصلاح کنید.' : x.message)
      if (x.status === 409) syncStock?.(items.map((i) => i.productId)) // موجودی تغییر کرده؛ فقط همین کالاها (نه کل کاتالوگ) تازه می‌شوند
    } finally { setBusy(false) }
  }

  const field = (k, label, props = {}) => (
    <div>
      <label htmlFor={`o-${k}`} className="mb-1 block text-[13px] font-medium">{label}</label>
      <input id={`o-${k}`} value={f[k]} onChange={on(k)} aria-invalid={!!err[k]} aria-describedby={err[k] ? `o-${k}-e` : undefined} className={inp} {...props} />
      {err[k] && <p id={`o-${k}-e`} className="mt-1 text-[12px] text-primary">{err[k]}</p>}
    </div>
  )

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <h2 className="border-s-4 border-ink ps-2 text-[15px] font-semibold">مشخصات تحویل</h2>
      {field('name', 'نام و نام خانوادگی')}
      {field('phone', 'شماره موبایل', { dir: 'ltr', inputMode: 'tel', placeholder: '09123456789' })}
      {field('email', 'ایمیل (اختیاری؛ برای اعلان وضعیت سفارش)', { dir: 'ltr', type: 'email', inputMode: 'email', autoComplete: 'email' })}
      <fieldset>
        <legend className="mb-1 flex items-center gap-2 text-[13px] font-medium">روش ارسال {quotes?.provider?.test && <TestBadge />}</legend>
        <div className="grid gap-2">
          {(quotes?.offers || [{ method: 'post', label: 'ارسال به نشانی شما' }]).filter((o) => o.available !== false && (o.method !== 'pickup' || site.address)).map((o) => (
            <Radio key={o.method} name="ship" value={o.method} cur={shipMethod} onChange={setShipMethod}>
              {o.method === 'pickup' ? 'تحویل حضوری از فروشگاه (بدون هزینه ارسال)' : <>{o.label}{o.eta ? <span className="text-muted"> — {o.eta}</span> : null}</>}
            </Radio>
          ))}
        </div>
        {quotes?.fallback && <p className="mt-1 text-[12px] text-muted">سرویس محاسبهٔ ارسال در دسترس نیست؛ هزینهٔ پایهٔ فروشگاه نمایش داده می‌شود.</p>}
      </fieldset>
      <div className="grid grid-cols-2 gap-3">{field('province', 'استان (اختیاری)')}{field('city', 'شهر')}</div>
      {!pickup && <>
        {field('postal', 'کد پستی (اختیاری)', { dir: 'ltr', inputMode: 'numeric', placeholder: '۱۰ رقم' })}
        <div>
          <label htmlFor="o-address" className="mb-1 block text-[13px] font-medium">نشانی کامل</label>
          <textarea id="o-address" rows={3} value={f.address} onChange={on('address')} aria-invalid={!!err.address} className={`${inp} h-auto py-2`} />
          {err.address && <p className="mt-1 text-[12px] text-primary">{err.address}</p>}
        </div>
      </>}
      {field('note', 'توضیحات (اختیاری)')}
      <div>
        <button type="button" onClick={() => setShowBuyer(!showBuyer)} aria-expanded={showBuyer} className="text-[13px] text-primary hover:underline">{showBuyer ? '− ' : '+ '}خرید به نام شرکت (فاکتور رسمی)</button>
        {showBuyer && <div className="mt-2 space-y-2">
          <input aria-label="نام شرکت" placeholder="نام شرکت" value={buyer.company} onChange={(e) => setBuyer({ ...buyer, company: e.target.value })} className={inp} />
          <input aria-label="کد اقتصادی" dir="ltr" inputMode="numeric" placeholder="کد اقتصادی (۱۲ یا ۱۴ رقم)" value={buyer.economicCode} onChange={(e) => setBuyer({ ...buyer, economicCode: e.target.value })} className={inp} />
          <input aria-label="شناسه ملی" dir="ltr" inputMode="numeric" placeholder="شناسه ملی (۱۰ یا ۱۱ رقم)" value={buyer.nationalId} onChange={(e) => setBuyer({ ...buyer, nationalId: e.target.value })} className={inp} />
          {(err.economicCode || err.nationalId) && <p className="text-[12px] text-primary">{err.economicCode || err.nationalId}</p>}
        </div>}
      </div>
      <fieldset>
        <legend className="mb-1 flex items-center gap-2 text-[13px] font-medium">روش پرداخت {(prov.payment?.test || prov.installment?.test) && <TestBadge />}</legend>
        <div className="grid gap-2">
          <Radio name="pay" value="cash" cur={payment} onChange={setPayment}>نقدی (هماهنگی تلفنی)</Radio>
          {site.onlinePayment !== false && <Radio name="pay" value="online" cur={payment} onChange={setPayment}>پرداخت آنلاین</Radio>}
          {site.installmentPayment !== false && <Radio name="pay" value="installment" cur={payment} onChange={setPayment}>اقساطی (دانا)</Radio>}
        </div>
        {payment === 'installment' && <div className="mt-2"><InstallmentTable amount={payable} selected={months} onSelect={(m) => { setMonths(m); if (err.installmentMonths) setErr({ ...err, installmentMonths: undefined }) }} />{err.installmentMonths && <p role="alert" className="mt-1 text-[12px] text-primary">{err.installmentMonths}</p>}</div>}
        {payment === 'cash' && <p className="mt-1 text-[12px] leading-6 text-muted">پس از ثبت سفارش، همکاران ما برای تأیید و هماهنگی پرداخت با شما تماس می‌گیرند.</p>}
      </fieldset>
      <Button type="submit" className="w-full" disabled={busy}>{busy ? 'در حال ثبت…' : 'ثبت سفارش'}</Button>
      {msg && <p role="alert" className="text-[13px] text-primary">{msg}</p>}
    </form>
  )
}

// پیش‌فاکتور: قیمت‌گذاری سمت سرور بدون ثبت سفارش و بدون کسر موجودی
function Proforma({ items, shipMethod, coupon }) {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ name: user?.name || '', phone: user?.phone || '', company: '', economicCode: '', nationalId: '' })
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const on = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const go = async (e) => {
    e.preventDefault(); setMsg('')
    if (!f.name.trim() || !/^09\d{9}$/.test(digits(f.phone).replace(/[\s-]/g, ''))) { setMsg('نام و شماره موبایل معتبر را وارد کنید.'); return }
    setBusy(true)
    try {
      const r = await api('/api/proformas', { method: 'POST', body: { customer: f, shipMethod, coupon: coupon?.code || undefined, items: items.map((i) => ({ productId: i.productId, variantId: i.variantId, qty: i.qty })) } })
      window.open(withBase(`/proforma/?code=${r.number}&phone=${digits(f.phone).replace(/[\s-]/g, '')}`), '_blank', 'noopener')
    } catch (x) { setMsg(x.details ? Object.values(x.details)[0] : x.message) } finally { setBusy(false) }
  }
  if (!open) return <Button variant="outline" size="sm" onClick={() => setOpen(true)}>دریافت پیش‌فاکتور</Button>
  return (
    <form onSubmit={go} noValidate className="space-y-2 rounded-lg bg-snow p-3">
      <p className="text-[13px] font-medium">پیش‌فاکتور</p>
      <input aria-label="نام" placeholder="نام و نام خانوادگی" value={f.name} onChange={on('name')} className={inp} />
      <input aria-label="موبایل" dir="ltr" inputMode="tel" placeholder="09123456789" value={f.phone} onChange={on('phone')} className={inp} />
      <input aria-label="نام شرکت" placeholder="نام شرکت (اختیاری)" value={f.company} onChange={on('company')} className={inp} />
      <input aria-label="کد اقتصادی" dir="ltr" placeholder="کد اقتصادی (اختیاری)" value={f.economicCode} onChange={on('economicCode')} className={inp} />
      <input aria-label="شناسه ملی" dir="ltr" placeholder="شناسه ملی (اختیاری)" value={f.nationalId} onChange={on('nationalId')} className={inp} />
      {msg && <p role="alert" className="text-[12px] text-primary">{msg}</p>}
      <Button type="submit" size="sm" disabled={busy}>{busy ? 'لطفاً صبر کنید…' : 'ساخت و نمایش پیش‌فاکتور'}</Button>
    </form>
  )
}

export default function Cart() {
  const { items: rawItems, dispatch } = useCart()
  const { partner, token } = useAuth()
  const pct = partner?.discountPercent || 0
  // قیمت ویژهٔ همکار (همان فرمول سرور)؛ فقط نمایش است و سفارش را سرور قیمت‌گذاری می‌کند
  const items = pct ? rawItems.map((i) => ({ ...i, price: partnerPrice(i.price, pct) })) : rawItems
  const total = items.reduce((s, x) => s + x.qty * x.price, 0)
  const { online, site, syncStock } = useData()
  const th = site.lowStockThreshold ?? 5
  // با ورود به سبد، موجودی و قیمت فقط کالاهای داخل سبد (یک درخواست سبک) از سرور تازه می‌شود
  useEffect(() => { if (online && items.length) syncStock?.(items.map((i) => i.productId)) }, [online]) // eslint-disable-line react-hooks/exhaustive-deps
  const [done, setDone] = useState(null)
  const [shipMethod, setShipMethod] = useState('post')
  // کارت ۴.۷ — پیش‌نمایش نرخ‌های ارسال از سرور (فراخوانی داخل Checkout با نشانی مشتری)
  const [quotes, setQuotes] = useState(null)
  const [payment, setPayment] = useState('cash')
  const [code, setCode] = useState('')
  const [coupon, setCoupon] = useState(null) // { code, discount }
  const [cMsg, setCMsg] = useState('')
  // کارت ۶.۱ — امتیاز باشگاه مشتریان: فقط کاربرِ واردشده؛ سقف مصرف سمت سرور دوباره چک می‌شود
  const [pts, setPts] = useState(0)
  const [ptsInfo, setPtsInfo] = useState(null)
  useEffect(() => {
    if (!token) { setPtsInfo(null); return undefined }
    let off = false
    api('/api/points/mine', { token }).then((d) => { if (!off) setPtsInfo(d) }).catch(() => {})
    api('/api/wallet/mine', { token }).then((d) => { if (!off && d.enabled) setWalletInfo(d) }).catch(() => {})
    return () => { off = true }
  }, [token])
  // کارت ۶.۷ — پرداخت با کیف پول: فقط با سوییچ تنظیمات؛ سقف سمت سرور دوباره چک می‌شود
  const [walletInfo, setWalletInfo] = useState(null)
  const [wallet, setWallet] = useState(0)
  // کارت ۶.۲ — تخفیف پلکانی: نمایش پلهٔ برقرار و «فاصله تا پلهٔ بعدی» (محاسبهٔ نهایی همیشه سمت سرور)
  const tiers = String(site.tierDiscount || '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
    const [min, pct] = s.split(':').map(Number)
    return Number.isFinite(min) && min > 0 && Number.isFinite(pct) && pct > 0 ? { min, pct } : null
  }).filter(Boolean).sort((a, b) => b.min - a.min)
  const tier = tiers.find((t) => total >= t.min) || null
  const nextTier = [...tiers].reverse().find((t) => t.min > total) || null
  const tierDiscount = tier ? Math.floor((total * tier.pct) / 100) : 0

  // کد تخفیف با هر تغییر جمع سبد دوباره بررسی می‌شود
  useEffect(() => {
    if (!coupon) return
    let off = false
    api('/api/coupons/check', { method: 'POST', body: { code: coupon.code, subtotal: total } })
      .then((r) => !off && setCoupon((c) => (c && c.discount === r.discount ? c : { code: r.code, discount: r.discount })))
      .catch((x) => { if (!off) { setCoupon(null); setCMsg(x.message) } })
    return () => { off = true }
  }, [total]) // eslint-disable-line react-hooks/exhaustive-deps
  const applyCoupon = async (e) => {
    e.preventDefault(); setCMsg('')
    if (!code.trim()) return
    try { const r = await api('/api/coupons/check', { method: 'POST', body: { code: code.trim(), subtotal: total } }); setCoupon({ code: r.code, discount: r.discount }); setCode(''); setCMsg('') }
    catch (x) { setCoupon(null); setCMsg(x.message) }
  }

  const discount = coupon?.discount || 0
  const ptsValue = ptsInfo?.value || 0
  const maxPts = ptsInfo && ptsValue > 0 ? Math.max(0, Math.min(ptsInfo.balance, Math.floor(((total - discount - tierDiscount) * ptsInfo.maxPercent) / 100 / ptsValue))) : 0
  const usedPts = Math.min(pts || 0, maxPts)
  const pointsDiscount = usedPts * ptsValue
  const usedWallet = walletInfo ? Math.min(wallet || 0, walletInfo.balance, Math.max(0, total - discount - tierDiscount - pointsDiscount)) : 0
  const freeFrom = site.freeShippingFrom || 0
  // تا وقتی پیش‌نمایش نرخ نرسیده، همان منطق قدیمی (هزینهٔ پایهٔ تنظیمات) نمایش داده می‌شود
  const quoted = quotes?.offers?.find((o) => o.method === shipMethod && o.available !== false)
  const shipFee = quoted ? quoted.cost : (shipMethod === 'pickup' || (freeFrom > 0 && total >= freeFrom) ? 0 : site.shippingFee || 0)
  const payable = total - discount - tierDiscount - pointsDiscount - usedWallet + shipFee

  if (done) {
    const { order, customer, items: lines, expected } = done
    const full = { ...order, ...customer, shipMethod, payment: done.payment, createdAt: new Date().toISOString(), status: 'pending', items: lines.map((i) => ({ name: i.name, price: i.price, qty: i.qty })) }
    return (
      <>
        <PageTitle>سفارش ثبت شد</PageTitle>
        <Container className="pb-4">
          <div role="status" className="max-w-xl rounded-xl bg-white p-6 shadow-raised">
            <p className="text-[15px] leading-8">سفارش شما با موفقیت ثبت شد. کد پیگیری: <strong dir="ltr" className="text-primary">{order.code}</strong></p>
            {expected !== order.total && <p className="mt-2 rounded-md bg-gold/20 p-2 text-[13px] leading-6">مبلغ نهایی ({formatPrice(order.total)}) با مبلغ نمایش‌داده‌شده در سبد ({formatPrice(expected)}) تفاوت دارد؛ قیمت‌ها هنگام ثبت سفارش دوباره از فروشگاه خوانده می‌شود.</p>}
            <p className="mt-3 text-[13px] leading-7 text-muted">این کد را نگه دارید؛ با کد و شماره موبایل می‌توانید در صفحه پیگیری سفارش، وضعیت را ببینید. همکاران ما با شما تماس می‌گیرند.</p>
            {done.redirecting && <p className="mt-2 text-[13px] text-muted">در حال انتقال به صفحهٔ پرداخت…</p>}
            {done.payError && <p role="alert" className="mt-2 rounded-md bg-gold/20 p-2 text-[13px] leading-6">{done.payError} سفارش شما ثبت شده؛ از <Link to={`/pay/?code=${order.code}`} className="text-primary underline">این صفحه</Link> می‌توانید دوباره پرداخت کنید.</p>}
            <div className="mt-4 border-t border-silver/60 pt-4"><OrderDetails o={full} siteName={site.name} /></div>
            <div className="mt-4 flex gap-3 print:hidden"><Button to="/track-order/">پیگیری سفارش</Button><Button to="/shop/" variant="outline">ادامه خرید</Button></div>
          </div>
        </Container>
      </>
    )
  }

  const legacy = items.some((i) => !i.productId)
  const soldOut = items.filter((i) => i.inStock === false)
  const phone = site.phones?.[0]
  return (
    <>
      <PageTitle sub={online ? undefined : 'سبد خرید نمایشی است و فقط در همین مرورگر ذخیره می‌شود.'}>سبد خرید</PageTitle>
      <Container className="pb-4">
        {items.length === 0 ? (
          <div className="rounded-xl bg-white p-10 text-center shadow-raised"><p className="mb-4 text-muted">سبد خرید شما خالی است.</p><Button to="/shop/">مشاهده محصولات</Button></div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
            <ul className="h-fit divide-y divide-silver/60 rounded-xl bg-white shadow-raised">
              {items.map((it) => (
                <li key={it.key} className="flex flex-wrap items-center gap-3 p-4">
                  {it.image ? <img src={assetUrl(it.image)} alt="" width="56" height="56" loading="lazy" decoding="async" className="h-14 w-14 shrink-0 rounded-md bg-snow object-cover" /> : <span aria-hidden className="h-14 w-14 shrink-0 rounded-md bg-snow" />}
                  <div className="min-w-0 flex-1"><Link to={`/product/${it.slug}/`} className="font-medium hover:text-primary">{it.name}</Link><p className="text-[13px] text-subtle">{formatPrice(it.price)}{it.inStock === false && <strong className="ms-2 text-primary">ناموجود</strong>}{it.inStock !== false && lowStockText(it.stock, th) && <span className="ms-2 font-medium text-primary">{lowStockText(it.stock, th)}</span>}{it.stock != null && it.qty >= it.stock && it.inStock !== false && <span className="ms-2 text-primary">(حداکثر موجودی)</span>}</p></div>
                  <label className="flex items-center gap-2 text-[13px]">تعداد
                    <input type="number" min="1" max={it.stock ?? 99} value={it.qty} onChange={(e) => dispatch({ type: 'qty', key: it.key, qty: Number(e.target.value) || 1 })} className="h-9 w-16 rounded-md border border-silver text-center" />
                  </label>
                  <Button size="sm" variant="outline" onClick={() => dispatch({ type: 'remove', key: it.key })}>حذف</Button>
                </li>
              ))}
            </ul>
            <aside className="h-fit space-y-4 rounded-xl bg-white p-4 shadow-raised">
              {online && (
                <form onSubmit={applyCoupon} className="space-y-1" noValidate>
                  <label htmlFor="cp" className="block text-[13px] font-medium">کد تخفیف</label>
                  <div className="flex gap-2">
                    <input id="cp" dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} placeholder={coupon ? coupon.code : 'مثلاً OFF10'} className={inp} />
                    <Button type="submit" variant="dark" size="sm" className="h-10">اعمال</Button>
                  </div>
                  {coupon && <p role="status" className="text-[12px] text-green-700">کد {coupon.code} اعمال شد. <button type="button" onClick={() => { setCoupon(null); setCMsg('') }} className="text-primary underline">حذف</button></p>}
                  {cMsg && <p role="alert" className="text-[12px] text-primary">{cMsg}</p>}
                </form>
              )}
              {online && walletInfo && walletInfo.balance > 0 && (
                <div className="space-y-1">
                  <label htmlFor="wlt" className="block text-[13px] font-medium">پرداخت با کیف پول (مانده: {formatPrice(walletInfo.balance)})</label>
                  <input id="wlt" type="number" min="0" max={walletInfo.balance} value={wallet} onChange={(e) => setWallet(Math.max(0, Math.min(Number(e.target.value) || 0, walletInfo.balance)))} className={inp} />
                  <p className="text-[12px] text-muted">مبلغ مصرفی با مانده و سقف سفارش محدود می‌شود؛ هزینهٔ ارسال با کیف پول پوشش داده نمی‌شود.</p>
                </div>
              )}
              {online && ptsInfo && ptsValue > 0 && (
                <div className="space-y-1">
                  <label htmlFor="pts" className="block text-[13px] font-medium">استفاده از امتیاز (مانده: {toFa(ptsInfo.balance)})</label>
                  <input id="pts" type="number" min="0" max={maxPts} value={pts} onChange={(e) => setPts(Math.max(0, Math.min(Number(e.target.value) || 0, maxPts)))} className={inp} />
                  <p className="text-[12px] text-muted">هر امتیاز {formatPrice(ptsValue)} تخفیف؛ حداکثر {toFa(maxPts)} امتیاز برای این سفارش.</p>
                </div>
              )}
              <dl className="space-y-1.5 text-[14px]">
                {pct > 0 && <p className="rounded-md bg-green-50 p-2 text-[12px] text-green-800">قیمت ویژهٔ {partner.segmentText} ({toFa(pct)}٪) اعمال شده است.</p>}
                <div className="flex justify-between"><dt>جمع کالاها</dt><dd>{formatPrice(total)}</dd></div>
                {tiers.length > 0 && <p className="rounded-md bg-snow p-2 text-[12px] text-muted">{tier ? <>تخفیف پلکانی {toFa(tier.pct)}٪ فعال است.</> : nextTier ? <>با خرید {formatPrice(nextTier.min - total)} بیشتر، {toFa(nextTier.pct)}٪ تخفیف پلکانی می‌گیرید.</> : null}</p>}
                {discount > 0 && <div className="flex justify-between text-green-700"><dt>تخفیف</dt><dd>−{formatPrice(discount)}</dd></div>}
                {tierDiscount > 0 && <div className="flex justify-between text-green-700"><dt>تخفیف پلکانی ({toFa(tier.pct)}٪)</dt><dd>−{formatPrice(tierDiscount)}</dd></div>}
                {pointsDiscount > 0 && <div className="flex justify-between text-green-700"><dt>امتیاز ({toFa(usedPts)})</dt><dd>−{formatPrice(pointsDiscount)}</dd></div>}
                {usedWallet > 0 && <div className="flex justify-between text-green-700"><dt>کیف پول</dt><dd>−{formatPrice(usedWallet)}</dd></div>}
                <div className="flex justify-between"><dt>هزینه ارسال ({quoted?.label || (shipMethod === 'pickup' ? 'تحویل حضوری' : 'ارسال')})</dt><dd className="text-end">{shipMethod === 'pickup' ? 'رایگان' : shipFee > 0 ? formatPrice(shipFee) : freeFrom > 0 && total >= freeFrom ? 'رایگان' : (site.shippingText || 'هنگام تأیید سفارش اعلام می‌شود')}</dd></div>
                {quoted?.eta && shipFee > 0 && <p className="text-[12px] text-muted">زمان تقریبی تحویل: {quoted.eta}</p>}
                {freeFrom > 0 && shipMethod !== 'pickup' && total < freeFrom && <p className="text-[12px] text-muted">با خرید {formatPrice(freeFrom - total)} بیشتر، ارسال رایگان می‌شود.</p>}
                <div className="flex justify-between border-t border-silver/60 pt-2 text-[15px] font-semibold"><dt>مبلغ قابل پرداخت</dt><dd>{formatPrice(payable)}</dd></div>
              </dl>
              {online ? (
                legacy ? <p role="alert" className="text-[13px] text-primary">برخی کالاهای سبد قدیمی‌اند؛ لطفاً سبد را خالی و دوباره اضافه کنید.</p>
                  : soldOut.length ? <p role="alert" className="text-[13px] text-primary">کالای ناموجود در سبد است؛ برای ادامه آن را حذف کنید.</p>
                  : <Checkout items={items} payable={payable} opts={{ shipMethod, setShipMethod, payment, setPayment, coupon, subtotal: total, quotes, setQuotes, points: usedPts, wallet: usedWallet }} onDone={(o, customer, extra) => { setDone({ order: o, customer, items, payment, expected: payable, ...extra }); dispatch({ type: 'clear' }) }} />
              ) : (
                <>
                  <Button className="w-full" disabled>ثبت سفارش (در دسترس نیست)</Button>
                  <p className="text-[12px] leading-6 text-muted">ثبت آنلاین سفارش فعلاً در دسترس نیست. {phone ? <>برای سفارش با <a dir="ltr" className="text-primary" href={`tel:${phone}`}>{faDigits(phone)}</a> تماس بگیرید.</> : 'لطفاً بعداً دوباره تلاش کنید.'}</p>
                </>
              )}
              {online && !legacy && <Proforma items={items} shipMethod={shipMethod} coupon={coupon} />}
              <Button variant="outline" size="sm" onClick={() => dispatch({ type: 'clear' })}>خالی کردن سبد</Button>
            </aside>
          </div>
        )}
      </Container>
    </>
  )
}
