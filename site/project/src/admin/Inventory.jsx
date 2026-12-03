import { useCallback, useEffect, useState } from 'react'
import { Link } from '../router.jsx'
import { api, assetUrl } from '../api/client.js'
import { btn, fa, Input, Select, Table, Pill } from './kit.jsx'

// گزارش موجودی و هشدار کمبود (کارت ۴.۲). همهٔ اعداد از /api/admin/inventory می‌آیند
// و از همان منبع سفارش‌ها (products.stock / product_variants.stock) خوانده می‌شوند.

const statusFa = { low: 'کم‌موجودی', out: 'ناموجود', ok: 'موجود', untracked: 'بدون ردیابی عددی' }
const tone = { low: 'gold', out: 'red', ok: 'green', untracked: 'gray' }
const reasonFa = { manual: 'ویرایش دستی', order: 'سفارش', order_cancel: 'لغو سفارش' }
const FILTERS = [['all', 'همه'], ['low', 'کم‌موجودی'], ['out', 'ناموجود'], ['untracked', 'بدون ردیابی']]
const SORTS = [['priority', 'اولویت (ناموجود و کم‌موجودی اول)'], ['stock_asc', 'موجودی: کم به زیاد'], ['stock_desc', 'موجودی: زیاد به کم'], ['name', 'نام کالا']]

const fmtDT = (s) => { try { return new Date(s).toLocaleString('fa-IR', { dateStyle: 'medium', timeStyle: 'short' }) } catch { return s } }

// ویرایش سریع موجودی در همان ردیف. خالی = پیگیری عددی خاموش می‌شود.
function StockCell({ item, token, toast, onSaved }) {
  const [val, setVal] = useState(item.stock ?? '')
  const [busy, setBusy] = useState(false)
  useEffect(() => setVal(item.stock ?? ''), [item.stock])
  const send = async (body) => {
    setBusy(true)
    try {
      await api(`/api/admin/products/${item.productId}/stock`, {
        method: 'PATCH', token,
        body: { ...body, ...(item.variantId ? { variantId: item.variantId } : {}) },
      })
      await onSaved()
    } catch (e) { toast(e.message, true) } finally { setBusy(false) }
  }
  const submit = (e) => {
    e.preventDefault()
    const raw = String(val).trim()
    if (raw !== '' && (!Number.isInteger(Number(raw)) || Number(raw) < 0)) { toast('موجودی باید عدد صحیح ۰ یا بیشتر باشد.', true); return }
    send({ stock: raw === '' ? null : Number(raw) })
  }
  const tracked = item.stock != null
  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-1">
      <Input type="number" min="0" aria-label={`موجودی «${item.name}»`} placeholder="بدون ردیابی" value={val}
        onChange={(e) => setVal(e.target.value)} className="!h-8 w-24 text-center" disabled={busy} />
      <button type="submit" className={`${btn.ghost} !h-8`} disabled={busy || String(val) === String(item.stock ?? '')}>{busy ? '…' : 'ثبت'}</button>
      {tracked && (
        <>
          <button type="button" className={`${btn.ghost} !h-8 px-2`} aria-label={`کم کردن یکی از «${item.name}»`} disabled={busy}
            onClick={() => send({ delta: -1 })}>−</button>
          <button type="button" className={`${btn.ghost} !h-8 px-2`} aria-label={`افزودن یکی به «${item.name}»`} disabled={busy}
            onClick={() => send({ delta: 1 })}>+</button>
        </>
      )}
    </form>
  )
}

