import { useEffect, useState } from 'react'
import { Container, PageTitle, Button } from '../components/ui/index.jsx'
import { Link, useRouter, useSearchParams } from '../router.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useData } from '../context/DataContext.jsx'

const inp = 'h-10 w-full rounded-md border border-silver bg-white px-3 text-[14px] focus:border-primary'
const safeNext = (n) => (n && /^\/(?!\/)/.test(n) ? n : null)

export default function Auth({ mode }) {
  const isReg = mode === 'register'
  const { user, login, register } = useAuth()
  const { online } = useData()
  const { navigate } = useRouter()
  const next = safeNext(useSearchParams().get('next'))
  const [f, setF] = useState({ name: '', phone: '', password: '', password2: '', referral: '' })
  const [err, setErr] = useState({})
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const go = (u) => navigate(next || (u.role === 'admin' ? '/admin/' : '/account/'), { replace: true })
  useEffect(() => { if (user) go(user) }, [user]) // eslint-disable-line react-hooks/exhaustive-deps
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
    try { go(isReg ? await register(f.name.trim(), digits(f.phone), f.password, f.referral.trim().toUpperCase() || undefined) : await login(digits(f.phone), f.password)) }
    catch (x) { setErr(x.details || {}); setMsg(x.status === 0 ? 'سرور در دسترس نیست.' : x.message) } finally { setBusy(false) }
  }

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
          {!online ? <p className="text-[14px] leading-7 text-muted">ورود و ثبت‌نام فقط زمانی کار می‌کند که سرور در دسترس باشد.</p> : (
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
