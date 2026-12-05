import { useEffect, useState } from 'react'
import { Container, PageTitle, Button } from '../components/ui/index.jsx'
import { Link, useRouter, withBase } from '../router.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { api } from '../api/client.js'
import { formatPrice, toFa, faDateTime } from '../utils/format.js'
import OrderDetails, { statusFa } from '../components/shop/OrderDetails.jsx'
import { useData } from '../context/DataContext.jsx'

const inp = 'h-10 w-full rounded-md border border-silver bg-white px-3 text-[14px] focus:border-primary'
const card = 'rounded-xl bg-white p-5 shadow-raised'

function Profile() {
  const { token, user, setUser } = useAuth()
  const [name, setName] = useState(user.name)
  const [msg, setMsg] = useState(null)
  const save = async (e) => {
    e.preventDefault(); setMsg(null)
    try { setUser(await api('/api/auth/me', { method: 'PATCH', token, body: { name } })); setMsg({ ok: true, t: 'ذخیره شد.' }) } catch (x) { setMsg({ t: x.details?.name || x.message }) }
  }
  return (
    <form onSubmit={save} className={`${card} space-y-3`} noValidate>
      <h2 className="border-s-4 border-ink ps-2 text-[15px] font-semibold">مشخصات</h2>
      <VerifyPhone />
      <div><label htmlFor="pf-phone" className="mb-1 block text-[13px] font-medium">شماره موبایل</label><input id="pf-phone" dir="ltr" readOnly value={user.phone} className={`${inp} bg-snow`} /></div>
      <div><label htmlFor="pf-name" className="mb-1 block text-[13px] font-medium">نام</label><input id="pf-name" value={name} onChange={(e) => setName(e.target.value)} className={inp} /></div>
      <Button type="submit">ذخیره</Button>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-[13px] ${msg.ok ? 'text-green-700' : 'text-primary'}`}>{msg.t}</p>}
    </form>
  )
}

// تأیید شمارهٔ موبایل با کد پیامکی
function VerifyPhone() {
  const { token, user, setUser } = useAuth()
  const { site } = useData()
  const [step, setStep] = useState(0)
  const [code, setCode] = useState('')
  const [dev, setDev] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  if (user?.phoneVerified) return <p className="text-[13px] text-green-700">شمارهٔ موبایل شما تأیید شده است.</p>
  const fd = (x) => x.replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/\s/g, '')
  const send = async () => { setBusy(true); setMsg(''); try { const r = await api('/api/auth/otp/request', { method: 'POST', token, body: { purpose: 'verify' } }); setStep(1); setDev(r.devCode || '') } catch (x) { setMsg(x.message) } finally { setBusy(false) } }
  const confirm = async (e) => { e.preventDefault(); setBusy(true); setMsg(''); try { setUser(await api('/api/auth/otp/verify-phone', { method: 'POST', token, body: { code: fd(code) } })) } catch (x) { setMsg(x.details?.code || x.message) } finally { setBusy(false) } }
  return (
    <div className="space-y-2 rounded-lg bg-snow p-3 text-[13px]">
      <p>شمارهٔ موبایل شما هنوز تأیید نشده است. {site.providers?.sms?.test && <span className="rounded-full bg-gold/25 px-2 py-0.5 text-[11px] font-semibold">پیامک آزمایشی</span>}</p>
      {step === 0 ? <button type="button" disabled={busy} onClick={send} className="text-primary hover:underline">ارسال کد تأیید</button> : (
        <form onSubmit={confirm} className="flex flex-wrap items-center gap-2" noValidate>
          {dev && <span>کد آزمایشی: <strong dir="ltr">{dev}</strong></span>}
          <input aria-label="کد تأیید" dir="ltr" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} className="h-9 w-32 rounded-md border border-silver bg-white px-2" />
          <button type="submit" disabled={busy} className="text-primary hover:underline">تأیید</button>
        </form>
      )}
      {msg && <p role="alert" className="text-primary">{msg}</p>}
    </div>
  )
}

function Password() {
  const { token, accept, user } = useAuth()
  const [f, setF] = useState({ current: '', password: '', password2: '' })
  const [err, setErr] = useState({})
  const [msg, setMsg] = useState(null)
  const on = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setErr({ ...err, [k]: undefined }) }
  const save = async (e) => {
    e.preventDefault(); setMsg(null)
    const n = {}
    if (!f.current) n.current = 'رمز فعلی را وارد کنید.'
    if (f.password.length < 8) n.password = 'رمز جدید باید حداقل ۸ نویسه باشد.'
    if (f.password2 !== f.password) n.password2 = 'تکرار رمز یکسان نیست.'
    setErr(n); if (Object.keys(n).length) return
    try { accept(await api('/api/auth/password', { method: 'POST', token, body: { current: f.current, password: f.password } })); setF({ current: '', password: '', password2: '' }); setMsg({ ok: true, t: 'رمز عبور تغییر کرد.' }) }
    catch (x) { setErr(x.details || {}); setMsg({ t: x.message }) }
  }
  const field = (k, label, ac) => (
    <div><label htmlFor={`pw-${k}`} className="mb-1 block text-[13px] font-medium">{label}</label>
      <input id={`pw-${k}`} type="password" dir="ltr" autoComplete={ac} value={f[k]} onChange={on(k)} aria-invalid={!!err[k]} className={inp} />
      {err[k] && <p className="mt-1 text-[12px] text-primary">{err[k]}</p>}</div>
  )
  return (
    <form onSubmit={save} className={`${card} space-y-3`} noValidate>
      <h2 className="border-s-4 border-ink ps-2 text-[15px] font-semibold">تغییر رمز عبور</h2>
      <input type="text" autoComplete="username" value={user.phone} readOnly hidden />
      {field('current', 'رمز فعلی', 'current-password')}{field('password', 'رمز جدید', 'new-password')}{field('password2', 'تکرار رمز جدید', 'new-password')}
      <Button type="submit">تغییر رمز</Button>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-[13px] ${msg.ok ? 'text-green-700' : 'text-primary'}`}>{msg.t}</p>}
    </form>
  )
}

