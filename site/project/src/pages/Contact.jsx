import { InstagramCard } from '../components/ui/Instagram.jsx'
import { useEffect, useState } from 'react'
import { Container, PageTitle, Button } from '../components/ui/index.jsx'
import { useData } from '../context/DataContext.jsx'
import { api } from '../api/client.js'
import { faDigits } from '../utils/format.js'

export default function Contact() {
  const [f, setF] = useState({ name: '', phone: '', msg: '' })
  const [err, setErr] = useState({})
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const [srvErr, setSrvErr] = useState('')
  const { online, site } = useData()
  // پیوند «فروشگاه حضوری» (/contact/#store) به بخش نشانی می‌رود
  useEffect(() => { if (window.location.hash === '#store') document.getElementById('store')?.scrollIntoView() }, [])
  const on = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const submit = async (e) => {
    e.preventDefault()
    setSrvErr(''); setDone(false)
    const n = {}
    if (f.name.trim().length < 2) n.name = 'نام را وارد کنید.'
    if (!/^09\d{9}$/.test(f.phone.replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))) n.phone = 'شماره موبایل معتبر وارد کنید (مثلاً 09123456789).'
    if (f.msg.trim().length < 5) n.msg = 'پیام را وارد کنید.'
    setErr(n)
    if (Object.keys(n).length) return
    if (!online) { setDone(true); return }
    setBusy(true)
    try {
      await api('/api/contact', { method: 'POST', body: { name: f.name, phone: f.phone, message: f.msg } })
      setDone(true); setF({ name: '', phone: '', msg: '' })
    } catch (x) {
      if (x.details) setErr({ name: x.details.name, phone: x.details.phone, msg: x.details.message })
      else setSrvErr(x.message)
    } finally { setBusy(false) }
  }
  const inp = 'w-full rounded-md border border-silver bg-white px-3 py-2 text-[14px]'
  return (
    <>
      <PageTitle>تماس با ما</PageTitle>
      <Container className="grid gap-8 py-8 md:grid-cols-2">
        <div className="h-fit space-y-4 rounded-xl bg-white p-5 shadow-raised text-[14px] leading-7">
          <h2 className="text-[20px] font-semibold text-primary">اطلاعات تماس</h2>
          <p id="store"><strong>نشانی:</strong> {site.address} {site.address && <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(site.address)}`} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">مسیریابی <span dir="ltr">›</span></a>}</p>
          {site.email && <p><strong>ایمیل:</strong> <a dir="ltr" className="inline-block text-primary" href={`mailto:${site.email}`}>{site.email}</a></p>}
          <p><strong>ساعات کاری:</strong> {site.hours}</p>
          <InstagramCard />
          <div><strong>تلفن:</strong> <ul>{site.phones.map((p) => <li key={p}><a dir="ltr" className="inline-block text-primary" href={`tel:${p}`}>{faDigits(p)}</a></li>)}</ul></div>
        </div>
        <form onSubmit={submit} noValidate className="space-y-4 rounded-xl bg-white p-5 shadow-raised">
          {!online && <p className="rounded-md bg-gold/20 p-2 text-[12px]">سرور در دسترس نیست؛ ارسال پیام فعلاً ذخیره نمی‌شود. برای تماس از شماره‌های سمت راست استفاده کنید.</p>}
          {[['name', 'نام', 'text'], ['phone', 'شماره موبایل', 'tel']].map(([k, l, t]) => (
            <div key={k}><label htmlFor={k} className="mb-1 block text-[13px] font-medium">{l}</label>
              <input id={k} type={t} value={f[k]} onChange={on(k)} aria-invalid={!!err[k]} aria-describedby={err[k] ? `${k}-e` : undefined} className={inp} dir={k === 'phone' ? 'ltr' : undefined} />
              {err[k] && <p id={`${k}-e`} className="mt-1 text-[12px] text-primary">{err[k]}</p>}</div>
          ))}
          <div><label htmlFor="msg" className="mb-1 block text-[13px] font-medium">پیام</label>
            <textarea id="msg" rows={4} value={f.msg} onChange={on('msg')} aria-invalid={!!err.msg} className={inp} />
            {err.msg && <p className="mt-1 text-[12px] text-primary">{err.msg}</p>}</div>
          <Button type="submit" disabled={busy}>{busy ? 'در حال ارسال…' : 'ارسال پیام'}</Button>
          {done && <p role="status" className="text-[13px] text-muted">{online ? 'پیام شما ثبت شد؛ به‌زودی با شما تماس می‌گیریم.' : 'اطلاعات معتبر است؛ ولی سرور در دسترس نبود و چیزی ثبت نشد.'}</p>}
          {srvErr && <p role="alert" className="text-[13px] text-primary">{srvErr}</p>}
        </form>
      </Container>
    </>
  )
}
