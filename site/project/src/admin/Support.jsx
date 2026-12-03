import { Fragment, useCallback, useEffect, useState } from 'react'
import { api, uploadDoc } from '../api/client.js'
import { faDateTime as faDate } from '../utils/format.js'
import { btn, fa, Table, Pill, Field, Input, Select, Textarea } from './kit.jsx'

function useList(path, token, toast) {
  const [items, setItems] = useState(null)
  const load = useCallback(async () => { try { setItems(await api(path, { token })) } catch (e) { toast(e.message, true); setItems([]) } }, [path, token, toast])
  useEffect(() => { load() }, [load])
  return [items, load]
}
const Head = ({ id, children }) => <h1 id={id} className="mb-4 text-[20px] font-semibold">{children}</h1>
const Loading = () => <p role="status" className="text-muted">در حال بارگذاری…</p>

// پرسش‌های مشتریان: پاسخ‌دادن = تأیید و نمایش در صفحهٔ محصول
export function Questions({ token, toast, onChanged }) {
  const [pending, setPending] = useState(true)
  const [items, load] = useList(`/api/admin/questions${pending ? '?pending=1' : ''}`, token, toast)
  const [draft, setDraft] = useState({})
  const answer = async (q) => {
    const a = (draft[q.id] ?? q.answer ?? '').trim()
    if (!a) { toast('پاسخ را بنویسید.', true); return }
    try { await api(`/api/admin/questions/${q.id}`, { method: 'PATCH', token, body: { answer: a } }); toast('پاسخ ثبت و پرسش منتشر شد.'); await load(); onChanged?.() } catch (x) { toast(x.message, true) }
  }
  const del = async (q) => { if (!window.confirm('این پرسش حذف شود؟')) return; try { await api(`/api/admin/questions/${q.id}`, { method: 'DELETE', token }); await load() } catch (x) { toast(x.message, true) } }
  return (
    <section aria-labelledby="qq-h">
      <div className="flex flex-wrap items-center justify-between gap-2"><Head id="qq-h">پرسش و پاسخ</Head><label className="mb-4 flex items-center gap-2 text-[13px]"><input type="checkbox" checked={pending} onChange={(e) => setPending(e.target.checked)} />فقط بدون پاسخ</label></div>
      {items === null ? <Loading /> : !items.length ? <p className="rounded-lg bg-white p-6 text-center text-muted">پرسشی نیست.</p> : (
        <ul className="space-y-3">{items.map((q) => (
          <li key={q.id} className="rounded-xl bg-white p-4 shadow-raised">
            <p className="text-[12px] text-subtle">{q.product} — {q.name} — {faDate(q.createdAt)}</p>
            <p className="my-1 text-[14px]">{q.question}</p>
            <Textarea aria-label={`پاسخ پرسش ${q.id}`} rows={2} value={draft[q.id] ?? q.answer} onChange={(e) => setDraft({ ...draft, [q.id]: e.target.value })} />
            <div className="mt-2 flex gap-2"><button type="button" className={btn.primary} onClick={() => answer(q)}>{q.answer ? 'ویرایش پاسخ' : 'ثبت پاسخ و انتشار'}</button><button type="button" className={btn.ghost} onClick={() => del(q)}>حذف</button></div>
          </li>))}</ul>)}
    </section>
  )
}

const RET_FA = { requested: 'در انتظار', approved: 'تأیید شده', rejected: 'رد شده', received: 'دریافت شد', refunded: 'بازگشت وجه' }
const RET_TONE = { requested: 'gold', approved: 'blue', rejected: 'red', received: 'blue', refunded: 'green' }
const NEXT = { requested: ['approved', 'rejected'], approved: ['received', 'rejected'], received: ['refunded'], rejected: [], refunded: [] }

