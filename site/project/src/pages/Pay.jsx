import { useEffect, useState } from 'react'
import { Container, PageTitle, Button } from '../components/ui/index.jsx'
import TestBadge from '../components/shop/TestBadge.jsx'
import InstallmentTable from '../components/shop/InstallmentTable.jsx'
import { useSearchParams, withBase } from '../router.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useData } from '../context/DataContext.jsx'
import { api } from '../api/client.js'
import { formatPrice } from '../utils/format.js'
import { readLast, writeLast } from './PayReturn.jsx'

// صفحهٔ پرداخت یک سفارش ثبت‌شده (پرداخت مجدد یا پرداخت بعد از ثبت). مبلغ از سرور خوانده می‌شود.
export default function Pay() {
  const sp = useSearchParams()
  const code = (sp.get('code') || '').toUpperCase()
  const { token } = useAuth()
  const { site } = useData()
  const last = readLast()
  const [phone, setPhone] = useState(last?.code === code ? last.phone : '')
  const [order, setOrder] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [months, setMonths] = useState(null)
  const prov = site.providers || {}
  const lookup = async () => {
    setErr('')
    try {
      const o = await api(`/api/orders/track?code=${encodeURIComponent(code)}&phone=${encodeURIComponent(phone)}`)
      setOrder(o); writeLast({ code, phone })
    } catch (e) { setOrder(null); setErr(e.message) }
  }
  useEffect(() => { if (token && code) api('/api/orders/mine', { token }).then((l) => { const o = l.find((x) => x.code === code); if (o) { setOrder(o); setPhone(o.phone); writeLast({ code, phone: o.phone }) } }).catch(() => {}) }, [token, code])
  useEffect(() => { if (order?.installmentMonths) setMonths(order.installmentMonths) }, [order])
  const start = async (method) => {
    setBusy(true); setErr('')
    try {
      const r = await api('/api/payments/start', { method: 'POST', token: token || undefined, timeout: 30000, body: { code, phone, method, months: method === 'installment' ? months : undefined } })
      window.location.assign(withBase(r.redirectUrl))
    } catch (e) {
      // خطای شبکه: نتیجه نامعلوم است — وضعیت واقعی سفارش دوباره از سرور پرسیده می‌شود
      if (!e.status) { lookup(); setErr('ارتباط قطع شد؛ وضعیت پرداخت سفارش دوباره از سرور بررسی می‌شود.') }
      else setErr(e.details?.months || e.message)
      setBusy(false)
    }
  }
  const payable = order && order.status !== 'cancelled' && order.paymentStatus !== 'paid'
  return (
    <>
      <PageTitle>پرداخت سفارش</PageTitle>
      <Container className="pb-8">
        <div className="mx-auto max-w-md space-y-4 rounded-xl bg-white p-5 shadow-raised">
          {prov.payment?.test && <TestBadge>حالت آزمایشی</TestBadge>}
          {!order ? (
            <>
              <p className="text-[13px] text-muted">کد سفارش: <strong dir="ltr">{code || '—'}</strong></p>
              <label htmlFor="pp" className="block text-[13px] font-medium">شمارهٔ موبایل سفارش</label>
              <input id="pp" dir="ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="h-10 w-full rounded-md border border-silver px-3 text-[14px]" placeholder="09123456789" />
              <Button onClick={lookup} disabled={!code || !phone}>مشاهده سفارش</Button>
            </>
          ) : (
            <>
              <dl className="space-y-1 rounded-lg bg-snow p-3 text-[13px]">
                <div className="flex justify-between"><dt className="text-subtle">کد سفارش</dt><dd dir="ltr" className="text-primary">{order.code}</dd></div>
                <div className="flex justify-between"><dt className="text-subtle">مبلغ قابل پرداخت</dt><dd className="font-semibold">{formatPrice(order.total)}</dd></div>
                <div className="flex justify-between"><dt className="text-subtle">وضعیت پرداخت</dt><dd>{{ paid: 'پرداخت‌شده', failed: 'ناموفق', pending: 'در انتظار پرداخت' }[order.paymentStatus]}</dd></div>
              </dl>
              {payable ? (
                <>
                  {site.onlinePayment !== false && <Button className="w-full" disabled={busy} onClick={() => start('online')}>پرداخت آنلاین</Button>}
                  {site.installmentPayment !== false && (
                    <div className="space-y-2 border-t border-silver/60 pt-3">
                      <InstallmentTable amount={order.total} selected={months} onSelect={setMonths} />
                      <Button className="w-full" variant="outline" disabled={busy || !months} onClick={() => start('installment')}>پرداخت اقساطی (دانا)</Button>
                    </div>
                  )}
                </>
              ) : <p className="text-[13px] text-muted">{order.paymentStatus === 'paid' ? 'این سفارش پرداخت شده است.' : 'این سفارش قابل پرداخت نیست.'}</p>}
            </>
          )}
          {err && <p role="alert" className="text-[13px] text-primary">{err}</p>}
        </div>
      </Container>
    </>
  )
}