export default function Inventory({ token, toast, onChanged }) {
  const [view, setView] = useState({ filter: 'all', sort: 'priority', q: '', page: 1 })
  const [qText, setQText] = useState('')
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [hist, setHist] = useState(null)
  const [histPid, setHistPid] = useState(null)

  // جست‌وجو با تأخیر کوتاه؛ filter/sort/q/page در یک state جمع می‌شوند تا هر تغییر فقط یک درخواست بفرستد
  useEffect(() => {
    const t = setTimeout(() => setView((v) => (v.q === qText.trim() ? v : { ...v, q: qText.trim(), page: 1 })), 350)
    return () => clearTimeout(t)
  }, [qText])

  const load = useCallback(async () => {
    setErr('')
    const p = new URLSearchParams({ filter: view.filter, sort: view.sort, limit: '100', page: String(view.page) })
    if (view.q) p.set('q', view.q)
    try { setData(await api(`/api/admin/inventory?${p}`, { token, fresh: true })) }
    catch (e) { setErr(e.message) }
  }, [view, token])
  useEffect(() => { load() }, [load])

  const loadHist = useCallback(async () => {
    try { setHist(await api(`/api/admin/stock-movements?limit=50${histPid ? `&productId=${histPid}` : ''}`, { token, fresh: true })) }
    catch { setHist(null) }
  }, [histPid, token])
  useEffect(() => { loadHist() }, [loadHist])

  const patch = (p) => setView((v) => ({ ...v, ...p, page: 'page' in p ? p.page : 1 }))
  const refresh = async () => { await load(); await loadHist(); onChanged?.() }

  const c = data?.counts
  const cards = data && [
    ['کل اقلام', c.all, null],
    ['ردیابی‌شده', c.tracked, 'untracked'],
    ['کم‌موجودی', c.low, 'low'],
    ['ناموجود', c.out, 'out'],
    ['بدون ردیابی عددی', c.untracked, 'untracked'],
  ]

  return (
    <section aria-labelledby="i-h">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 id="i-h" className="text-[20px] font-semibold">گزارش موجودی</h1>
        <p className="text-[12px] text-subtle">
          آستانهٔ کم‌موجودی: <b>{fa(data?.threshold ?? 5)}</b> — در <Link to="/admin/settings/" className="text-primary underline">تنظیمات سایت</Link> قابل تغییر است.
        </p>
      </div>

      {data?.hasAlert && (
        <div role="alert" className="mb-4 rounded-xl border border-gold bg-gold/20 p-3 text-[13px] leading-6">
          <b>{fa(data.counts.low)}</b> قلم کالا به آستانهٔ کم‌موجودی ({'≤'} {fa(data.threshold)}) رسیده است؛ موجودی را بررسی و در صورت نیاز سفارش دهید.
          <button type="button" className="ms-2 text-primary underline" onClick={() => patch({ filter: 'low' })}>نمایش فقط کم‌موجودی‌ها</button>
        </div>
      )}

      {err && <p role="alert" className="mb-4 rounded-md bg-red-50 p-3 text-[13px] text-primary">{err}</p>}

      {cards && (
        <ul className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
          {cards.map(([label, n, f]) => (
            <li key={label} className="rounded-xl bg-white p-3 shadow-raised">
              <p className="text-[12px] text-muted">{label}</p>
              <p className={`mt-1 text-[20px] font-bold ${f === 'low' && n > 0 ? 'text-primary' : ''}`}>{fa(n)}</p>
              {f && <button type="button" className="text-[11px] text-primary hover:underline" onClick={() => patch({ filter: f })}>نمایش</button>}
            </li>
          ))}
        </ul>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div role="group" aria-label="فیلتر وضعیت موجودی" className="flex flex-wrap gap-1.5">
          {FILTERS.map(([k, l]) => (
            <button key={k} type="button" aria-pressed={view.filter === k} onClick={() => patch({ filter: k })}
              className={`${btn.ghost} ${view.filter === k ? '!border-charcoal !bg-charcoal !text-white' : ''}`}>
              {l}{k === 'low' && data ? ` (${fa(data.counts.low)})` : ''}
            </button>
          ))}
        </div>
        <Input aria-label="جست‌وجوی کالا، SKU یا مدل" placeholder="جست‌وجو…" value={qText} onChange={(e) => setQText(e.target.value)} className="w-48" />
        <Select aria-label="مرتب‌سازی" value={view.sort} onChange={(e) => patch({ sort: e.target.value })} className="!h-9 w-56">
          {SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
      </div>

      {data === null && !err && <p role="status" className="text-muted">در حال بارگذاری گزارش موجودی…</p>}

      {data && (
        <>
          <Table head={['کالا', 'مدل', 'SKU', 'موجودی', 'وضعیت', 'تاریخچه']} empty={!data.items.length}>
            {data.items.map((it) => (
              <tr key={`${it.productId}-${it.variantId ?? 'p'}`}>
                <td className="max-w-[220px]">
                  <div className="flex items-center gap-2">
                    {it.image ? <img src={assetUrl(it.image)} alt="" className="size-8 shrink-0 rounded object-cover" /> : <span className="block size-8 shrink-0 rounded bg-snow" />}
                    <span className="min-w-0"><span className="block truncate font-medium">{it.name}</span>
                      <Link to={`/product/${it.slug}/`} className="block truncate text-[11px] text-primary hover:underline">{it.slug}</Link></span>
                  </div>
                </td>
                <td>{it.variantName || '—'}</td>
                <td dir="ltr" className="text-start text-[12px] text-subtle">{it.sku || '—'}</td>
                <td><StockCell item={it} token={token} toast={toast} onSaved={refresh} /></td>
                <td><Pill tone={tone[it.status]}>{statusFa[it.status]}</Pill></td>
                <td><button type="button" className="text-[12px] text-primary underline" onClick={() => setHistPid(it.productId)}>تاریخچه</button></td>
              </tr>
            ))}
          </Table>

          {data.pages > 1 && (
            <div className="mt-3 flex items-center justify-center gap-3 text-[13px]">
              <button type="button" className={btn.ghost} disabled={view.page <= 1} onClick={() => patch({ page: view.page - 1 })}>قبلی</button>
              <span>صفحه {fa(view.page)} از {fa(data.pages)} ({fa(data.total)} ردیف)</span>
              <button type="button" className={btn.ghost} disabled={view.page >= data.pages} onClick={() => patch({ page: view.page + 1 })}>بعدی</button>
            </div>
          )}
        </>
      )}

      <div className="mt-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[14px] font-semibold">تاریخچه تغییرات موجودی</h2>
          <div className="flex items-center gap-2 text-[12px]">
            {histPid != null && <button type="button" className="text-primary underline" onClick={() => setHistPid(null)}>نمایش همه</button>}
            <span className="text-subtle">{histPid != null ? 'فقط این کالا' : 'آخرین ۵۰ مورد'}</span>
          </div>
        </div>
        {hist === null && <p role="status" className="text-muted">در حال بارگذاری…</p>}
        {hist && (
          <Table head={['کالا', 'دلیل', 'قبل', 'بعد', 'تغییر', 'توسط', 'مرجع', 'زمان']} empty={!hist.items.length}>
            {hist.items.map((m) => (
              <tr key={m.id}>
                <td className="max-w-[200px]"><span className="block truncate font-medium">{m.productName}</span>
                  {m.variantName && <span className="block text-[11px] text-subtle">{m.variantName}</span>}</td>
                <td><Pill tone={m.reason === 'manual' ? 'blue' : m.reason === 'order_cancel' ? 'red' : 'gray'}>{reasonFa[m.reason] || m.reason}</Pill>
                  {m.note && <span className="block text-[11px] text-subtle">{m.note}</span>}</td>
                <td>{m.oldStock == null ? '—' : fa(m.oldStock)}</td>
                <td>{m.newStock == null ? '—' : fa(m.newStock)}</td>
                <td className={m.delta > 0 ? 'text-green-800' : m.delta < 0 ? 'text-primary' : 'text-subtle'}>{m.delta > 0 ? '+' : ''}{fa(m.delta)}</td>
                <td>{m.userName || '—'}</td>
                <td dir="ltr" className="text-start text-[12px]">{m.orderCode || '—'}</td>
                <td className="whitespace-nowrap text-[12px] text-subtle">{fmtDT(m.createdAt)}</td>
              </tr>
            ))}
          </Table>
        )}
      </div>
    </section>
  )
}
