import { useEffect, useState } from 'react'
import { api } from '../../api/client.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { Link } from '../../router.jsx'
import { faDateTime as faDate } from '../../utils/format.js'

const H = ({ id, children }) => <h2 id={id} className="mb-3 border-s-4 border-ink ps-2 text-[16px] font-semibold">{children}</h2>
const inp = 'h-10 rounded-md border border-silver bg-white px-3 text-[13px] focus:border-primary'
const KIND = { datasheet: 'دیتاشیت', catalog: 'کاتالوگ', manual: 'راهنما' }

// کاتالوگ و دیتاشیت قابل دانلود
export function Files({ files }) {
  if (!files?.length) return null
  return (
    <section className="mt-10" aria-labelledby="fl">
      <H id="fl">کاتالوگ و دیتاشیت</H>
      <ul className="flex flex-wrap gap-2">
        {files.map((f) => <li key={f.id}><a href={f.url} target="_blank" rel="noopener noreferrer" download className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-[13px] shadow-raised hover:text-primary"><span aria-hidden>⬇</span>{f.title}<span className="text-[11px] text-subtle">({KIND[f.kind] || f.kind})</span></a></li>)}
      </ul>
    </section>
  )
}

// «موجود شد» برای ناموجود، «کاهش قیمت» برای موجود
export function AlertBox({ slug, inStock, variantId, hasVariants }) {
  const { user } = useAuth()
  const kind = inStock ? 'price' : 'stock'
  const [phone, setPhone] = useState(user?.phone || '')
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { setMsg(null) }, [kind, variantId])
  const go = async (e) => {
    e.preventDefault(); setMsg(null)
    if (hasVariants && !variantId) { setMsg({ t: 'ابتدا مدل را انتخاب کنید.' }); return }
    setBusy(true)
    try { const r = await api(`/api/products/${encodeURIComponent(slug)}/alerts`, { method: 'POST', body: { kind, phone, variantId: variantId || undefined } }); setMsg({ ok: true, t: r.message }) } catch (x) { setMsg({ t: x.details?.phone || x.message }) } finally { setBusy(false) }
  }
  return (
    <form onSubmit={go} noValidate className="mt-3 rounded-xl bg-snow p-3">
      <p className="mb-2 text-[13px] font-medium">{kind === 'stock' ? 'وقتی موجود شد به من پیامک بزنید' : 'اگر قیمت کاهش یافت به من پیامک بزنید'}</p>
      <div className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="al-ph">شماره موبایل</label>
        <input id="al-ph" dir="ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="09123456789" className={`${inp} w-44`} />
        <button type="submit" disabled={busy} className="h-10 rounded-md bg-primary px-4 text-[13px] font-medium text-white hover:bg-primary-dark disabled:opacity-60">{busy ? '…' : 'خبرم کن'}</button>
      </div>
      {msg && <p role="status" className={`mt-2 text-[12px] ${msg.ok ? 'text-green-700' : 'text-primary'}`}>{msg.t}</p>}
    </form>
  )
}

// پرسش و پاسخ: فقط کاربر واردشده می‌پرسد؛ پرسش بعد از پاسخ مدیر نمایش داده می‌شود
export function Questions({ slug }) {
  const { token, user } = useAuth()
  const [list, setList] = useState(null)
  const [text, setText] = useState('')
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { let off = false; api(`/api/products/${encodeURIComponent(slug)}/questions`).then((r) => !off && setList(r)).catch(() => !off && setList([])); return () => { off = true } }, [slug])
  const send = async (e) => {
    e.preventDefault(); setMsg(null)
    if (text.trim().length < 5) { setMsg({ t: 'پرسش را کامل‌تر بنویسید.' }); return }
    setBusy(true)
    try { const r = await api(`/api/products/${encodeURIComponent(slug)}/questions`, { method: 'POST', token, body: { question: text.trim() } }); setMsg({ ok: true, t: r.message }); setText('') } catch (x) { setMsg({ t: x.details?.question || x.message }) } finally { setBusy(false) }
  }
  return (
    <section className="mt-10" aria-labelledby="qa">
      <H id="qa">پرسش و پاسخ</H>
      {list?.length ? (
        <ul className="space-y-3">{list.map((q) => (
          <li key={q.id} className="rounded-xl bg-white p-4 shadow-raised">
            <p className="text-[13px] font-semibold">{q.name} <span className="text-[11px] font-normal text-subtle">{faDate(q.createdAt)}</span></p>
            <p className="mt-1 text-[13px] leading-7">{q.question}</p>
            <p className="mt-2 rounded-md bg-snow p-2 text-[13px] leading-7 text-muted"><strong className="text-ink">پاسخ فروشگاه: </strong>{q.answer}</p>
          </li>))}</ul>
      ) : list && <p className="rounded-lg bg-snow p-6 text-center text-[13px] text-muted">هنوز پرسشی پاسخ داده نشده است.</p>}
      {user ? (
        <form onSubmit={send} noValidate className="mt-3 space-y-2">
          <label htmlFor="qa-t" className="text-[13px] font-medium">پرسش شما دربارهٔ این کالا</label>
          <textarea id="qa-t" rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} className="w-full rounded-md border border-silver bg-white p-3 text-[13px] focus:border-primary" />
          <button type="submit" disabled={busy} className="h-10 rounded-md bg-primary px-5 text-[13px] font-medium text-white hover:bg-primary-dark disabled:opacity-60">ثبت پرسش</button>
          {msg && <p role="status" className={`text-[12px] ${msg.ok ? 'text-green-700' : 'text-primary'}`}>{msg.t}</p>}
        </form>
      ) : <p className="mt-3 text-[13px] text-muted">برای پرسیدن <Link to={`/login/?next=${encodeURIComponent(window.location.pathname)}`} className="text-primary hover:underline">وارد شوید</Link>.</p>}
    </section>
  )
}

// محصولات مرتبط از سرور (هم‌دسته، هم‌برند و قیمت نزدیک)
export function useRelated(slug, online) {
  const [items, setItems] = useState(null)
  useEffect(() => {
    if (!online) { setItems(null); return }
    let off = false
    api(`/api/products/${encodeURIComponent(slug)}/related?limit=10`).then((r) => !off && setItems(r)).catch(() => !off && setItems(null))
    return () => { off = true }
  }, [slug, online])
  return items
}
