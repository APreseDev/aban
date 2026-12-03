import { useEffect, useState } from 'react'
import { Container, PageTitle, Button } from '../components/ui/index.jsx'
import { useSearchParams } from '../router.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { api } from '../api/client.js'
import { faDateTime as faDate, toFa } from '../utils/format.js'

const inp = 'h-10 w-full rounded-md border border-silver bg-white px-3 text-[14px] focus:border-primary'
const ST = { requested: 'در انتظار بررسی', approved: 'تأیید شد (کالا را ارسال کنید)', rejected: 'رد شد', received: 'کالا دریافت شد', refunded: 'مبلغ بازگشت داده شد' }

function Result({ r }) {
  return (
    <div role="status" className="space-y-2 rounded-lg bg-snow p-3 text-[13px]">
      <p>کد پیگیری مرجوعی: <strong dir="ltr" className="text-primary">{r.code}</strong> — سفارش <span dir="ltr">{r.orderCode}</span></p>
      <p>وضعیت: <strong>{ST[r.status] || r.status}</strong>{r.updatedAt && <span className="text-subtle"> ({faDate(r.updatedAt)})</span>}</p>
      <ul className="list-disc ps-5">{r.items.map((i, k) => <li key={k}>{i.name} × {toFa(i.qty)}</li>)}</ul>
      <p className="text-subtle">دلیل: {r.reasonText}</p>
      {r.adminNote && <p>توضیح فروشگاه: {r.adminNote}</p>}
    </div>
  )
}

