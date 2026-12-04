import { Fragment, useCallback, useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { btn, faDate, Table, Pill, Input } from './kit.jsx'

// کارت ۴.۶ — تیکت و چت پشتیبانی در پنل مدیر: فهرست + رشتهٔ گفتگو + پاسخ + تغییر وضعیت.
// خواندن/پاسخ سمت سرور فقط برای «مدیر کل» و «پشتیبانی» مجاز است (ticket.read / ticket.write).
const STATUS_FA = { open: 'نیازمند پاسخ', answered: 'پاسخ داده شده', closed: 'بسته' }
const STATUS_TONE = { open: 'gold', answered: 'blue', closed: 'gray' }
const Loading = () => <p role="status" className="text-muted">در حال بارگذاری…</p>

export default function Tickets({ token, toast }) {
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const [items, setItems] = useState(null)
  const [open, setOpen] = useState(null)
  const [detail, setDetail] = useState(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const p = new URLSearchParams()
    if (status) p.set('status', status)
    if (q.trim()) p.set('q', q.trim())
    try { setItems(await api(`/api/admin/tickets?${p}`, { token })) } catch (x) { toast(x.message, true); setItems([]) }
  }, [token, toast, status, q])
  useEffect(() => { load() }, [load])

  const loadDetail = useCallback(async () => {
    if (!open) return
    try { setDetail(await api(`/api/admin/tickets/${open}`, { token })) } catch { /* پالینگ بی‌صدا شکست بخورد؛ خطای دستی با دکمه گزارش می‌شود */ }
  }, [open, token])
  useEffect(() => { setDetail(null); loadDetail() }, [loadDetail])
  // «چت آنلاین»: پالینگ چندثانیه‌ای تا وقتی گفتگو باز است (بدون WebSocket)
  useEffect(() => {
    if (!open) return undefined
    const h = setInterval(loadDetail, 10000)
    return () => clearInterval(h)
  }, [open, loadDetail])

  const show = async (id) => { setOpen(id === open ? null : id); setText('') }
  const send = async (e) => {
    e.preventDefault()
    if (!text.trim()) return
    setBusy(true)
    try { setDetail(await api(`/api/admin/tickets/${open}/messages`, { method: 'POST', token, body: { body: text.trim() } })); setText(''); toast('پاسخ ثبت شد و برای مشتری اعلان رفت.'); await load() } catch (x) { toast(x.message, true) } finally { setBusy(false) }
  }
  const setStatusOf = async (s) => {
    try { setDetail({ ...detail, ...(await api(`/api/admin/tickets/${open}`, { method: 'PATCH', token, body: { status: s } })), messages: detail.messages }); toast('وضعیت به‌روز شد.'); await load() } catch (x) { toast(x.message, true) }
  }
  return (
    <section aria-labelledby="tk-h">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 id="tk-h" className="mb-4 text-[20px] font-semibold">تیکت‌های پشتیبانی</h1>
        <div className="mb-4 flex flex-wrap gap-2">
          <input aria-label="جست‌وجوی تیکت" placeholder="کد، عنوان، نام یا موبایل…" value={q} onChange={(e) => setQ(e.target.value)} className="h-9 w-52 rounded-md border border-silver bg-white px-2.5 text-[13px]" />
          <select aria-label="فیلتر وضعیت تیکت" value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 rounded-md border border-silver bg-white px-2 text-[13px]">
            <option value="">همه وضعیت‌ها</option>{Object.entries(STATUS_FA).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <button type="button" className={`${btn.ghost} h-9`} onClick={load}>تازه‌سازی</button>
        </div>
      </div>
      <p className="mb-3 max-w-3xl text-[12px] leading-6 text-muted">تیکت‌ها به حساب مشتری متصل‌اند؛ پاسخ شما وضعیت را «پاسخ داده شده» می‌کند و برای مشتری پیامک اعلان ارسال می‌شود (با ارائه‌دهندهٔ فعال). تلفن مشتری برای نقش‌های بدون مجوز دادهٔ شخصی ماسک می‌شود.</p>
      {items === null ? <Loading /> : (
        <Table head={['کد', 'عنوان', 'مشتری', 'وضعیت', 'آخرین به‌روزرسانی', 'عملیات']} empty={!items.length}>
          {items.map((t) => (
            <Fragment key={t.id}>
              <tr>
                <td dir="ltr" className="text-start font-medium">{t.code}</td>
                <td>{t.subject}</td>
                <td>{t.customer || '—'}{t.phone && <div dir="ltr" className="text-start text-[11px] text-subtle">{t.phone}</div>}</td>
                <td><Pill tone={STATUS_TONE[t.status]}>{STATUS_FA[t.status]}</Pill></td>
                <td className="whitespace-nowrap">{faDate(t.updatedAt)}</td>
                <td><button type="button" className={btn.ghost} aria-expanded={open === t.id} onClick={() => show(t.id)}>{open === t.id ? 'بستن' : 'گفتگو'}</button></td>
              </tr>
              {open === t.id && <tr className="bg-snow"><td colSpan={6}>
                {detail === null ? <Loading /> : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2 text-[12px]">
                      <b>وضعیت:</b><Pill tone={STATUS_TONE[detail.status]}>{STATUS_FA[detail.status]}</Pill>
                      <select aria-label="تغییر وضعیت تیکت" value={detail.status} onChange={(e) => setStatusOf(e.target.value)} className="h-8 rounded-md border border-silver bg-white px-1.5 text-[12px]">
                        {Object.entries(STATUS_FA).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                      </select>
                      <span className="text-muted">مشتری: {detail.customer} — {detail.phone}</span>
                    </div>
                    <ul className="max-h-80 space-y-2 overflow-y-auto rounded-lg bg-white p-3">
                      {detail.messages.map((m) => (
                        <li key={m.id} className={`max-w-[85%] rounded-lg p-2 text-[13px] ${m.author === 'staff' ? 'me-0 ms-auto bg-blue-100' : 'bg-snow'}`}>
                          <div className="mb-1 text-[11px] font-medium text-muted">{m.author === 'staff' ? 'پشتیبانی' : detail.customer} — {faDate(m.createdAt)}</div>
                          <p className="whitespace-pre-wrap">{m.body}</p>
                        </li>
                      ))}
                    </ul>
                    <form onSubmit={send} className="flex flex-wrap gap-2" noValidate>
                      <Input aria-label="پاسخ به مشتری" className="h-9 flex-1" value={text} onChange={(e) => setText(e.target.value)} placeholder="پاسخ خود را بنویسید…" />
                      <button type="submit" className={btn.primary} disabled={busy || !text.trim()}>{busy ? 'در حال ارسال…' : 'ارسال پاسخ'}</button>
                    </form>
                  </div>
                )}
              </td></tr>}
            </Fragment>
          ))}
        </Table>
      )}
    </section>
  )
}
