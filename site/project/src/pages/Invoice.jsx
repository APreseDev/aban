import { useEffect, useState } from 'react'
import { Container, Button } from '../components/ui/index.jsx'
import { useSearchParams } from '../router.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { api } from '../api/client.js'
import { formatPrice, toFa, faDateTime, faDigits } from '../utils/format.js'

const payFa = { cash: 'نقدی', online: 'آنلاین', installment: 'اقساطی' }
const stFa = { pending: 'در انتظار پرداخت', paid: 'پرداخت‌شده', failed: 'ناموفق' }

// پیش‌فاکتور (kind="proforma") و فاکتور سفارش (kind="invoice") قابل چاپ. دکمهٔ چاپ → «ذخیره به‌صورت PDF» مرورگر.
export default function Invoice({ kind }) {
  const sp = useSearchParams()
  const code = sp.get('code') || '', phone = sp.get('phone') || ''
  const { token } = useAuth()
  const [d, setD] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    const path = kind === 'proforma' ? `/api/proformas/${encodeURIComponent(code)}?phone=${encodeURIComponent(phone)}` : `/api/invoices/${encodeURIComponent(code)}?phone=${encodeURIComponent(phone)}`
    api(path, { token: token || undefined }).then(setD).catch((e) => setErr(e.message))
  }, [kind, code, phone, token])
  if (err) return <Container className="py-16 text-center"><p role="alert" className="text-primary">{err}</p></Container>
  if (!d) return <p role="status" className="py-16 text-center text-muted">در حال بارگذاری…</p>
  const s = d.seller, b = d.buyer
  const row = (k, v) => v ? <div className="flex gap-2"><dt className="text-subtle">{k}:</dt><dd>{v}</dd></div> : null
  return (
    <Container className="pb-10 pt-6">
      <div className="mx-auto max-w-3xl space-y-4 rounded-xl bg-white p-6 shadow-raised print:max-w-none print:p-0 print:shadow-none">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-silver pb-3">
          <div>
            <h1 className="text-[20px] font-bold">{d.kind === 'proforma' ? 'پیش‌فاکتور' : 'فاکتور فروش'}</h1>
            {d.kind === 'proforma' && <p className="text-[12px] text-primary">این سند پیش‌فاکتور است و ارزش فاکتور رسمی ندارد.</p>}
          </div>
          <dl className="space-y-0.5 text-[13px]">{row('شماره', <span dir="ltr">{d.number}</span>)}{row('تاریخ', faDateTime(d.date))}{d.validUntil && row('اعتبار تا', <>{faDateTime(d.validUntil)}{d.expired && <strong className="ms-1 text-primary">(منقضی)</strong>}</>)}</dl>
        </header>
        <section className="grid gap-3 text-[13px] sm:grid-cols-2">
          <div className="rounded-lg bg-snow p-3"><h2 className="mb-1 font-semibold">فروشنده</h2><dl className="space-y-0.5">{row('نام', s.name)}{row('کد اقتصادی', s.economicCode && <span dir="ltr">{s.economicCode}</span>)}{row('شناسه ملی', s.nationalId && <span dir="ltr">{s.nationalId}</span>)}{row('شماره ثبت', s.regNo)}{row('کد پستی', s.postal && <span dir="ltr">{s.postal}</span>)}{row('تلفن', s.phone && <span dir="ltr">{faDigits(s.phone)}</span>)}{row('نشانی', s.address)}</dl></div>
          <div className="rounded-lg bg-snow p-3"><h2 className="mb-1 font-semibold">خریدار</h2><dl className="space-y-0.5">{row('نام', b.company || b.name)}{b.company && row('نماینده', b.name)}{row('موبایل', b.phone && <span dir="ltr">{b.phone}</span>)}{row('کد اقتصادی', b.economicCode && <span dir="ltr">{b.economicCode}</span>)}{row('شناسه/کد ملی', b.nationalId && <span dir="ltr">{b.nationalId}</span>)}{row('نشانی', [b.province, b.city, b.address].filter(Boolean).join('، '))}{row('کد پستی', b.postal && <span dir="ltr">{b.postal}</span>)}</dl></div>
        </section>
        <table className="w-full text-[13px]">
          <thead><tr className="border-b border-silver text-subtle"><th className="py-1 text-start font-normal">#</th><th className="py-1 text-start font-normal">شرح کالا</th><th className="py-1 text-center font-normal">تعداد</th><th className="py-1 text-center font-normal">قیمت واحد</th><th className="py-1 text-end font-normal">مبلغ</th></tr></thead>
          <tbody>{d.items.map((i, k) => <tr key={k} className="border-b border-silver/40"><td className="py-1.5">{toFa(k + 1)}</td><td className="py-1.5">{i.name}{i.inStock === false && <span className="ms-1 text-[11px] text-primary">(ناموجود)</span>}</td><td className="py-1.5 text-center">{toFa(i.qty)}</td><td className="py-1.5 text-center">{formatPrice(i.price)}</td><td className="py-1.5 text-end">{formatPrice(i.total)}</td></tr>)}</tbody>
        </table>
        <dl className="ms-auto max-w-xs space-y-1 text-[13px]">
          <div className="flex justify-between"><dt>جمع کالاها</dt><dd>{formatPrice(d.subtotal)}</dd></div>
          {d.discount > 0 && <div className="flex justify-between"><dt>تخفیف{d.coupon ? ` (${d.coupon})` : ''}</dt><dd>−{formatPrice(d.discount)}</dd></div>}
          <div className="flex justify-between"><dt>هزینه ارسال</dt><dd>{d.shipping > 0 ? formatPrice(d.shipping) : 'رایگان / اعلام بعدی'}</dd></div>
          <div className="flex justify-between border-t border-silver pt-1 text-[15px] font-bold"><dt>مبلغ قابل پرداخت</dt><dd>{formatPrice(d.total)}</dd></div>
          {d.vatPercent > 0 && <p className="text-[11px] text-subtle">شامل مالیات بر ارزش افزوده {toFa(d.vatPercent)}٪ به مبلغ {formatPrice(d.vat)}</p>}
        </dl>
        {d.kind === 'invoice' && <p className="text-[13px]">روش پرداخت: {payFa[d.payment]} — وضعیت: <strong>{stFa[d.paymentStatus]}</strong>{d.paymentRef && <> — شمارهٔ پیگیری: <span dir="ltr">{d.paymentRef}</span></>}</p>}
        <div className="flex gap-2 print:hidden"><Button onClick={() => window.print()}>چاپ / ذخیره PDF</Button><Button to="/" variant="outline">بازگشت</Button></div>
      </div>
    </Container>
  )
}
