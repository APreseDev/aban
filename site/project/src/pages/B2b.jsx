import { useEffect, useRef, useState } from 'react'
import { Container, PageTitle, Button } from '../components/ui/index.jsx'
import { Link, useRouter } from '../router.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useCart, makeCartItem } from '../context/CartContext.jsx'
import { api } from '../api/client.js'
import { formatPrice, toFa, faDateTime as faDate } from '../utils/format.js'
import { SEGMENTS } from '../utils/partner.js'

export const inp = 'h-10 w-full rounded-md border border-silver bg-white px-3 text-[14px] focus:border-primary'
export const box = 'space-y-3 rounded-xl bg-white p-5 shadow-raised'
const BASE = (import.meta.env?.VITE_API_URL || '').replace(/\/$/, '')
const APP_ST = { pending: 'در حال بررسی', approved: 'تأیید شده', rejected: 'رد شده', none: '—' }
const RFQ_ST = { new: 'در انتظار قیمت‌گذاری', quoted: 'قیمت داده شد', closed: 'بسته شد', cancelled: 'لغو شد' }

export function NeedLogin({ what }) {
  return <p className="rounded-md bg-gold/20 p-3 text-[13px] leading-7">برای {what} ابتدا <Link to="/login/" className="text-primary underline">وارد شوید</Link> یا <Link to="/register/" className="text-primary underline">ثبت‌نام کنید</Link>.</p>
}

