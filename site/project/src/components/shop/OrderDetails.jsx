import { formatPrice, toFa, faDateTime } from '../../utils/format.js'

export const statusFa = { pending: 'در انتظار تأیید', confirmed: 'تأیید شده', shipped: 'ارسال شده', delivered: 'تحویل داده شده', cancelled: 'لغو شده' }
export const payFa = { cash: 'نقدی (هماهنگی تلفنی)', online: 'پرداخت آنلاین', installment: 'اقساطی (دانا)' }
export const payStFa = { pending: 'در انتظار پرداخت', paid: 'پرداخت‌شده', failed: 'پرداخت ناموفق' }
export const shipFa = { post: 'ارسال به نشانی', tipax: 'تیپاکس', barbari: 'باربری', pickup: 'تحویل حضوری از فروشگاه' }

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
      <dl className="space-y-1 rounded-lg bg-snow p-3">
        {row('تحویل‌گیرنده', o.name)}{row('موبایل', o.phone && <span dir="ltr">{o.phone}</span>)}
        {row('نشانی', [o.province, o.city, o.address].filter(Boolean).join('، '))}{row('کد پستی', o.postal && <span dir="ltr">{o.postal}</span>)}
        {row('روش ارسال', shipFa[o.shipMethod])}{row('روش پرداخت', payFa[o.payment])}{o.payment !== 'cash' && row('وضعیت پرداخت', payStFa[o.paymentStatus])}{row('شمارهٔ پیگیری پرداخت', o.paymentRef && <span dir="ltr">{o.paymentRef}</span>)}{row('توضیحات', o.note)}
      </dl>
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
        {o.status !== 'cancelled' && o.phone && o.code && <a href={`/invoice/?code=${o.code}&phone=${o.phone}`} className="text-primary hover:underline">فاکتور قابل چاپ</a>}
        {o.status === 'delivered' && o.code && <a href={`/returns/?code=${o.code}&phone=${o.phone || ''}`} className="text-primary hover:underline">درخواست مرجوعی</a>}
        {o.status !== 'cancelled' && o.paymentStatus !== 'paid' && o.code && <a href={`/pay/?code=${o.code}`} className="text-primary hover:underline">پرداخت سفارش</a>}
      </div>
    </div>
  )
}
