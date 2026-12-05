import { useState } from 'react'
import { Container, PageTitle, Button } from '../components/ui/index.jsx'
import { useData } from '../context/DataContext.jsx'
import { api } from '../api/client.js'
import { faDigits } from '../utils/format.js'
import OrderDetails from '../components/shop/OrderDetails.jsx'


export default function TrackOrder() {
  const { online, site } = useData()
  // کارت ۴.۸ — لینک «پیگیری مرسوله» از حساب کاربری با کد/تلفن از پر می‌شود
  const q = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams()
  const [f, setF] = useState({ code: q.get('code') || '', phone: q.get('phone') || '' })
  const [res, setRes] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const inp = 'h-10 w-full rounded-md border border-silver bg-white px-3 text-[14px] focus:border-primary'

  const submit = async (e) => {
    e.preventDefault(); setErr(''); setRes(null); setBusy(true)
    try { setRes(await api(`/api/orders/track?code=${encodeURIComponent(f.code.trim())}&phone=${encodeURIComponent(f.phone.trim())}`)) }
    catch (x) { setErr(x.status === 404 ? 'سفارشی با این کد و شماره موبایل پیدا نشد.' : x.details ? Object.values(x.details)[0] : x.message) }
    finally { setBusy(false) }
  }

  return (
    <>
      <PageTitle>پیگیری سفارش</PageTitle>
      <Container className="grid gap-6 pb-4 md:grid-cols-2">
        <div className="rounded-xl bg-white p-5 shadow-raised">
          {online ? (
            <form onSubmit={submit} className="space-y-4" noValidate>
              <div><label htmlFor="code" className="mb-1 block text-[13px] font-medium">کد سفارش</label>
                <input id="code" dir="ltr" placeholder="AB100001" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} className={inp} /></div>
              <div><label htmlFor="phone" className="mb-1 block text-[13px] font-medium">شماره موبایل ثبت‌شده در سفارش</label>
                <input id="phone" dir="ltr" inputMode="tel" placeholder="09123456789" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} className={inp} /></div>
              <Button type="submit" disabled={busy}>{busy ? 'در حال بررسی…' : 'پیگیری'}</Button>
              {err && <p role="alert" className="text-[13px] text-primary">{err}</p>}
            </form>
          ) : (
            <p className="text-[14px] leading-7 text-muted">پیگیری آنلاین در حال حاضر در دسترس نیست. برای پیگیری سفارش با <a dir="ltr" className="text-primary" href={`tel:${site.phones[0]}`}>{faDigits(site.phones[0])}</a> تماس بگیرید.</p>
          )}
        </div>
        {res && (
          <div className="rounded-xl bg-white p-5 shadow-raised" role="status"><OrderDetails o={res} siteName={site.name} /></div>
        )}
      </Container>
    </>
  )
}
