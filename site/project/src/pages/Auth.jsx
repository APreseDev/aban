import { useEffect, useState } from 'react'
import { Container, PageTitle, Button } from '../components/ui/index.jsx'
import { Link, useRouter, useSearchParams } from '../router.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useData } from '../context/DataContext.jsx'
import { api } from '../api/client.js'

const inp = 'h-10 w-full rounded-md border border-silver bg-white px-3 text-[14px] focus:border-primary'
const safeNext = (n) => (n && /^\/(?!\/)/.test(n) ? n : null)

export default function Auth({ mode }) {
  const isReg = mode === 'register'
  const { user, accept } = useAuth()
  const { online } = useData()
  const { navigate } = useRouter()
  const next = safeNext(useSearchParams().get('next'))
  const [f, setF] = useState({ name: '', phone: '', password: '', password2: '', referral: '' })
  const [err, setErr] = useState({})
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  // کارت ۷.۱ — جریان ورود دومرحله‌ای: stage «verify» (کد authenticator/بازیابی) یا «enroll» (ثبت اجباری کارکنان)
  const [mfaSt, setMfaSt] = useState(null) // { stage, token, secret?, uri?, recoveryCodes? }
  const [mfaCode, setMfaCode] = useState('')

  const go = (u) => navigate(next || (u.role === 'admin' ? '/admin/' : '/account/'), { replace: true })
  useEffect(() => { if (user && !mfaSt) go(user) }, [user]) // eslint-disable-line react-hooks/exhaustive-deps
  // کارت ۶.۲ — کد معرف از لینک دعوت (/register/?ref=CODE) پیش‌پر می‌شود
  const refParam = (useSearchParams().get('ref') || '').trim().toUpperCase()
  useEffect(() => { if (isReg && refParam) setF((s) => ({ ...s, referral: s.referral || refParam })) }, [isReg, refParam]) // eslint-disable-line react-hooks/exhaustive-deps

  const on = (k) => (e) => { setF({ ...f, [k]: e.target.value }); if (err[k]) setErr({ ...err, [k]: undefined }) }
  const digits = (x) => x.replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[\s-]/g, '')

  const submit = async (e) => {
    e.preventDefault(); setMsg('')
    const n = {}
    if (isReg && f.name.trim().length < 2) n.name = 'نام را وارد کنید.'
    if (!/^09\d{9}$/.test(digits(f.phone))) n.phone = 'شماره موبایل معتبر وارد کنید (مثال: 09123456789).'
    if (!f.password) n.password = 'رمز عبور را وارد کنید.'
    else if (isReg && f.password.length < 8) n.password = 'رمز عبور باید حداقل ۸ نویسه باشد.'
    if (isReg && f.password2 !== f.password) n.password2 = 'تکرار رمز با رمز یکسان نیست.'
    setErr(n)
    if (Object.keys(n).length) return
    setBusy(true)
    try {
      if (isReg) go(await accept(await api('/api/auth/register', { method: 'POST', body: { name: f.name.trim(), phone: digits(f.phone), password: f.password, referral: f.referral.trim().toUpperCase() || undefined } })))
      else {
        const r = await api('/api/auth/login', { method: 'POST', body: { phone: digits(f.phone), password: f.password } })
        // کارت ۷.۱ — پاسخ mfaRequired یعنی نشست کامل هنوز صادر نشده؛ به مرحلهٔ کد می‌رویم
        if (r.mfaRequired) { setMfaSt({ stage: r.enroll ? 'enroll' : 'verify', token: r.mfaToken }); setMsg('') }
        else go(accept(r))
      }
    }
    catch (x) { setErr(x.details || {}); setMsg(x.status === 0 ? 'سرور در دسترس نیست.' : x.message) } finally { setBusy(false) }
  }

  /* ---------- ورود دومرحله‌ای (کارت ۷.۱) ---------- */
  const mfaVerify = async (e) => {
    e.preventDefault(); setMsg(''); setBusy(true)
    try { go(accept(await api('/api/auth/mfa/verify', { method: 'POST', token: mfaSt.token, body: { code: mfaCode.trim() } }))) }
    catch (x) { setMsg(x.message) } finally { setBusy(false) }
  }
  const mfaStartSetup = async () => {
    setMsg(''); setBusy(true)
    try { const r = await api('/api/auth/mfa/setup', { method: 'POST', token: mfaSt.token }); setMfaSt((s) => ({ ...s, ...r })) }
    catch (x) { setMsg(x.message) } finally { setBusy(false) }
  }
  const mfaEnable = async (e) => {
    e.preventDefault(); setMsg(''); setBusy(true)
    try { const r = await api('/api/auth/mfa/enable', { method: 'POST', token: mfaSt.token, body: { code: mfaCode.trim() } }); setMfaSt((s) => ({ ...s, enabled: true, ...r })) }
    catch (x) { setMsg(x.message) } finally { setBusy(false) }
  }
  const mfaDone = async () => {
    // پس از ثبت، ورود دوباره از اول: این‌بار مرحلهٔ «verify» می‌آید
    setMsg(''); setBusy(true)
    try {
      const r = await api('/api/auth/login', { method: 'POST', body: { phone: digits(f.phone), password: f.password } })
      if (r.mfaRequired) setMfaSt({ stage: 'verify', token: r.mfaToken })
      else go(accept(r))
    } catch (x) { setMsg(x.message) } finally { setBusy(false) }
  }
  const mfaBlock = mfaSt && !isReg && (
    <form onSubmit={mfaSt.stage === 'enroll' ? (mfaSt.enabled ? mfaDone : mfaSt.secret ? mfaEnable : mfaStartSetup) : mfaVerify} noValidate className="space-y-3">
      {mfaSt.stage === 'verify' && <>
        <p className="text-[14px] leading-7">کد ۶ رقمی اپ authenticator (یا یکی از کدهای بازیابی) را وارد کنید.</p>
        <div>
          <label htmlFor="a-mfacode" className="mb-1 block text-[13px] font-medium">کد تأیید دومرحله‌ای</label>
          <input id="a-mfacode" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} dir="ltr" inputMode="numeric" autoComplete="one-time-code" className={inp} />
        </div>
      </>}
      {mfaSt.stage === 'enroll' && !mfaSt.secret && <p className="text-[14px] leading-7">برای این حساب کارکنانی، ورود دومرحله‌ای اجباری است. برای شروع ثبت، دکمهٔ زیر را بزنید.</p>}
      {mfaSt.stage === 'enroll' && mfaSt.secret && !mfaSt.enabled && <>
        <p className="text-[14px] leading-7">این رمز را در اپ authenticator (مثل Google Authenticator) به‌صورت دستی وارد کنید یا URI را در اپ باز کنید، سپس کد ۶ رقمی را وارد کنید:</p>
        <p dir="ltr" className="break-all rounded-md bg-neutral-100 p-2 font-mono text-[13px] select-all">{mfaSt.secret}</p>
        <p dir="ltr" className="break-all text-[11px] text-muted select-all">{mfaSt.uri}</p>
        <div>
          <label htmlFor="a-mfacode2" className="mb-1 block text-[13px] font-medium">کد ۶ رقمی از اپ</label>
          <input id="a-mfacode2" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} dir="ltr" inputMode="numeric" className={inp} />
        </div>
      </>}
      {mfaSt.stage === 'enroll' && mfaSt.enabled && <>
        <p className="text-[14px] leading-7">ورود دومرحله‌ای فعال شد. این کدهای بازیابی را در جای امن ذخیره کنید — فقط همین یک‌بار نمایش داده می‌شوند:</p>
        <ul className="grid grid-cols-2 gap-1 rounded-md bg-neutral-100 p-3 font-mono text-[13px]" dir="ltr">
          {mfaSt.recoveryCodes.map((c) => <li key={c} className="select-all">{c}</li>)}
        </ul>
      </>}
      {msg && <p role="alert" className="text-[13px] text-primary">{msg}</p>}
      <Button type="submit" disabled={busy} className="w-full">
        {mfaSt.stage === 'enroll' && !mfaSt.secret ? 'شروع ثبت ورود دومرحله‌ای' : mfaSt.stage === 'enroll' && !mfaSt.enabled ? 'تأیید و فعال‌سازی' : mfaSt.stage === 'enroll' ? 'ادامهٔ ورود' : 'تأیید و ورود'}
      </Button>
    </form>
  )

  const field = (k, label, props = {}) => (
    <div>
      <label htmlFor={`a-${k}`} className="mb-1 block text-[13px] font-medium">{label}</label>
      <input id={`a-${k}`} value={f[k]} onChange={on(k)} aria-invalid={!!err[k]} aria-describedby={err[k] ? `a-${k}-e` : undefined} className={inp} {...props} />
      {err[k] && <p id={`a-${k}-e`} className="mt-1 text-[12px] text-primary">{err[k]}</p>}
    </div>
  )
  const q = next ? `?next=${encodeURIComponent(next)}` : ''

  return (
    <>
      <PageTitle>{isReg ? 'ثبت‌نام' : 'ورود به حساب کاربری'}</PageTitle>
      <Container className="pb-8">
        <div className="mx-auto max-w-md rounded-xl bg-white p-5 shadow-raised">
          {!online ? <p className="text-[14px] leading-7 text-muted">ورود و ثبت‌نام فقط زمانی کار می‌کند که سرور در دسترس باشد.</p> : mfaBlock || (
            <form onSubmit={submit} noValidate className="space-y-3">
              {isReg && field('name', 'نام و نام خانوادگی', { autoComplete: 'name' })}
              {field('phone', 'شماره موبایل', { dir: 'ltr', inputMode: 'tel', autoComplete: 'username', placeholder: '09123456789' })}
              {field('password', 'رمز عبور', { type: 'password', dir: 'ltr', autoComplete: isReg ? 'new-password' : 'current-password' })}
              {isReg && field('password2', 'تکرار رمز عبور', { type: 'password', dir: 'ltr', autoComplete: 'new-password' })}
              {isReg && field('referral', 'کد معرف (اختیاری)', { dir: 'ltr', autoComplete: 'off', placeholder: 'مثلاً AB12CD34' })}
              {msg && <p role="alert" className="text-[13px] text-primary">{msg}</p>}
              <Button type="submit" disabled={busy} className="w-full">{busy ? 'لطفاً صبر کنید…' : isReg ? 'ثبت‌نام' : 'ورود'}</Button>
              <p className="text-center text-[13px] text-muted">
                {isReg ? <>حساب دارید؟ <Link to={`/login/${q}`} className="text-primary hover:underline">وارد شوید</Link></> : <>حساب ندارید؟ <Link to={`/register/${q}`} className="text-primary hover:underline">ثبت‌نام کنید</Link></>}
              </p>
              {!isReg && <p className="text-center text-[13px] text-muted"><Link to={`/login/otp/${q}`} className="text-primary hover:underline">ورود با کد پیامکی</Link> · <Link to="/forgot/" className="text-primary hover:underline">فراموشی رمز</Link></p>}
            </form>
          )}
        </div>
      </Container>
    </>
  )
}