function Orders() {
  const { token } = useAuth()
  const { site } = useData()
  const [orders, setOrders] = useState(null)
  const [err, setErr] = useState('')
  const [open, setOpen] = useState(null)
  const [busy, setBusy] = useState(null)
  useEffect(() => { api('/api/orders/mine', { token }).then(setOrders).catch((x) => setErr(x.message)) }, [token])
  const cancel = async (o) => {
    if (!window.confirm(`سفارش ${o.code} لغو شود؟`)) return
    setBusy(o.id); setErr('')
    try { const r = await api(`/api/orders/${o.id}/cancel`, { method: 'POST', token }); setOrders((l) => l.map((x) => (x.id === o.id ? r : x))) }
    catch (x) { setErr(x.message) } finally { setBusy(null) }
  }
  return (
    <section className={card} aria-labelledby="mo">
      <h2 id="mo" className="mb-3 border-s-4 border-ink ps-2 text-[15px] font-semibold">سفارش‌های من</h2>
      {err && <p role="alert" className="mb-2 text-primary">{err}</p>}
      {!orders && !err && <p role="status" className="text-muted">در حال بارگذاری…</p>}
      {orders?.length === 0 && <p className="rounded-lg bg-snow p-5 text-center text-[13px] text-muted">هنوز سفارشی ثبت نکرده‌اید. <Link to="/shop/" className="text-primary hover:underline">رفتن به فروشگاه</Link></p>}
      <ul className="space-y-3">
        {orders?.map((o) => (
          <li key={o.id} className="rounded-lg border border-silver/70 p-3 text-[13px]">
            <div className="flex flex-wrap items-center justify-between gap-2"><strong dir="ltr">{o.code}</strong><span className="rounded-full bg-snow px-2.5 py-0.5 text-[12px] font-medium text-primary">{statusFa[o.status] || o.status}</span></div>
            <ul className="mt-2 text-muted">{o.items.map((i, k) => <li key={k}>{i.name} × {toFa(i.qty)}</li>)}</ul>
            <p className="mt-2 font-semibold">مجموع: {formatPrice(o.total)}</p>
            <div className="mt-2 flex flex-wrap gap-3 text-[12px]">
              <button type="button" aria-expanded={open === o.id} onClick={() => setOpen(open === o.id ? null : o.id)} className="text-primary hover:underline">{open === o.id ? 'بستن جزئیات' : 'جزئیات و فاکتور'}</button>
              {o.status === 'pending' && <button type="button" disabled={busy === o.id} onClick={() => cancel(o)} className="text-primary hover:underline disabled:opacity-50">{busy === o.id ? 'در حال لغو…' : 'لغو سفارش'}</button>}
            </div>
            {open === o.id && <div className="mt-3 border-t border-silver/60 pt-3"><OrderDetails o={o} siteName={site.name} /></div>}
          </li>
        ))}
      </ul>
    </section>
  )
}

