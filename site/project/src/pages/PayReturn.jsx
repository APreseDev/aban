import { useEffect, useRef, useState } from 'react'
import { Container, PageTitle, Button } from '../components/ui/index.jsx'
import TestBadge from '../components/shop/TestBadge.jsx'
import { useSearchParams } from '../router.jsx'
import { api } from '../api/client.js'
import { formatPrice } from '../utils/format.js'

export const LAST_ORDER_KEY = 'aban-last-order' // { code, phone } برای دسترسی مهمان به فاکتور/پرداخت مجدد
export const readLast = () => { try { return JSON.parse(sessionStorage.getItem(LAST_ORDER_KEY) || 'null') } catch { return null } }
export const writeLast = (v) => { try { sessionStorage.setItem(LAST_ORDER_KEY, JSON.stringify(v)) } catch { /* */ } }

// صفحهٔ بازگشت از درگاه/دانا: نتیجه را از سرور می‌پرسد (verify)، نه از آدرس. تکرار/رفرش ایمن است.
export default function PayReturn() {
  const sp = useSearchParams()
  const authority = sp.get('authority') || sp.get('Authority') || ''
  const [res, setRes] = useState(null)
  const [err, setErr] = useState('')
  const ran = useRef(false)
  const retried = useRef(false)
  const run = () => {
    setErr('')
    api('/api/payments/verify', { method: 'POST', timeout: 30000, body: { authority, query: Object.fromEntries(sp.entries()) } }).then(setRes).catch((e) => {
      if (!e.status && !retried.current) {
        // خطای شبکه: نتیجه نامعلوم است — یک بار دیگر بعد از چند ثانیه از سرور پرسیده می‌شود
        retried.current = true
        setErr('ارتباط قطع شد؛ نتیجه دوباره بررسی می‌شود…')
        setTimeout(run, 3000)
      } else setErr(e.message)
    })
  }
  useEffect(() => { if (ran.current) return; ran.current = true; if (!authority) { setErr('شناسهٔ تراکنش نامعتبر است.'); return } run() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const last = readLast()
  const inst = res?.kind === 'installment'
  return (
    <>
      <PageTitle>{res?.status === 'paid' ? (inst ? 'اعتبار تأیید شد' : 'پرداخت موفق') : res?.status === 'failed' ? (inst ? 'درخواست اعتبار تأیید نشد' : 'پرداخت ناموفق') : 'بررسی پرداخت'}</PageTitle>
      <Container className="pb-8">
        <div role="status" className="mx-auto max-w-md space-y-3 rounded-xl bg-white p-5 shadow-raised">
          {res?.test && <TestBadge>حالت آزمایشی</TestBadge>}
          {!res && !err && <p className="text-[14px] text-muted">در حال بررسی نتیجه…</p>}
          {err && <><p role="alert" className="text-[14px] text-primary">{err}</p>{authority && <Button size="sm" variant="outline" onClick={run}>تلاش مجدد</Button>}</>}
          {res?.status === 'paid' && (
            <>
              <p className="text-[15px] leading-8 text-green-700">{inst ? 'درخواست اعتبار شما تأیید شد.' : 'پرداخت شما با موفقیت انجام شد.'}</p>
              <dl className="space-y-1 rounded-lg bg-snow p-3 text-[13px]">
                <div className="flex justify-between"><dt className="text-subtle">کد سفارش</dt><dd dir="ltr" className="text-primary">{res.order.code}</dd></div>
                <div className="flex justify-between"><dt className="text-subtle">مبلغ</dt><dd>{formatPrice(res.amount)}</dd></div>
                {res.refId && <div className="flex justify-between"><dt className="text-subtle">شمارهٔ پیگیری</dt><dd dir="ltr">{res.refId}</dd></div>}
              </dl>
            </>
          )}
          {res?.status === 'failed' && <p className="text-[14px] leading-7 text-primary">{res.message || 'پرداخت انجام نشد.'} سفارش شما ثبت شده است و می‌توانید دوباره پرداخت کنید.</p>}
          {res?.status === 'pending' && <><p className="text-[14px] text-muted">نتیجه هنوز مشخص نیست؛ کمی بعد دوباره بررسی کنید.</p><Button size="sm" variant="outline" onClick={run}>بررسی دوباره</Button></>}
          {res && (
            <div className="flex flex-wrap gap-2 pt-1 print:hidden">
              {res.status === 'paid' && last?.code === res.order.code && <Button to={`/invoice/?code=${res.order.code}&phone=${last.phone}`}>مشاهده فاکتور</Button>}
              {res.status === 'failed' && <Button to={`/pay/?code=${res.order.code}`}>پرداخت مجدد</Button>}
              <Button to="/track-order/" variant="outline">پیگیری سفارش</Button>
              <Button to="/shop/" variant="outline">ادامه خرید</Button>
            </div>
          )}
        </div>
      </Container>
    </>
  )
}
