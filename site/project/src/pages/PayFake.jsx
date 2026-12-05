import { useEffect, useState } from 'react'
import { Container, PageTitle, Button } from '../components/ui/index.jsx'
import TestBadge from '../components/shop/TestBadge.jsx'
import { useSearchParams, withBase } from '../router.jsx'
import { api } from '../api/client.js'
import { formatPrice, toFa } from '../utils/format.js'

// شبیه‌ساز درگاه پرداخت (kind="payment") و شبیه‌ساز تأیید اعتبار دانا (kind="installment").
// فقط وقتی ارائه‌دهندهٔ فیک فعال است کار می‌کند؛ با ارائه‌دهندهٔ واقعی کاربر مستقیم به درگاه واقعی می‌رود و این صفحه استفاده نمی‌شود.
export default function PayFake({ kind }) {
  const authority = useSearchParams().get('authority') || ''
  const [info, setInfo] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const inst = kind === 'installment'
  useEffect(() => {
    if (!authority) { setErr('شناسهٔ تراکنش نامعتبر است.'); return }
    api(`/api/fake/${kind}/${encodeURIComponent(authority)}`).then(setInfo).catch((e) => setErr(e.message))
  }, [authority, kind])
  const decide = async (result) => {
    setBusy(true); setErr('')
    try { const r = await api(`/api/fake/${kind}/${encodeURIComponent(authority)}/decide`, { method: 'POST', body: { result } }); window.location.assign(withBase(r.returnUrl)) }
    catch (e) { setErr(e.message); setBusy(false) }
  }
  return (
    <>
      <PageTitle>{inst ? 'شبیه‌ساز تأیید اعتبار (دانا)' : 'شبیه‌ساز درگاه پرداخت'}</PageTitle>
      <Container className="pb-8">
        <div className="mx-auto max-w-md space-y-4 rounded-xl bg-white p-5 shadow-raised">
          <TestBadge>حالت آزمایشی — هیچ پولی جابه‌جا نمی‌شود</TestBadge>
          {info && (
            <dl className="space-y-1 rounded-lg bg-snow p-3 text-[13px]">
              <div className="flex justify-between"><dt className="text-subtle">سفارش</dt><dd dir="ltr">{info.orderCode}</dd></div>
              <div className="flex justify-between"><dt className="text-subtle">مبلغ</dt><dd>{formatPrice(info.amount)}</dd></div>
              {inst && info.months && <div className="flex justify-between"><dt className="text-subtle">مدت اقساط</dt><dd>{toFa(info.months)} ماه</dd></div>}
            </dl>
          )}
          {err && <p role="alert" className="text-[13px] text-primary">{err}</p>}
          {info && info.status === 'pending' && !info.decided && (
            <div className="grid gap-2">
              <Button disabled={busy} onClick={() => decide('success')}>{inst ? 'تأیید اعتبار' : 'پرداخت موفق'}</Button>
              <Button variant="outline" disabled={busy} onClick={() => decide('fail')}>{inst ? 'رد اعتبار' : 'پرداخت ناموفق'}</Button>
            </div>
          )}
          {info && (info.status !== 'pending' || info.decided) && <p className="text-[13px] text-muted">برای این تراکنش قبلاً نتیجه ثبت شده است.</p>}
        </div>
      </Container>
    </>
  )
}
