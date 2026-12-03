import { useEffect, useState } from 'react'
import { Container, PageTitle, Button } from '../components/ui/index.jsx'
import TestBadge from '../components/shop/TestBadge.jsx'
import { Link, useRouter, useSearchParams } from '../router.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useData } from '../context/DataContext.jsx'
import { api } from '../api/client.js'

const inp = 'h-10 w-full rounded-md border border-silver bg-white px-3 text-[14px] focus:border-primary'
const digits = (x) => x.replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[\s-]/g, '')
const safeNext = (n) => (n && /^\/(?!\/)/.test(n) ? n : null)

// mode="login": ورود با کد پیامکی — mode="reset": فراموشی رمز (کد + رمز جدید)
export default function OtpAuth({ mode }) {
  const reset = mode === 'reset'
  const { accept, user } = useAuth()
  const { site } = useData()
  const { navigate } = useRouter()
  const next = safeNext(useSearchParams().get('next'))
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [step, setStep] = useState(1)
  const [left, setLeft] = useState(0)
  const [dev, setDev] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (user) navigate(next || (user.role === 'admin' ? '/admin/' : '/account/'), { replace: true }) }, [user]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (left <= 0) return; const t = setTimeout(() => setLeft(left - 1), 1000); return () => clearTimeout(t) }, [left])
  const ph = digits(phone)
  const send = async (e) => {
    e?.preventDefault(); setMsg('')
    if (!/^09\d{9}$/.test(ph)) { setMsg('شماره موبایل معتبر وارد کنید (مثال: 09123456789).'); return }
    setBusy(true)
    try { const r = await api('/api/auth/otp/request', { method: 'POST', body: { phone: ph, purpose: reset ? 'reset' : 'login' } }); setStep(2); setLeft(r.resendSec || 60); setDev(r.devCode || '') }
    catch (x) { setMsg(x.message) } finally { setBusy(false) }
  }
  const confirm = async (e) => {
    e.preventDefault(); setMsg('')
    if (reset && password.length < 8) { setMsg('رمز جدید باید حداقل ۸ نویسه باشد.'); return }
    setBusy(true)
    try { accept(await api(reset ? '/api/auth/reset' : '/api/auth/otp/login', { method: 'POST', body: { phone: ph, code: digits(code), ...(reset ? { password } : {}) } })) }
    catch (x) { setMsg(x.details?.code || x.details?.password || x.message) } finally { setBusy(false) }
  }
  return (
    <>
      <PageTitle>{reset ? 'فراموشی رمز عبور' : 'ورود با کد پیامکی'}</PageTitle>
      <Container className="pb-8">
        <div className="mx-auto max-w-md space-y-3 rounded-xl bg-white p-5 shadow-raised">
          {site.providers?.sms?.test && <TestBadge>پیامک آزمایشی — کد در لاگ سرور چاپ می‌شود</TestBadge>}
          {step === 1 ? (
            <form onSubmit={send} noValidate className="space-y-3">
              <label htmlFor="op-phone" className="block text-[13px] font-medium">شماره موبایل</label>
              <input id="op-phone" dir="ltr" inputMode="tel" autoComplete="username" value={phone} onChange={(e) => setPhone(e.target.value)} className={inp} placeholder="09123456789" />
              <Button type="submit" className="w-full" disabled={busy}>{busy ? 'لطفاً صبر کنید…' : 'ارسال کد'}</Button>
            </form>
          ) : (
            <form onSubmit={confirm} noValidate className="space-y-3">
              <p className="text-[13px] leading-6 text-muted">اگر این شماره در فروشگاه ثبت شده باشد، کد به آن پیامک می‌شود.</p>
              {dev && <p className="rounded-md bg-snow p-2 text-[12px]">کد آزمایشی: <strong dir="ltr">{dev}</strong></p>}
              <label htmlFor="op-code" className="block text-[13px] font-medium">کد تأیید</label>
              <input id="op-code" dir="ltr" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} className={inp} />
              {reset && <><label htmlFor="op-pw" className="block text-[13px] font-medium">رمز عبور جدید</label><input id="op-pw" type="password" dir="ltr" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inp} /></>}
              <Button type="submit" className="w-full" disabled={busy}>{reset ? 'تغییر رمز و ورود' : 'ورود'}</Button>
              <button type="button" disabled={left > 0 || busy} onClick={send} className="text-[12px] text-primary disabled:text-subtle">{left > 0 ? `ارسال دوباره تا ${left} ثانیه دیگر` : 'ارسال دوبارهٔ کد'}</button>
            </form>
          )}
          {msg && <p role="alert" className="text-[13px] text-primary">{msg}</p>}
          <p className="text-center text-[13px] text-muted"><Link to="/login/" className="text-primary hover:underline">ورود با رمز عبور</Link></p>
        </div>
      </Container>
    </>
  )
}
