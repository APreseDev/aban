import { formatPrice, toFa, faDateTime } from '../../utils/format.js'
import { withBase } from '../../router.jsx'

export const statusFa = { pending: 'در انتظار تأیید', confirmed: 'تأیید شده', shipped: 'ارسال شده', delivered: 'تحویل داده شده', cancelled: 'لغو شده' }
export const payFa = { cash: 'نقدی (هماهنگی تلفنی)', online: 'پرداخت آنلاین', installment: 'اقساطی (دانا)' }
export const payStFa = { pending: 'در انتظار پرداخت', paid: 'پرداخت‌شده', failed: 'پرداخت ناموفق' }
export const shipFa = { post: 'ارسال به نشانی', tipax: 'تیپاکس', barbari: 'باربری', pickup: 'تحویل حضوری از فروشگاه' }

// کارت ۴.۸ — روند سفارش: سه مرحلهٔ قابل رهگیری + تاریخ ثبت (زمان‌ها از سرور می‌آیند)
export function Timeline({ o }) {
  if (o.status === 'cancelled') return <p role="status" className="print:hidden rounded-lg bg-snow p-2.5 text-[12px] text-primary">این سفارش لغو شده است.</p>
  const steps = [['pending', 'ثبت سفارش', o.createdAt], ['confirmed', 'تأیید و آماده‌سازی', null], ['shipped', 'ارسال مرسوله', o.shippedAt], ['delivered', 'تحویل به گیرنده', o.deliveredAt]]
  const cur = Math.max(0, steps.findIndex(([k]) => k === o.status))
  return (
    <ol className="print:hidden space-y-1.5 rounded-lg bg-snow p-3 text-[12px]" aria-label="روند سفارش">
      {steps.map(([k, label, at], i) => (
        <li key={k} className="flex flex-wrap items-center justify-between gap-2">
          <span className={i <= cur ? 'font-medium text-ink' : 'text-subtle'} aria-current={i === cur ? 'step' : undefined}>{i <= cur ? '✓ ' : '○ '}{label}</span>
          {i <= cur && at ? <span dir="ltr" className="text-subtle">{faDateTime(at)}</span> : i <= cur ? <span className="text-subtle">—</span> : null}
        </li>
      ))}
    </ol>
  )
}

// کارت ۴.۸ — رویدادهای رهگیری ارائه‌دهنده؛ برچسب «داده نمایشی» صادقانه وقتی سرویس آزمایشی است.
export function Tracking({ t }) {
  if (!t) return null
  const sim = !!t.provider?.test
  return (
    <div className="print:hidden rounded-lg bg-snow p-3 text-[12px]">
      <p className="mb-1 flex flex-wrap items-center gap-2"><b>رهگیری مرسوله:</b> <span dir="ltr" className="font-medium">{t.code}</span>
        {sim && <span className="rounded-full bg-white px-2 py-0.5 text-[11px] text-primary">داده نمایشی (آزمایشی)</span>}</p>
      {t.unavailable ? <p className="text-muted">اطلاعات رهگیری در حال حاضر در دسترس نیست؛ بعداً دوباره تلاش کنید یا با پشتیبانی تماس بگیرید.</p>
        : sim && <p className="mb-1 text-muted">این رویدادها از «{t.provider.label || 'شبیه‌ساز ارسال'}» می‌آیند؛ رهگیری واقعیِ پست/تیپاکس/باربری هنوز فعال نیست.</p>}
      {!t.unavailable && (t.events.length
        ? <ol className="space-y-1">{t.events.map((e, i) => (
            <li key={`${e.at}-${i}`} className="flex flex-wrap justify-between gap-2"><span>{e.title}{e.note ? <span className="text-muted"> — {e.note}</span> : null}</span><span dir="ltr" className="text-subtle">{faDateTime(e.at)}</span></li>
          ))}</ol>
        : <p className="text-muted">هنوز رویداد رهگیری ثبت نشده است.</p>)}
    </div>
  )
}