// درخواست مرجوعی (با ورود یا «کد سفارش + موبایل») و پیگیری آن
export default function Returns() {
  const sp = useSearchParams()
  const { token } = useAuth()
  const [code, setCode] = useState((sp.get('code') || '').toUpperCase())
  const [phone, setPhone] = useState(sp.get('phone') || '')
  const [el, setEl] = useState(null)
  const [qty, setQty] = useState({})
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(null)
  const [track, setTrack] = useState({ code: '', phone: '' })
  const [tr, setTr] = useState(null)
  const [mine, setMine] = useState([])
  useEffect(() => { if (token) api('/api/returns/mine', { token }).then(setMine).catch(() => {}) }, [token, done])

  const check = async (e) => {
    e?.preventDefault(); setErr(''); setEl(null); setDone(null)
    setBusy(true)
    try { setEl(await api(`/api/returns/eligibility?code=${encodeURIComponent(code.trim())}&phone=${encodeURIComponent(phone.trim())}`, { token: token || undefined })); setQty({}) } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  useEffect(() => { if (code && (phone || token)) check() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const submit = async (e) => {
    e.preventDefault(); setErr('')
    const items = Object.entries(qty).filter(([, n]) => n > 0).map(([orderItemId, n]) => ({ orderItemId: Number(orderItemId), qty: n }))
    if (!items.length) { setErr('تعداد کالاهای مرجوعی را مشخص کنید.'); return }
    if (!reason) { setErr('دلیل مرجوعی را انتخاب کنید.'); return }
    setBusy(true)
    try { setDone(await api('/api/returns', { method: 'POST', token: token || undefined, body: { code: code.trim(), phone: phone.trim(), reason, note, items } })); setEl(null) } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  const doTrack = async (e) => {
    e.preventDefault(); setTr(null); setErr('')
    try { setTr(await api(`/api/returns/track?code=${encodeURIComponent(track.code.trim().toUpperCase())}&phone=${encodeURIComponent(track.phone.trim())}`)) } catch (x) { setErr(x.message) }
  }
  return (
    <>
      <PageTitle>مرجوعی کالا</PageTitle>
      <Container className="pb-10">
        <div className="mx-auto max-w-xl space-y-6">
          <section className="space-y-3 rounded-xl bg-white p-5 shadow-raised" aria-labelledby="rt-new">
            <h2 id="rt-new" className="text-[15px] font-semibold">ثبت درخواست مرجوعی</h2>
            {done ? (<><Result r={done} /><p className="text-[12px] text-muted">نتیجه به شمارهٔ موبایل شما پیامک می‌شود. با همین کد می‌توانید پیگیری کنید.</p></>) : (
              <>
                <form onSubmit={check} noValidate className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <input aria-label="کد سفارش" dir="ltr" placeholder="کد سفارش" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} className={inp} />
                  {!token && <input aria-label="شماره موبایل سفارش" dir="ltr" inputMode="tel" placeholder="موبایل سفارش" value={phone} onChange={(e) => setPhone(e.target.value)} className={inp} />}
                  <Button type="submit" disabled={busy || !code}>بررسی سفارش</Button>
                </form>
                {el && !el.eligible && <p role="alert" className="rounded-md bg-gold/20 p-3 text-[13px] leading-7">{el.reason}</p>}
                {el?.eligible && (
                  <form onSubmit={submit} noValidate className="space-y-3">
                    <p className="text-[12px] text-muted">مهلت مرجوعی تا {faDate(el.deadline)} ({toFa(el.days)} روز از تحویل). تعداد هر کالا را مشخص کنید:</p>
                    <ul className="space-y-2">
                      {el.items.map((i) => (
                        <li key={i.orderItemId} className="flex items-center justify-between gap-3 rounded-md border border-silver/60 p-2 text-[13px]">
                          <span className="min-w-0 flex-1">{i.name}<span className="block text-[11px] text-subtle">خریداری‌شده {toFa(i.qty)} — قابل مرجوعی {toFa(i.remaining)}</span></span>
                          <input type="number" min="0" max={i.remaining} disabled={i.remaining < 1} aria-label={`تعداد مرجوعی ${i.name}`} value={qty[i.orderItemId] ?? 0} onChange={(e) => setQty({ ...qty, [i.orderItemId]: Math.max(0, Math.min(i.remaining, Number(e.target.value) || 0)) })} className="h-9 w-20 rounded-md border border-silver px-2 text-center" />
                        </li>
                      ))}
                    </ul>
                    <select aria-label="دلیل مرجوعی" value={reason} onChange={(e) => setReason(e.target.value)} className={inp}><option value="">دلیل مرجوعی…</option>{Object.entries(el.reasons).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                    <textarea aria-label="توضیحات" rows={3} maxLength={500} placeholder="توضیحات (اختیاری)" value={note} onChange={(e) => setNote(e.target.value)} className="w-full rounded-md border border-silver p-3 text-[13px]" />
                    <Button type="submit" disabled={busy}>{busy ? 'لطفاً صبر کنید…' : 'ثبت درخواست مرجوعی'}</Button>
                  </form>
                )}
              </>
            )}
            {err && <p role="alert" className="text-[13px] text-primary">{err}</p>}
          </section>

          {mine.length > 0 && (
            <section className="space-y-2" aria-labelledby="rt-mine"><h2 id="rt-mine" className="text-[15px] font-semibold">درخواست‌های من</h2>{mine.map((r) => <Result key={r.id} r={r} />)}</section>
          )}

          <section className="space-y-3 rounded-xl bg-white p-5 shadow-raised" aria-labelledby="rt-track">
            <h2 id="rt-track" className="text-[15px] font-semibold">پیگیری مرجوعی</h2>
            <form onSubmit={doTrack} noValidate className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <input aria-label="کد مرجوعی" dir="ltr" placeholder="RT100001" value={track.code} onChange={(e) => setTrack({ ...track, code: e.target.value })} className={inp} />
              <input aria-label="موبایل" dir="ltr" inputMode="tel" placeholder="موبایل" value={track.phone} onChange={(e) => setTrack({ ...track, phone: e.target.value })} className={inp} />
              <Button type="submit" variant="outline">پیگیری</Button>
            </form>
            {tr && <Result r={tr} />}
          </section>
        </div>
      </Container>
    </>
  )
}