export function Returns({ token, toast, onChanged }) {
  const [st, setSt] = useState('')
  const [items, load] = useList(`/api/admin/returns${st ? `?status=${st}` : ''}`, token, toast)
  const [note, setNote] = useState({})
  const act = async (r, status) => {
    try { await api(`/api/admin/returns/${r.id}`, { method: 'PATCH', token, body: { status, adminNote: note[r.id] ?? r.adminNote } }); toast('وضعیت مرجوعی تغییر کرد.'); await load(); onChanged?.() } catch (x) { toast(x.message, true); await load() }
  }
  return (
    <section aria-labelledby="rr-h">
      <div className="flex flex-wrap items-center justify-between gap-2"><Head id="rr-h">مرجوعی‌ها</Head>
        <select aria-label="فیلتر وضعیت" value={st} onChange={(e) => setSt(e.target.value)} className="mb-4 h-9 rounded-md border border-silver bg-white px-2 text-[13px]"><option value="">همه</option>{Object.entries(RET_FA).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      {items === null ? <Loading /> : (
        <Table head={['کد', 'سفارش', 'مشتری', 'دلیل', 'وضعیت', 'اقدام']} empty={!items.length}>
          {items.map((r) => (<Fragment key={r.id}>
            <tr>
              <td dir="ltr" className="text-start font-medium">{r.code}</td><td dir="ltr" className="text-start">{r.orderCode}</td><td>{r.customer?.name}<div dir="ltr" className="text-start text-[11px] text-subtle">{r.customer?.phone}</div></td><td>{r.reasonText}</td><td><Pill tone={RET_TONE[r.status]}>{RET_FA[r.status]}</Pill></td>
              <td><div className="flex flex-wrap gap-1">{NEXT[r.status].map((n) => <button key={n} type="button" className={btn.ghost} onClick={() => act(r, n)}>{RET_FA[n]}</button>)}</div></td>
            </tr>
            <tr className="bg-snow"><td colSpan={6} className="text-[12px]">
              <ul className="mb-1">{r.items.map((i, k) => <li key={k}>{i.name} × {fa(i.qty)}</li>)}</ul>
              {r.note && <p className="mb-1">توضیح مشتری: {r.note}</p>}
              <Input aria-label={`یادداشت ${r.code}`} placeholder="یادداشت برای مشتری (در پیامک رد نمایش داده می‌شود)" defaultValue={r.adminNote} onChange={(e) => setNote({ ...note, [r.id]: e.target.value })} />
            </td></tr>
          </Fragment>))}
        </Table>)}
    </section>
  )
}

// کاتالوگ/دیتاشیت: فایل را از «محصولات» آپلود نمی‌کنیم؛ آدرس فایل (PDF آپلودشده یا لینک خارجی) ثبت می‌شود.
export function Files({ token, toast }) {
  const [items, load] = useList('/api/admin/files', token, toast)
  const [f, setF] = useState({ productId: '', title: '', url: '', kind: 'datasheet' })
  const [errs, setErrs] = useState({})
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const add = async (e) => {
    e.preventDefault(); setErrs({})
    try { await api('/api/admin/files', { method: 'POST', token, body: { ...f, productId: f.productId || null } }); toast('فایل افزوده شد.'); setF({ ...f, title: '', url: '' }); await load() } catch (x) { setErrs(x.details || {}); toast(x.message, true) }
  }
  const up = async (e) => {
    const file = e.target.files?.[0]; if (!file) return
    try { const r = await uploadDoc(file, token); setF((s) => ({ ...s, url: r, title: s.title || file.name.replace(/\.[^.]+$/, '') })); toast('فایل آپلود شد؛ عنوان را بررسی و ثبت کنید.') } catch (x) { toast(x.message, true) }
  }
  const del = async (x) => { try { await api(`/api/admin/files/${x.id}`, { method: 'DELETE', token }); await load() } catch (e) { toast(e.message, true) } }
  return (
    <section aria-labelledby="ff-h">
      <Head id="ff-h">کاتالوگ و دیتاشیت</Head>
      <form onSubmit={add} noValidate className="mb-5 grid max-w-3xl gap-3 rounded-xl bg-white p-4 shadow-raised sm:grid-cols-2">
        <Field label="شناسهٔ محصول (خالی = کاتالوگ عمومی)" error={errs.productId} hint="شناسه را از ستون ID لیست محصولات بردارید."><Input type="number" min="1" value={f.productId} onChange={set('productId')} /></Field>
        <Field label="نوع"><Select value={f.kind} onChange={set('kind')}><option value="datasheet">دیتاشیت</option><option value="catalog">کاتالوگ</option><option value="manual">راهنما</option></Select></Field>
        <Field label="عنوان" error={errs.title}><Input value={f.title} onChange={set('title')} /></Field>
        <Field label="آدرس فایل" error={errs.url} hint="لینک https یا فایل PDF آپلودشده"><Input dir="ltr" value={f.url} onChange={set('url')} /></Field>
        <div className="flex items-center gap-3 sm:col-span-2"><button type="submit" className={btn.primary}>افزودن</button><label className="text-[12px] text-primary">آپلود PDF <input type="file" accept="application/pdf" className="text-[12px]" onChange={up} /></label></div>
      </form>
      {items === null ? <Loading /> : (
        <Table head={['محصول', 'عنوان', 'نوع', 'آدرس', '']} empty={!items.length}>
          {items.map((x) => <tr key={x.id}><td>{x.product || 'عمومی'}</td><td>{x.title}</td><td>{x.kind}</td><td dir="ltr" className="max-w-[220px] truncate text-start">{x.url}</td><td><button type="button" className={btn.ghost} onClick={() => del(x)}>حذف</button></td></tr>)}
        </Table>)}
    </section>
  )
}

export function Notifications({ token, toast }) {
  const [items] = useList('/api/admin/notifications', token, toast)
  return (
    <section aria-labelledby="nn-h">
      <Head id="nn-h">پیامک‌ها و ایمیل‌های ارسالی</Head>
      <p className="mb-3 text-[12px] text-muted">با ارائه‌دهندهٔ آزمایشی (fake) پیام واقعی ارسال نمی‌شود و فقط اینجا ثبت می‌شود.</p>
      {items === null ? <Loading /> : (
        <Table head={['زمان', 'نوع', 'کانال', 'گیرنده', 'متن', 'وضعیت']} empty={!items.length}>
          {items.map((n) => <tr key={n.id}><td>{faDate(n.createdAt)}</td><td dir="ltr" className="text-start">{n.kind}</td><td>{n.channel === 'sms' ? 'پیامک' : 'ایمیل'}</td><td dir="ltr" className="text-start">{n.recipient}</td><td className="max-w-[320px] text-[12px]">{n.body}</td><td><Pill tone={n.status === 'sent' ? 'green' : 'red'}>{n.status === 'sent' ? 'ارسال شد' : 'ناموفق'}</Pill>{n.error && <div className="text-[11px] text-primary">{n.error}</div>}</td></tr>)}
        </Table>)}
    </section>
  )
}