// جزئیات سفارش + فاکتور قابل چاپ (دکمهٔ «چاپ فاکتور»)
export default function OrderDetails({ o, siteName }) {
  const subtotal = o.subtotal ?? o.items.reduce((s, i) => s + i.price * i.qty, 0)
  const row = (k, v) => v ? <div className="flex justify-between gap-3"><dt className="text-subtle">{k}</dt><dd className="text-end">{v}</dd></div> : null
  return (
    <div className="space-y-3 text-[13px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p>{siteName && <span className="font-semibold">{siteName} — </span>}کد سفارش: <strong dir="ltr" className="text-primary">{o.code}</strong></p>
        <span className="rounded-full bg-snow px-2.5 py-0.5 text-[12px] font-medium text-primary">{statusFa[o.status] || o.status}</span>
      </div>
      {o.createdAt && <p className="text-subtle">تاریخ ثبت: {faDateTime(o.createdAt)}</p>}
      <Timeline o={o} />
      <dl className="space-y-1 rounded-lg bg-snow p-3">
        {row('تحویل‌گیرنده', o.name)}{row('موبایل', o.phone && <span dir="ltr">{o.phone}</span>)}
        {row('نشانی', [o.province, o.city, o.address].filter(Boolean).join('، '))}{row('کد پستی', o.postal && <span dir="ltr">{o.postal}</span>)}
        {row('روش ارسال', shipFa[o.shipMethod])}{row('روش پرداخت', payFa[o.payment])}{o.payment !== 'cash' && row('وضعیت پرداخت', payStFa[o.paymentStatus])}{row('شمارهٔ پیگیری پرداخت', o.paymentRef && <span dir="ltr">{o.paymentRef}</span>)}{row('توضیحات', o.note)}
        {row('کد رهگیری مرسوله', o.trackingCode && <span dir="ltr">{o.trackingCode}</span>)}
      </dl>
      <Tracking t={o.tracking} />
      <table className="w-full">
        <thead><tr className="border-b border-silver/60 text-subtle"><th className="py-1 text-start font-normal">کالا</th><th className="py-1 text-center font-normal">تعداد</th><th className="py-1 text-end font-normal">مبلغ</th></tr></thead>
        <tbody>{o.items.map((i, k) => <tr key={k} className="border-b border-silver/40"><td className="py-1.5">{i.name}</td><td className="py-1.5 text-center">{toFa(i.qty)}</td><td className="py-1.5 text-end">{formatPrice(i.price * i.qty)}</td></tr>)}</tbody>
      </table>
      <dl className="space-y-1">
        {row('جمع کالاها', formatPrice(subtotal))}
        {o.discount > 0 && row(`تخفیف${o.coupon ? ` (${o.coupon})` : ''}`, <span className="text-green-700">−{formatPrice(o.discount)}</span>)}
        {row('هزینه ارسال', o.shipMethod === 'pickup' ? 'رایگان' : o.shipping > 0 ? formatPrice(o.shipping) : 'هنگام تأیید سفارش اعلام می‌شود')}
        <div className="flex justify-between gap-3 border-t border-silver/60 pt-2 text-[14px] font-semibold"><dt>مبلغ نهایی</dt><dd>{formatPrice(o.total)}</dd></div>
      </dl>
      <div className="flex gap-4 text-[12px] print:hidden">
        {o.status !== 'cancelled' && o.phone && o.code && <a href={withBase(`/invoice/?code=${o.code}&phone=${o.phone}`)} className="text-primary hover:underline">فاکتور قابل چاپ</a>}
        {o.status === 'delivered' && o.code && <a href={withBase(`/returns/?code=${o.code}&phone=${o.phone || ''}`)} className="text-primary hover:underline">درخواست مرجوعی</a>}
        {o.status !== 'cancelled' && o.paymentStatus !== 'paid' && o.code && <a href={withBase(`/pay/?code=${o.code}`)} className="text-primary hover:underline">پرداخت سفارش</a>}
      </div>
    </div>
  )
}
