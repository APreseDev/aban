import { useEffect, useState } from 'react'
import { api } from '../../api/client.js'
import { formatPrice, toFa } from '../../utils/format.js'
import TestBadge from './TestBadge.jsx'

// جدول اقساط (نمونه با ارائه‌دهندهٔ فیک، واقعی با ارائه‌دهندهٔ واقعی). selected/onSelect اختیاری‌اند.
export default function InstallmentTable({ amount, selected, onSelect, onEligible }) {
  const [info, setInfo] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!(amount > 0)) { setInfo(null); return }
    let off = false
    api(`/api/installment/plans?amount=${Math.round(amount)}`).then((r) => { if (!off) { setInfo(r); setErr(''); onEligible?.(r) } }).catch((e) => { if (!off) { setInfo(null); setErr(e.message) } })
    return () => { off = true }
  }, [amount]) // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <p role="alert" className="text-[12px] text-primary">{err}</p>
  if (!info) return null
  if (!info.eligible) return <p className="text-[12px] leading-6 text-muted">پرداخت اقساطی برای سفارش‌های از {formatPrice(info.minAmount)} تا {formatPrice(info.maxAmount)} امکان‌پذیر است.</p>
  return (
    <div className="space-y-2">
      <p className="flex flex-wrap items-center gap-2 text-[12px] text-muted">جدول اقساط {info.sample && <TestBadge>نمونه</TestBadge>}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-[12px]">
          <thead><tr className="border-b border-silver/60 text-subtle">{onSelect && <th className="w-6" />}<th className="py-1 text-start font-normal">مدت</th><th className="py-1 text-center font-normal">پیش‌پرداخت</th><th className="py-1 text-center font-normal">هر قسط</th><th className="py-1 text-end font-normal">جمع کل</th></tr></thead>
          <tbody>
            {info.plans.map((p) => (
              <tr key={p.months} className={`border-b border-silver/40 ${selected === p.months ? 'bg-primary/5' : ''}`}>
                {onSelect && <td><input type="radio" name="inst-months" aria-label={`${toFa(p.months)} ماهه`} checked={selected === p.months} onChange={() => onSelect(p.months)} /></td>}
                <td className="py-1.5">{toFa(p.months)} ماهه</td><td className="py-1.5 text-center">{formatPrice(p.down)}</td><td className="py-1.5 text-center">{formatPrice(p.installment)}</td><td className="py-1.5 text-end">{formatPrice(p.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {info.sample && <p className="text-[11px] leading-5 text-subtle">مبلغ‌ها نمونه‌اند و شرایط واقعی اعتبار بعد از اتصال به سرویس واقعی اعلام می‌شود.</p>}
    </div>
  )
}
