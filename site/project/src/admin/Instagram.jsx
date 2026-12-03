import { useCallback, useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { btn, fa, Field, Input } from './kit.jsx'

export default function Instagram({ token, toast, onChanged }) {
  const [d, setD] = useState(null)
  const [f, setF] = useState({ username: '', manualFollowers: '', token: '' })
  const [errs, setErrs] = useState({})
  const [busy, setBusy] = useState('')
  const apply = (x) => { setD(x); setF({ username: x.username, manualFollowers: x.manualFollowers ?? '', token: '' }) }
  const load = useCallback(() => api('/api/admin/instagram', { token }).then(apply).catch((e) => toast(e.message, true)), [token, toast])
  useEffect(() => { load() }, [load])
  if (!d) return <p role="status" className="text-muted">در حال بارگذاری…</p>
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  const save = async (e, extra = {}) => {
    e?.preventDefault(); setBusy('save'); setErrs({})
    try {
      const body = { username: f.username, manualFollowers: f.manualFollowers, ...extra }
      if (f.token.trim()) body.token = f.token
      apply(await api('/api/admin/instagram', { method: 'PUT', token, body })); toast('ذخیره شد.'); onChanged?.()
    } catch (x) { setErrs(x.details || {}); toast(x.message, true) } finally { setBusy('') }
  }
  const refresh = async () => {
    setBusy('refresh')
    try { const r = await api('/api/admin/instagram/refresh', { method: 'POST', token }); apply(r.instagram); toast(r.ok ? `تعداد دنبال‌کننده: ${fa(r.followers)}` : r.error, !r.ok); onChanged?.() }
    catch (x) { toast(x.message, true) } finally { setBusy('') }
  }

  return (
    <section aria-labelledby="ig-h">
      <h1 id="ig-h" className="mb-1 text-[20px] font-semibold">اینستاگرام</h1>
      <p className="mb-4 max-w-2xl text-[13px] leading-7 text-muted">با ثبت نام کاربری، کارت «ما را در اینستاگرام دنبال کنید» در پاورقی و صفحه تماس نمایش داده می‌شود و با کلیک، مستقیم صفحه اینستاگرام شما در تب جدید باز می‌شود. برای نمایش خودکار تعداد دنبال‌کننده‌ها، توکن اینستاگرام را هم وارد کنید.</p>
      <div className="mb-4 grid max-w-3xl gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-white p-4 shadow-raised"><p className="text-[12px] text-muted">دنبال‌کننده‌ها (نمایش در سایت)</p><p className="mt-1 text-[22px] font-bold">{d.followers != null ? fa(d.followers) : '—'}</p></div>
        <div className="rounded-xl bg-white p-4 shadow-raised"><p className="text-[12px] text-muted">منبع</p><p className="mt-1 text-[14px] font-semibold">{d.hasToken && d.followersAt ? 'خودکار (اینستاگرام)' : d.manualFollowers != null ? 'عدد دستی' : '—'}</p></div>
        <div className="rounded-xl bg-white p-4 shadow-raised"><p className="text-[12px] text-muted">آخرین به‌روزرسانی</p><p className="mt-1 text-[14px] font-semibold">{d.followersAt ? new Date(d.followersAt).toLocaleString('fa-IR') : '—'}</p></div>
      </div>
      {d.error && <p role="alert" className="mb-3 max-w-3xl rounded-md bg-primary/10 p-3 text-[12px] leading-6 text-primary">آخرین خطا: {d.error}</p>}
      <form onSubmit={save} noValidate className="grid max-w-3xl gap-3 rounded-xl bg-white p-4 shadow-raised sm:grid-cols-2">
        <Field label="نام کاربری اینستاگرام" error={errs.username} hint="مثلاً aban — آدرس کامل صفحه هم قبول است."><Input dir="ltr" value={f.username} onChange={set('username')} placeholder="username" /></Field>
        <Field label="تعداد دنبال‌کننده (دستی)" error={errs.manualFollowers} hint="فقط وقتی توکن ندارید یا اتصال خطا دارد استفاده می‌شود."><Input type="number" min="0" value={f.manualFollowers} onChange={set('manualFollowers')} /></Field>
        <Field label={d.hasToken ? 'توکن اینستاگرام (ثبت شده؛ برای تعویض، توکن جدید بنویسید)' : 'توکن اینستاگرام (برای شمارش خودکار)'} error={errs.token} hint="توکن فقط روی سرور نگه‌داری می‌شود و هیچ‌جا نمایش داده نمی‌شود." className="sm:col-span-2"><Input dir="ltr" type="password" autoComplete="off" value={f.token} onChange={set('token')} placeholder={d.hasToken ? '••••••••••••' : 'IGAA…'} /></Field>
        <details className="rounded-lg bg-snow p-3 text-[12px] leading-7 text-muted sm:col-span-2">
          <summary className="cursor-pointer font-medium text-ink">راهنمای گرفتن توکن</summary>
          <ol className="mt-2 list-decimal space-y-1 ps-5">
            <li>صفحه اینستاگرام باید «حرفه‌ای» (Business یا Creator) باشد (در تنظیمات اینستاگرام: Switch to professional account).</li>
            <li>در developers.facebook.com یک اپ از نوع Business بسازید و محصول «Instagram» را اضافه کنید.</li>
            <li>در بخش «API setup with Instagram business login» روی «Generate token» بزنید، وارد اینستاگرام شوید و توکن را کپی کنید (۶۰ روز اعتبار).</li>
            <li>توکن را همین‌جا بچسبانید. سرور خودش هر ساعت تعداد را می‌گیرد و پیش از انقضا توکن را تمدید می‌کند.</li>
          </ol>
        </details>
        <div className="flex flex-wrap justify-end gap-2 sm:col-span-2">
          {d.hasToken && <button type="button" className={btn.danger} disabled={!!busy} onClick={(e) => window.confirm('توکن حذف شود؟') && save(e, { clearToken: true })}>حذف توکن</button>}
          <button type="button" className={btn.ghost} disabled={!!busy || !d.hasToken} onClick={refresh}>{busy === 'refresh' ? 'در حال دریافت…' : 'دریافت همین حالا'}</button>
          <button type="submit" className={btn.primary} disabled={!!busy}>{busy === 'save' ? 'در حال ذخیره…' : 'ذخیره'}</button>
        </div>
      </form>
    </section>
  )
}