// کارت ۴.۶ — تیکت و چت پشتیبانی از سوی مشتری: فهرست تیکت‌های خودم، ثبت تیکت جدید،
// رشتهٔ گفتگو با پالینگ چندثانیه‌ای («چت آنلاین» بدون WebSocket) و پاسخ تا وقتی تیکت بسته است.
const TK_FA = { open: 'نیازمند پاسخ', answered: 'پاسخ داده شده', closed: 'بسته' }
function Support() {
  const { token } = useAuth()
  const [items, setItems] = useState(null)
  const [open, setOpen] = useState(null)
  const [detail, setDetail] = useState(null)
  const [showNew, setShowNew] = useState(false)
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [reply, setReply] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const load = async () => { try { setItems(await api('/api/tickets/mine', { token })) } catch (x) { setErr(x.message) } }
  useEffect(() => { load() }, [token])
  const openT = async (id) => { setOpen(id); setErr(''); try { setDetail(await api(`/api/tickets/${id}`, { token })) } catch (x) { setErr(x.message) } }
  // پالینگ چت: تا وقتی تیکتی باز است هر ۱۰ ثانیه پیام‌های تازه از سرور خوانده می‌شود
  useEffect(() => {
    if (!open) return undefined
    const h = setInterval(() => { api(`/api/tickets/${open}`, { token }).then(setDetail).catch(() => {}) }, 10000)
    return () => clearInterval(h)
  }, [open, token])
  const create = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try { const t = await api('/api/tickets', { method: 'POST', token, body: { subject, body } }); setShowNew(false); setSubject(''); setBody(''); await load(); await openT(t.id) }
    catch (x) { setErr(x.details?.subject || x.details?.body || x.message) } finally { setBusy(false) }
  }
  const send = async (e) => {
    e.preventDefault(); if (!reply.trim()) return; setErr(''); setBusy(true)
    try { setDetail(await api(`/api/tickets/${open}/messages`, { method: 'POST', token, body: { body: reply.trim() } })); setReply(''); await load() }
    catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  return (
    <section className={card} aria-labelledby="sup">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id="sup" className="border-s-4 border-ink ps-2 text-[15px] font-semibold">پشتیبانی و تیکت‌ها</h2>
        <button type="button" className="text-[13px] text-primary hover:underline" aria-expanded={showNew} onClick={() => setShowNew(!showNew)}>{showNew ? 'بستن' : 'ثبت تیکت جدید'}</button>
      </div>
      {err && <p role="alert" className="mb-2 text-[13px] text-primary">{err}</p>}
      {showNew && (
        <form onSubmit={create} className="mb-4 space-y-2 rounded-lg bg-snow p-3" noValidate>
          <div><label htmlFor="tk-s" className="mb-1 block text-[13px] font-medium">عنوان</label><input id="tk-s" value={subject} onChange={(e) => setSubject(e.target.value)} className={inp} maxLength={200} placeholder="مثلاً پیگیری سفارش AB100001" /></div>
          <div><label htmlFor="tk-b" className="mb-1 block text-[13px] font-medium">متن پیام</label><textarea id="tk-b" rows={3} value={body} onChange={(e) => setBody(e.target.value)} className={`${inp} h-auto py-2`} maxLength={4000} /></div>
          <Button type="submit" disabled={busy || subject.trim().length < 3 || !body.trim()}>{busy ? 'در حال ثبت…' : 'ثبت تیکت'}</Button>
        </form>
      )}
      {!items && !err && <p role="status" className="text-muted">در حال بارگذاری…</p>}
      {items?.length === 0 && <p className="rounded-lg bg-snow p-5 text-center text-[13px] text-muted">هنوز تیکتی ثبت نکرده‌اید. اگر سؤالی دارید، از «ثبت تیکت جدید» شروع کنید.</p>}
      <ul className="space-y-3">
        {items?.map((t) => (
          <li key={t.id} className="rounded-lg border border-silver/70 p-3 text-[13px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span><strong dir="ltr">{t.code}</strong> — {t.subject}</span>
              <span className="rounded-full bg-snow px-2.5 py-0.5 text-[12px] font-medium">{TK_FA[t.status]}</span>
            </div>
            <p className="mt-1 text-muted">{t.messages ? `آخرین پیام: ${String(t.last || '').slice(0, 80)}` : 'بدون پیام'}</p>
            <button type="button" className="mt-1 text-primary hover:underline" aria-expanded={open === t.id} onClick={() => (open === t.id ? setOpen(null) : openT(t.id))}>{open === t.id ? 'بستن گفتگو' : 'باز کردن گفتگو'}</button>
            {open === t.id && detail && (
              <div className="mt-3 border-t border-silver/60 pt-3">
                <ul className="max-h-72 space-y-2 overflow-y-auto bg-white p-2">
                  {detail.messages.map((m) => (
                    <li key={m.id} className={`max-w-[90%] rounded-lg p-2 text-[13px] ${m.author === 'staff' ? 'bg-blue-100' : 'me-auto bg-snow'}`}>
                      <div className="mb-1 text-[11px] font-medium text-muted">{m.author === 'staff' ? 'پشتیبانی' : 'شما'} — {new Date(m.createdAt).toLocaleString('fa-IR', { dateStyle: 'short', timeStyle: 'short' })}</div>
                      <p className="whitespace-pre-wrap">{m.body}</p>
                    </li>
                  ))}
                </ul>
                {detail.status === 'closed' ? <p className="mt-2 text-[12px] text-muted">این تیکت بسته شده است؛ برای ادامه، تیکت جدیدی ثبت کنید.</p> : (
                  <form onSubmit={send} className="mt-2 flex flex-wrap gap-2" noValidate>
                    <input aria-label="پاسخ به پشتیبانی" value={reply} onChange={(e) => setReply(e.target.value)} className={`${inp} h-9 flex-1`} placeholder="پاسخ شما…" />
                    <Button type="submit" disabled={busy || !reply.trim()}>{busy ? 'ارسال…' : 'ارسال'}</Button>
                  </form>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

// کارت ۶.۱ — امتیاز باشگاه مشتریان: مانده، قوانین جاری و تاریخچهٔ دفترکل
const TX_FA = { earn_order: 'امتیاز خرید', redeem_order: 'استفاده در سفارش', redeem_refund: 'بازگشت (لغو سفارش)', adjust: 'اصلاح', expire: 'انقضا' }
function Points() {
  const { token } = useAuth()
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [copied, setCopied] = useState(false)
  const [refCode, setRefCode] = useState('')
  useEffect(() => { api('/api/points/mine', { token }).then(setData).catch((x) => setErr(x.message)) }, [token])
  // کارت ۶.۲ — کد معرف و لینک دعوت
  useEffect(() => { api('/api/auth/me', { token }).then((u) => setRefCode(u.referralCode || '')).catch(() => {}) }, [token])
  const invite = refCode ? `${window.location.origin}${withBase(`/register/?ref=${refCode}`)}` : ''
  const copy = async () => { try { await navigator.clipboard.writeText(invite); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { /* بی‌خیال */ } }
  const faDate = (s) => (s ? new Date(s).toLocaleDateString('fa-IR') : '—')
  return (
    <section className={card} aria-labelledby="pt">
      <h2 id="pt" className="mb-3 border-s-4 border-ink ps-2 text-[15px] font-semibold">امتیاز باشگاه مشتریان</h2>
      {err && <p role="alert" className="text-[13px] text-primary">{err}</p>}
      {!data && !err && <p role="status" className="text-muted">در حال بارگذاری…</p>}
      {data && (
        <>
          {refCode && (
            <p className="mb-3 rounded-lg bg-snow p-3 text-[13px]">
              کد معرف شما: <strong dir="ltr">{refCode}</strong> — دوستانتان با ثبت‌نام از طریق لینک دعوت و نخستین خریدِ تحویل‌شده، برای شما و خودشان امتیاز می‌گیرند.
              <button type="button" onClick={copy} className="ms-2 text-primary hover:underline">{copied ? 'کپی شد' : 'کپی لینک دعوت'}</button>
            </p>
          )}
          <p className="text-[13px] text-muted">
            مانده فعلی: <strong className="text-[18px] text-ink">{toFa(data.balance)}</strong> امتیاز
            {data.value > 0 && <> (معادل {formatPrice(data.balance * data.value)} تخفیف)</>}
          </p>
          <p className="mt-1 text-[12px] text-muted">
            {data.earnPerToman > 0 ? `هر ${toFa(data.earnPerToman)} تومان خریدِ تحویل‌شده = ۱ امتیاز؛ ` : 'کسب امتیاز فعلاً فعال نیست؛ '}
            {data.value > 0 ? `تا سقف ${toFa(data.maxPercent)}٪ مبلغ سفارش در مرحلهٔ پرداخت قابل استفاده است.` : 'مصرف امتیاز فعلاً فعال نیست.'}
          </p>
          {data.transactions.length > 0 && (
            <div className="mt-3 overflow-x-auto rounded-lg border border-silver/70">
              <table className="w-full min-w-[420px] text-start text-[12px]">
                <thead className="bg-snow text-muted"><tr><th scope="col" className="px-2.5 py-2 text-start font-medium">تغییر</th><th scope="col" className="px-2.5 py-2 text-start font-medium">شرح</th><th scope="col" className="px-2.5 py-2 text-start font-medium">تاریخ</th></tr></thead>
                <tbody>
                  {data.transactions.map((t) => (
                    <tr key={t.id} className="border-t border-silver/60">
                      <td className={`px-2.5 py-2 font-semibold ${t.delta > 0 ? 'text-green-700' : 'text-primary'}`}>{t.delta > 0 ? '+' : ''}{toFa(t.delta)}</td>
                      <td className="px-2.5 py-2">{TX_FA[t.reason] || t.reason}{t.note && <span className="block text-[11px] text-muted">{t.note}</span>}</td>
                      <td className="px-2.5 py-2 text-muted">{faDate(t.createdAt)}{t.expiresAt && t.delta > 0 && <span className="block text-[11px] text-muted">اعتبار تا {faDate(t.expiresAt)}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  )
}

// کارت ۶.۴ — رضایت پیام‌های تبلیغاتی: خاموش = هیچ پیام تبلیغاتی‌ای ارسال نمی‌شود
function MarketingConsent() {
  const { token, user } = useAuth()
  const [on, setOn] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { api('/api/auth/me', { token }).then((u) => setOn(!!u.marketingConsent)).catch(() => setOn(null)) }, [token])
  const toggle = async () => {
    setBusy(true)
    try { setOn((await api('/api/auth/marketing', { method: 'PATCH', token, body: { consent: !on } })).consent) } catch { /* خطا نادیده */ }
    setBusy(false)
  }
  if (user.role === 'admin' || on === null) return null
  return (
    <div className={card}>
      <h2 className="mb-2 border-s-4 border-ink ps-2 text-[15px] font-semibold">پیام‌های تبلیغاتی</h2>
      <p className="mb-3 text-[13px] text-muted">با روشن‌کردن، اجازهٔ دریافت پیامک و ایمیل تبلیغاتی فروشگاه را می‌دهید؛ هر پیام پیوند لغو عضویت دارد.</p>
      <label className="flex cursor-pointer items-center gap-2 text-[14px]">
        <input type="checkbox" checked={!!on} disabled={busy} onChange={toggle} />دریافت پیام‌های تبلیغاتی
      </label>
    </div>
  )
}

// کارت ۶.۵ — اعلان‌های وب: عضویت فقط با اجازهٔ صریح مرورگر (Notification.requestPermission)
function urlB64ToU8(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4)
  const base64 = (b64 + pad).replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
}
function PushOptIn() {
  const { token } = useAuth()
  const [state, setState] = useState('loading') // loading | unsupported | available | on | denied
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return setState('unsupported')
    Promise.all([api('/api/push/key'), navigator.serviceWorker.getRegistration()]).then(async ([k]) => {
      if (!k.publicKey) return setState('unsupported')
      const reg = await navigator.serviceWorker.register(withBase('/sw.js'))
      const sub = await reg.pushManager.getSubscription()
      setState(sub ? 'on' : 'available')
    }).catch(() => setState('unsupported'))
  }, [])
  const on = async () => {
    setBusy(true)
    try {
      const k = await api('/api/push/key')
      const reg = await navigator.serviceWorker.register(withBase('/sw.js'))
      const perm = await Notification.requestPermission()
      if (perm !== 'granted') { setState('denied'); return }
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToU8(k.publicKey) })
      const j = sub.toJSON()
      await api('/api/push/subscribe', { method: 'POST', token, body: { endpoint: j.endpoint, keys: j.keys } })
      setState('on')
    } catch { /* کاربر رد کرد یا خطا؛ بی‌صدا */ }
    setBusy(false)
  }
  const off = async () => {
    setBusy(true)
    try {
      const reg = await navigator.serviceWorker.getRegistration()
      const sub = reg && await reg.pushManager.getSubscription()
      if (sub) { await api('/api/push/unsubscribe', { method: 'POST', token, body: { endpoint: sub.endpoint } }); await sub.unsubscribe() }
      setState('available')
    } catch { /* بی‌صدا */ }
    setBusy(false)
  }
  if (state === 'loading' || state === 'unsupported') return null
  return (
    <div className={card}>
      <h2 className="mb-2 border-s-4 border-ink ps-2 text-[15px] font-semibold">اعلان‌های مرورگر</h2>
      <p className="mb-3 text-[13px] text-muted">با اجازهٔ شما، اعلان‌های فروشگاه (مثل فروش ویژه) روی همین دستگاه نمایش داده می‌شود؛ هر زمان بخواهید می‌توانید لغو کنید.</p>
      {state === 'on'
        ? <Button variant="outline" disabled={busy} onClick={off}>لغو دریافت اعلان‌ها</Button>
        : state === 'denied'
          ? <p className="text-[13px] text-primary">اجازهٔ اعلان در مرورگر رد شده است؛ از تنظیمات مرورگر می‌توانید دوباره فعال کنید.</p>
          : <Button disabled={busy} onClick={on}>دریافت اعلان‌ها</Button>}
    </div>
  )
}

// کارت ۷.۱ — ورود دومرحله‌ای (فقط حساب‌های کارکنانی): وضعیت، ثبت (رمز + کد تأیید) و خاموش‌کردن با رمز
function MfaSection() {
  const { token, user } = useAuth()
  const [st, setSt] = useState(null) // { enabled, pending, required }
  const [setup, setSetup] = useState(null) // { secret, uri }
  const [codes, setCodes] = useState(null)
  const [code, setCode] = useState('')
  const [pw, setPw] = useState('')
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { api('/api/auth/mfa/status', { token }).then(setSt).catch(() => setSt(false)) }, [token])
  if (!st) return null
  const start = async () => {
    setMsg(null); setBusy(true)
    try { setSetup(await api('/api/auth/mfa/setup', { method: 'POST', token })) } catch (x) { setMsg(x.message) } finally { setBusy(false) }
  }
  const enable = async (e) => {
    e.preventDefault(); setMsg(null); setBusy(true)
    try {
      const r = await api('/api/auth/mfa/enable', { method: 'POST', token, body: { code: code.trim() } })
      setCodes(r.recoveryCodes); setSetup(null); setCode('')
      setSt((s) => ({ ...s, enabled: true, pending: false }))
    } catch (x) { setMsg(x.message) } finally { setBusy(false) }
  }
  const disable = async (e) => {
    e.preventDefault(); setMsg(null); setBusy(true)
    try {
      await api('/api/auth/mfa/disable', { method: 'POST', token, body: { password: pw } })
      setSt((s) => ({ ...s, enabled: false })); setPw(''); setCodes(null)
    } catch (x) { setMsg(x.message) } finally { setBusy(false) }
  }
  return (
    <div className={card}>
      <h2 className="mb-2 border-s-4 border-ink ps-2 text-[15px] font-semibold">ورود دومرحله‌ای (امنیت حساب)</h2>
      <p className="mb-3 text-[13px] text-muted">با فعال‌کردن، علاوه بر رمز، کد ۶ رقمی اپ authenticator هم لازم می‌شود؛ ۸ کد بازیابی یک‌مصرف هم می‌گیرید.</p>
      {st.enabled ? (
        <form onSubmit={disable} className="space-y-2">
          <p className="text-[13px]">وضعیت: <span className="font-semibold">فعال</span></p>
          <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} dir="ltr" placeholder="رمز عبور فعلی" autoComplete="current-password" className={inp} />
          <Button type="submit" variant="outline" disabled={busy || !pw}>خاموش‌کردن ورود دومرحله‌ای</Button>
        </form>
      ) : setup ? (
        <form onSubmit={enable} className="space-y-2">
          <p className="text-[13px] leading-6">این رمز را در اپ authenticator وارد کنید (یا URI را در اپ باز کنید)، سپس کد ۶ رقمی را بزنید:</p>
          <p dir="ltr" className="break-all rounded-md bg-neutral-100 p-2 font-mono text-[13px] select-all">{setup.secret}</p>
          <p dir="ltr" className="break-all text-[11px] text-muted select-all">{setup.uri}</p>
          <input value={code} onChange={(e) => setCode(e.target.value)} dir="ltr" inputMode="numeric" placeholder="کد ۶ رقمی" className={inp} />
          <Button type="submit" disabled={busy || code.trim().length < 6}>تأیید و فعال‌سازی</Button>
        </form>
      ) : (
        <Button disabled={busy} onClick={start}>فعال‌کردن ورود دومرحله‌ای</Button>
      )}
      {codes && <div className="mt-3 rounded-md bg-neutral-100 p-3">
        <p className="mb-1 text-[13px] font-semibold">کدهای بازیابی (فقط همین یک‌بار نمایش داده می‌شوند — ذخیره کنید):</p>
        <ul className="grid grid-cols-2 gap-1 font-mono text-[13px]" dir="ltr">{codes.map((c) => <li key={c} className="select-all">{c}</li>)}</ul>
      </div>}
      {msg && <p role="alert" className="mt-2 text-[13px] text-primary">{msg}</p>}
    </div>
  )
}

// کارت ۶.۷ — کیف پول: مانده (فقط از دفتر تراکنش)، شارژ با کارت هدیه و تاریخچه
const WALLET_FA = { gift_card: 'شارژ با کارت هدیه', order_payment: 'پرداخت سفارش', order_refund: 'بازگشت (لغو سفارش)', admin_adjust: 'اصلاح پشتیبانی' }
function WalletSection() {
  const { token } = useAuth()
  const [data, setData] = useState(null)
  const [code, setCode] = useState('')
  const [msg, setMsg] = useState(null)
  const load = () => api('/api/wallet/mine', { token }).then(setData).catch(() => {})
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const redeem = async (e) => {
    e.preventDefault(); setMsg(null)
    try {
      const r = await api('/api/gift-cards/redeem', { method: 'POST', token, body: { code: code.trim() } })
      setMsg({ ok: true, t: `${formatPrice(r.amount)} به کیف پول اضافه شد.` }); setCode(''); load()
    } catch (x) { setMsg({ t: x.details?.code || x.message }) }
  }
  if (!data?.enabled) return null
  return (
    <div className={card}>
      <h2 id="wl" className="mb-3 border-s-4 border-ink ps-2 text-[15px] font-semibold">کیف پول</h2>
      <p className="mb-3 text-[20px] font-bold">{formatPrice(data.balance)}</p>
      <form onSubmit={redeem} className="mb-3 flex gap-2">
        <input dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} placeholder="GC-XXXXXXXXXXXX" className={`${inp} flex-1`} aria-label="کد کارت هدیه" />
        <Button type="submit">شارژ</Button>
      </form>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`mb-2 text-[13px] ${msg.ok ? 'text-green-700' : 'text-primary'}`}>{msg.t}</p>}
      {data.transactions.length > 0 && (
        <table className="w-full text-[12px]">
          <thead><tr className="text-subtle"><th className="p-1 text-start">توضیح</th><th className="p-1">مبلغ</th><th className="p-1 text-end">تاریخ</th></tr></thead>
          <tbody>
            {data.transactions.slice(0, 10).map((t) => (
              <tr key={t.id} className="border-t border-silver/60">
                <td className="p-1">{WALLET_FA[t.reason] || t.reason}{t.note ? ` — ${t.note}` : ''}</td>
                <td className={`p-1 text-center font-semibold ${t.delta > 0 ? 'text-green-700' : 'text-primary'}`}>{t.delta > 0 ? '+' : '−'}{formatPrice(Math.abs(t.delta))}</td>
                <td className="p-1 text-end text-subtle">{faDateTime(t.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

export default function Account() {
  const { user, checking, logout } = useAuth()
  const { navigate } = useRouter()
  useEffect(() => { if (!checking && !user) navigate('/login/?next=/account/', { replace: true }) }, [checking, user, navigate])
  if (!user) return <p role="status" className="py-24 text-center text-muted">در حال بررسی ورود…</p>
  return (
    <>
      <PageTitle sub={`${user.name}، خوش آمدید.`}>حساب کاربری</PageTitle>
      <Container className="grid items-start gap-4 pb-8 md:grid-cols-2">
        <div className="space-y-4"><Profile /><Password /><MarketingConsent /><PushOptIn />{user.role === 'admin' && <MfaSection />}
          <div className="flex flex-wrap gap-2">{user.role === 'admin' && <Button to="/admin/" variant="brand">پنل مدیریت</Button>}<Button variant="outline" onClick={() => { logout(); navigate('/') }}>خروج از حساب</Button></div>
        </div>
        <div className="space-y-4"><Orders /><Support /><Points /></div>
      </Container>
    </>
  )
}