// ---------- ثبت‌نام همکار / نصاب / پیمانکار ----------
export function Partner() {
  const { token, user, partner, loadPartner } = useAuth()
  const [f, setF] = useState({ segment: 'installer', company: '', economicCode: '', city: '', note: '' })
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [ok, setOk] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try { await api('/api/partner/apply', { method: 'POST', token, body: f }); setOk(true); loadPartner() } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  const st = partner?.status
  return (
    <>
      <PageTitle sub="نصاب‌ها، پیمانکاران و همکاران با تأیید فروشگاه، قیمت ویژه می‌بینند.">همکاری و قیمت ویژه</PageTitle>
      <Container className="pb-10"><div className="mx-auto max-w-xl space-y-5">
        {partner && <ul className="grid grid-cols-3 gap-2 text-center text-[13px]">{Object.entries(SEGMENTS).map(([k, l]) => <li key={k} className="rounded-lg bg-white p-3 shadow-raised">{l}<strong className="block text-[18px] text-primary">{toFa(partner.offers[k])}٪</strong>تخفیف</li>)}</ul>}
        {!user ? <NeedLogin what="ثبت درخواست همکاری" /> : st === 'approved' ? (
          <div role="status" className={`${box} text-[14px] leading-8`}>حساب شما به‌عنوان <strong>{partner.segmentText}</strong> تأیید شده است؛ در فروشگاه، سبد و پیش‌فاکتور قیمت ویژه (<strong>{toFa(partner.discountPercent)}٪ تخفیف</strong>) می‌بینید.<div className="mt-2 flex flex-wrap gap-2"><Button to="/materials/">آپلود لیست متریال</Button><Button to="/rfq/" variant="outline">درخواست قیمت پروژه</Button></div></div>
        ) : st === 'pending' || ok ? (
          <p role="status" className={`${box} text-[14px]`}>درخواست شما در حال بررسی است؛ نتیجه پیامک می‌شود.</p>
        ) : (
          <form onSubmit={submit} noValidate className={box}>
            {st === 'rejected' && <p role="alert" className="rounded-md bg-gold/20 p-2 text-[13px]">درخواست قبلی شما تأیید نشد{partner.application?.adminNote ? `: ${partner.application.adminNote}` : ''}. می‌توانید دوباره درخواست دهید.</p>}
            <label className="block text-[13px]">نوع همکاری<select value={f.segment} onChange={set('segment')} className={inp}>{Object.entries(SEGMENTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <input aria-label="نام شرکت یا کسب‌وکار" placeholder="نام شرکت / کسب‌وکار" value={f.company} onChange={set('company')} className={inp} />
            <input aria-label="کد اقتصادی" dir="ltr" placeholder="کد اقتصادی / شناسهٔ ملی (اختیاری)" value={f.economicCode} onChange={set('economicCode')} className={inp} />
            <input aria-label="شهر" placeholder="شهر" value={f.city} onChange={set('city')} className={inp} />
            <textarea aria-label="توضیحات" rows={3} maxLength={500} placeholder="توضیحات (سابقه، نوع پروژه‌ها…)" value={f.note} onChange={set('note')} className="w-full rounded-md border border-silver p-3 text-[14px]" />
            {err && <p role="alert" className="text-[13px] text-primary">{err}</p>}
            <Button type="submit" disabled={busy}>{busy ? 'لطفاً صبر کنید…' : 'ارسال درخواست همکاری'}</Button>
          </form>
        )}
      </div></Container>
    </>
  )
}

// ---------- لیست متریال (اکسل/CSV) → سبد یا درخواست قیمت ----------
export function Materials() {
  const { token } = useAuth()
  const { dispatch } = useCart()
  const { navigate } = useRouter()
  const [res, setRes] = useState(null), [rows, setRows] = useState([]), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const file = useRef(null)
  const upload = async (e) => {
    const fl = e.target.files?.[0]; if (!fl) return
    setErr(''); setRes(null)
    if (fl.size > 5 * 1024 * 1024) { setErr('حجم فایل باید کمتر از ۵ مگابایت باشد.'); return }
    setBusy(true)
    try {
      const r = await fetch(`${BASE}/api/materials/parse?filename=${encodeURIComponent(fl.name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: fl })
      const d = await r.json().catch(() => null)
      if (!r.ok) throw new Error(d?.error || 'خواندن فایل ناموفق بود.')
      setRes(d)
      setRows(d.items.map((i) => ({ ...i, pick: i.candidates[0] ? 0 : -1, variant: '', on: i.match === 'exact' && i.qtyValid && !!i.candidates[0] && (i.candidates[0].variants.length > 0 || i.candidates[0].inStock) })))
    } catch (x) { setErr(x.message) } finally { setBusy(false); if (file.current) file.current.value = '' }
  }
  const upd = (i, patch) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)))
  const unit = (r, c) => { const v = c.variants.find((x) => String(x.id) === String(r.variant)); return v ? v.partnerPrice : c.partnerPrice }
  const chosen = rows.filter((r) => r.on && r.pick >= 0)
  const total = chosen.reduce((s, r) => { const c = r.candidates[r.pick]; return s + unit(r, c) * Math.min(99, r.qty) }, 0)
  const addAll = () => {
    const bad = chosen.find((r) => r.candidates[r.pick].variants.length && !r.variant)
    if (bad) { setErr(`برای «${bad.candidates[bad.pick].name}» مدل را انتخاب کنید.`); return }
    for (const r of chosen) {
      const c = r.candidates[r.pick]; const v = c.variants.find((x) => String(x.id) === String(r.variant))
      if (!(v ? v.inStock : c.inStock)) continue
      dispatch({ type: 'add', item: makeCartItem({ id: c.productId, slug: c.slug, name: c.name, price: c.price, image: c.image }, v ? { id: v.id, name: v.name, price: v.price } : null, Math.min(99, r.qty)) })
    }
    navigate('/cart/')
  }
  const toRfq = () => {
    try { sessionStorage.setItem('aban-rfq-items', JSON.stringify(rows.filter((r) => r.on || r.match === 'none').map((r) => ({ name: r.pick >= 0 ? r.candidates[r.pick].name : r.name, qty: r.qty, unit: r.unit, productId: r.pick >= 0 ? r.candidates[r.pick].productId : undefined })))) } catch { /* */ }
    navigate('/rfq/')
  }
  return (
    <>
      <PageTitle sub="فایل اکسل (xlsx) یا CSV با ستون‌های «نام کالا» و «تعداد» (و اختیاری «کد کالا»).">آپلود لیست متریال</PageTitle>
      <Container className="pb-10"><div className="mx-auto max-w-4xl space-y-4">
        <div className={box}>
          <input ref={file} type="file" accept=".xlsx,.csv,.tsv,.txt" aria-label="فایل لیست متریال" onChange={upload} className="block w-full text-[13px]" />
          {busy && <p role="status" className="text-[13px] text-muted">در حال خواندن فایل…</p>}
          {err && <p role="alert" className="text-[13px] text-primary">{err}</p>}
          {res && <p className="text-[13px] text-muted">{toFa(res.matched)} از {toFa(res.total)} ردیف با کالاهای فروشگاه تطبیق داده شد.{res.discountPercent > 0 ? ` قیمت‌ها با تخفیف ویژهٔ شما (${toFa(res.discountPercent)}٪) است.` : <> برای قیمت ویژه <Link to="/partner/" className="text-primary underline">همکار شوید</Link>.</>}</p>}
        </div>
        {res && (<>
          <ul className="divide-y divide-silver/60 rounded-xl bg-white shadow-raised">
            {rows.map((r, i) => { const c = r.pick >= 0 ? r.candidates[r.pick] : null; return (
              <li key={i} className="space-y-1 p-3 text-[13px]">
                <div className="flex flex-wrap items-center gap-2">
                  <input type="checkbox" aria-label={`انتخاب ردیف ${toFa(r.row)}`} checked={r.on && !!c} disabled={!c} onChange={(e) => upd(i, { on: e.target.checked })} />
                  <span className="min-w-0 flex-1 font-medium">{r.name || r.sku}<span className="ms-2 text-subtle">× {toFa(r.qty)} {r.unit}</span>{!r.qtyValid && <span className="ms-2 text-primary">تعداد نامعتبر؛ ۱ در نظر گرفته شد</span>}</span>
                  {!c && <span className="text-primary">در فروشگاه پیدا نشد</span>}
                  {r.match === 'likely' && <span className="rounded bg-gold/30 px-2 text-[11px]">تطبیق احتمالی</span>}
                </div>
                {c && (<div className="flex flex-wrap items-center gap-2 ps-6">
                  {r.candidates.length > 1 ? <select aria-label="کالای پیشنهادی" value={r.pick} onChange={(e) => upd(i, { pick: Number(e.target.value), variant: '' })} className="h-9 max-w-xs rounded-md border border-silver px-2">{r.candidates.map((x, k) => <option key={x.productId} value={k}>{x.name}</option>)}</select> : <span>{c.name}</span>}
                  {c.variants.length > 0 && <select aria-label="مدل" value={r.variant} onChange={(e) => upd(i, { variant: e.target.value })} className="h-9 rounded-md border border-silver px-2"><option value="">مدل…</option>{c.variants.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
                  <strong className="ms-auto">{formatPrice(unit(r, c))}</strong>{!c.inStock && !c.variants.length && <span className="text-primary">ناموجود</span>}
                </div>)}
              </li>) })}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-4 shadow-raised">
            <strong>جمع انتخاب‌شده: {formatPrice(total)}</strong>
            <div className="flex gap-2"><Button variant="outline" onClick={toRfq}>درخواست قیمت برای این لیست</Button><Button onClick={addAll} disabled={!chosen.length}>افزودن انتخاب‌شده‌ها به سبد</Button></div>
          </div>
        </>)}
      </div></Container>
    </>
  )
}

// ---------- درخواست قیمت (RFQ) ----------
export function Rfq() {
  const { token, user } = useAuth()
  const [f, setF] = useState({ name: '', phone: '', project: '', company: '', city: '', details: '' })
  const [items, setItems] = useState([{ name: '', qty: 1, unit: '' }])
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState(null)
  const [mine, setMine] = useState([]), [track, setTrack] = useState({ code: '', phone: '' }), [tr, setTr] = useState(null)
  useEffect(() => { try { const s = JSON.parse(sessionStorage.getItem('aban-rfq-items') || 'null'); if (Array.isArray(s) && s.length) { setItems(s); sessionStorage.removeItem('aban-rfq-items') } } catch { /* */ } }, [])
  useEffect(() => { if (token) api('/api/rfq/mine', { token }).then(setMine).catch(() => {}) }, [token, done])
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const setItem = (i, k, val) => setItems(items.map((x, j) => (j === i ? { ...x, [k]: val } : x)))
  const submit = async (e) => {
    e.preventDefault(); setErr('')
    const clean = items.filter((x) => x.name.trim()).map((x) => ({ ...x, name: x.name.trim(), qty: Number(x.qty) || 1 }))
    if (!clean.length) { setErr('حداقل یک قلم کالا وارد کنید.'); return }
    setBusy(true)
    try { setDone(await api('/api/rfq', { method: 'POST', token: token || undefined, body: { ...f, items: clean } })) } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  const doTrack = async (e) => { e.preventDefault(); setTr(null); setErr(''); try { setTr(await api(`/api/rfq/track?code=${encodeURIComponent(track.code.trim().toUpperCase())}&phone=${encodeURIComponent(track.phone.trim())}`)) } catch (x) { setErr(x.message) } }
  const R = ({ r }) => (
    <div role="status" className="space-y-1 rounded-lg bg-snow p-3 text-[13px]">
      <p>کد پیگیری: <strong dir="ltr" className="text-primary">{r.code}</strong> — پروژه «{r.project}»</p>
      <p>وضعیت: <strong>{RFQ_ST[r.status]}</strong>{r.updatedAt && <span className="text-subtle"> ({faDate(r.updatedAt)})</span>}</p>
      {r.quoteTotal != null && <p>قیمت پیشنهادی: <strong>{formatPrice(r.quoteTotal)}</strong>{r.quoteValidUntil && ` — معتبر تا ${r.quoteValidUntil}`}</p>}
      {r.quoteNote && <p>توضیح فروشگاه: {r.quoteNote}</p>}
    </div>
  )
  return (
    <>
      <PageTitle sub="فهرست کالاهای پروژه را بدهید؛ کارشناسان ما قیمت ویژه را اعلام می‌کنند.">درخواست قیمت پروژه</PageTitle>
      <Container className="pb-10"><div className="mx-auto max-w-2xl space-y-6">
        <section className={box}>
          {done ? <><R r={done} /><p className="text-[12px] text-muted">نتیجه پیامک می‌شود. با کد بالا می‌توانید پیگیری کنید.</p><Button variant="outline" onClick={() => { setDone(null); setItems([{ name: '', qty: 1, unit: '' }]) }}>درخواست جدید</Button></> : (
            <form onSubmit={submit} noValidate className="space-y-3">
              <p className="text-[13px] text-muted">می‌توانید <Link to="/materials/" className="text-primary underline">لیست اکسل را آپلود کنید</Link> تا اقلام خودکار پر شوند.</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <input aria-label="نام" placeholder={user ? `نام (${user.name})` : 'نام و نام خانوادگی'} value={f.name} onChange={set('name')} className={inp} />
                <input aria-label="موبایل" dir="ltr" inputMode="tel" placeholder={user ? `موبایل (${user.phone})` : 'موبایل'} value={f.phone} onChange={set('phone')} className={inp} />
                <input aria-label="عنوان پروژه" placeholder="عنوان پروژه (مثلاً ساختمان ۸ واحدی)" value={f.project} onChange={set('project')} className={`${inp} sm:col-span-2`} />
                <input aria-label="شرکت" placeholder="شرکت (اختیاری)" value={f.company} onChange={set('company')} className={inp} />
                <input aria-label="شهر" placeholder="شهر" value={f.city} onChange={set('city')} className={inp} />
              </div>
              <h2 className="text-[14px] font-semibold">اقلام</h2>
              <ul className="space-y-2">{items.map((x, i) => (
                <li key={i} className="grid grid-cols-[1fr_80px_70px_auto] gap-2">
                  <input aria-label={`نام کالا ${toFa(i + 1)}`} placeholder="نام / مشخصات کالا" value={x.name} onChange={(e) => setItem(i, 'name', e.target.value)} className={inp} />
                  <input aria-label={`تعداد ${toFa(i + 1)}`} type="number" min="1" value={x.qty} onChange={(e) => setItem(i, 'qty', e.target.value)} className={inp} />
                  <input aria-label={`واحد ${toFa(i + 1)}`} placeholder="واحد" value={x.unit || ''} onChange={(e) => setItem(i, 'unit', e.target.value)} className={inp} />
                  <button type="button" aria-label="حذف قلم" disabled={items.length < 2} onClick={() => setItems(items.filter((_, j) => j !== i))} className="px-2 text-primary disabled:opacity-30">✕</button>
                </li>))}</ul>
              {items.length < 300 && <Button type="button" variant="outline" onClick={() => setItems([...items, { name: '', qty: 1, unit: '' }])}>+ قلم جدید</Button>}
              <textarea aria-label="توضیحات" rows={3} maxLength={2000} placeholder="توضیحات پروژه، زمان تحویل، شرایط پرداخت…" value={f.details} onChange={set('details')} className="w-full rounded-md border border-silver p-3 text-[14px]" />
              {err && <p role="alert" className="text-[13px] text-primary">{err}</p>}
              <Button type="submit" disabled={busy}>{busy ? 'لطفاً صبر کنید…' : 'ثبت درخواست قیمت'}</Button>
            </form>)}
        </section>
        {mine.length > 0 && <section className="space-y-2"><h2 className="text-[15px] font-semibold">درخواست‌های من</h2>{mine.map((r) => <R key={r.id} r={r} />)}</section>}
        <section className={box}>
          <h2 className="text-[15px] font-semibold">پیگیری درخواست قیمت</h2>
          <form onSubmit={doTrack} noValidate className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <input aria-label="کد درخواست" dir="ltr" placeholder="RQ100001" value={track.code} onChange={(e) => setTrack({ ...track, code: e.target.value })} className={inp} />
            <input aria-label="موبایل پیگیری" dir="ltr" inputMode="tel" placeholder="موبایل" value={track.phone} onChange={(e) => setTrack({ ...track, phone: e.target.value })} className={inp} />
            <Button type="submit" variant="outline">پیگیری</Button>
          </form>
          {tr && <R r={tr} />}
        </section>
      </div></Container>
    </>
  )
}
export { APP_ST }
