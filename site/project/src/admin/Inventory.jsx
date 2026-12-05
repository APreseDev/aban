import { useCallback, useEffect, useState } from 'react'
import { Link } from '../router.jsx'
import { api, assetUrl } from '../api/client.js'
import { btn, fa, Input, Select, Table, Pill } from './kit.jsx'
import { can } from './perms.js'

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

/* کارت ۴.۹ — مدیریت چند انبار: تعریف انبار، موجودی هر انبار، جابه‌جایی و رویداد آن.
   «موجودی کل» همچنان از products.stock می‌آید؛ این بخش فقط دفتر تفکیکی همان موجودی است. */
function Warehouses({ token, toast, perms, onChanged }) {
  const manage = can(perms, 'warehouse.manage')
  const [whs, setWhs] = useState(null)
  const [sel, setSel] = useState(null)
  const [stock, setStock] = useState(null)
  const [qText, setQText] = useState('')
  const [q, setQ] = useState('')
  const [transfers, setTransfers] = useState(null)
  const [busy, setBusy] = useState(false)
  const [nw, setNw] = useState({ name: '', address: '', sort: '' })
  const [tf, setTf] = useState({ toId: '', item: '', qty: '1', note: '' })

  const load = useCallback(async () => {
    try {
      const list = await api('/api/admin/warehouses', { token, fresh: true })
      setWhs(list)
      setSel((s) => (s != null && list.some((w) => w.id === s) ? s : list[0]?.id ?? null))
    } catch (e) { toast(e.message, true) }
  }, [token, toast])
  useEffect(() => { load() }, [load])

  const loadStock = useCallback(async () => {
    if (sel == null) return
    try { setStock(await api(`/api/admin/warehouses/${sel}/stock${q ? `?q=${encodeURIComponent(q)}` : ''}`, { token, fresh: true })) }
    catch (e) { toast(e.message, true) }
  }, [sel, q, token, toast])
  useEffect(() => { loadStock() }, [loadStock])

  const loadTransfers = useCallback(async () => {
    try { setTransfers(await api('/api/admin/warehouses/transfers?limit=50', { token, fresh: true })) }
    catch { setTransfers(null) }
  }, [token])
  useEffect(() => { loadTransfers() }, [loadTransfers])

  // جست‌وجوی انبار با تأخیر کوتاه
  useEffect(() => {
    const t = setTimeout(() => setQ((cur) => (cur === qText.trim() ? cur : qText.trim())), 350)
    return () => clearTimeout(t)
  }, [qText])

  const run = async (fn) => {
    setBusy(true)
    try { await fn(); await load(); await loadStock(); await loadTransfers(); onChanged?.() }
    catch (e) { toast(e.message, true) } finally { setBusy(false) }
  }
  const addWarehouse = (e) => {
    e.preventDefault()
    if (!nw.name.trim()) { toast('نام انبار را وارد کنید.', true); return }
    run(() => api('/api/admin/warehouses', {
      method: 'POST', token,
      body: { name: nw.name.trim(), address: nw.address.trim(), ...(nw.sort !== '' ? { sort: Number(nw.sort) } : {}) },
    }).then((w) => { setNw({ name: '', address: '', sort: '' }); setSel(w.id) }))
  }
  const patch = (id, body) => run(() => api(`/api/admin/warehouses/${id}`, { method: 'PATCH', token, body }))
  const pickWarehouse = (id) => { setSel(id); setTf((t) => ({ ...t, item: '' })) }
  const sendTransfer = (e) => {
    e.preventDefault()
    const [productId, variantId] = String(tf.item).split(':').map(Number)
    if (!tf.item || !tf.toId || !productId) { toast('انبار مقصد و کالا را انتخاب کنید.', true); return }
    run(() => api('/api/admin/warehouses/transfers', {
      method: 'POST', token,
      body: { fromId: sel, toId: Number(tf.toId), productId, variantId: variantId || 0, qty: Number(tf.qty), note: tf.note },
    }).then(() => setTf({ toId: '', item: '', qty: '1', note: '' })))
  }

  const cur = whs?.find((w) => w.id === sel) || null
  const others = (whs || []).filter((w) => w.id !== sel && w.active)
  const items = stock?.items || []
  const variants = stock?.variants || []
  // هر گزینه یک «واحد شمارش‌پذیر» است: محصول ساده (variantId=0) یا یک مدل.
  const choices = [
    ...items.map((i) => ({ key: `${i.productId}:0`, productId: i.productId, variantId: 0, label: i.name, qty: i.qty })),
    ...variants.map((v) => ({ key: `${v.productId}:${v.variantId}`, productId: v.productId, variantId: v.variantId, label: `${v.name} — ${v.variant}`, qty: v.qty })),
  ].filter((c) => c.qty > 0)

  return (
    <div className="mt-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[14px] font-semibold">مدیریت چند انبار</h2>
        <p className="text-[11px] text-subtle">موجودی کل همیشه = جمع موجودی همهٔ انبارها؛ جابه‌جایی فقط بین انبارهاست و به کل اضافه/کم نمی‌کند.</p>
      </div>

      {whs === null && <p role="status" className="text-muted">در حال بارگذاری انبارها…</p>}
      {whs && (
        <>
          <Table head={['انبار', 'جمع موجودی', 'تعداد کالا', 'وضعیت', 'عمل']}>
            {whs.map((w) => (
              <tr key={w.id} className={w.id === sel ? 'bg-snow' : ''}>
                <td><button type="button" className="text-start font-medium text-primary underline" onClick={() => pickWarehouse(w.id)}>{w.name}</button>
                  <span className="block text-[11px] text-subtle">{w.address || 'بدون نشانی'}{w.slug ? ` · ${w.slug}` : ''}</span></td>
                <td>{fa(w.totalQty)}</td>
                <td>{fa(w.productCount)}</td>
                <td className="whitespace-nowrap">
                  {w.isDefault && <Pill tone="green">پیش‌فرض</Pill>}{' '}
                  <Pill tone={w.active ? 'blue' : 'gray'}>{w.active ? 'فعال' : 'غیرفعال'}</Pill>
                </td>
                <td>
                  {manage && (
                    <div className="flex flex-wrap gap-1.5">
                      {!w.isDefault && <button type="button" className={`${btn.ghost} !h-8`} disabled={busy} onClick={() => patch(w.id, { isDefault: true })}>پیش‌فرض</button>}
                      {!w.isDefault && <button type="button" className={`${btn.ghost} !h-8`} disabled={busy} onClick={() => patch(w.id, { active: !w.active })}>{w.active ? 'غیرفعال' : 'فعال'}</button>}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </Table>

          {manage && (
            <form onSubmit={addWarehouse} className="mt-3 flex flex-wrap items-end gap-2 rounded-xl bg-white p-3 shadow-raised">
              <label className="text-[12px]">نام انبار
                <Input required value={nw.name} onChange={(e) => setNw({ ...nw, name: e.target.value })} className="w-44" placeholder="مثلاً انبار شعبه شمال" /></label>
              <label className="text-[12px]">نشانی
                <Input value={nw.address} onChange={(e) => setNw({ ...nw, address: e.target.value })} className="w-56" placeholder="اختیاری" /></label>
              <label className="text-[12px]">ترتیب
                <Input type="number" min="0" value={nw.sort} onChange={(e) => setNw({ ...nw, sort: e.target.value })} className="w-20" placeholder="0" /></label>
              <button type="submit" className={btn.primary} disabled={busy}>+ افزودن انبار</button>
            </form>
          )}

          {cur && manage && (
            <div className="mt-3 flex flex-wrap items-end gap-2 rounded-xl bg-white p-3 shadow-raised">
              <span className="text-[12px] text-subtle">ویرایش «{cur.name}»</span>
              <label className="text-[12px]">نام
                <Input defaultValue={cur.name} key={`n${cur.id}`} onBlur={(e) => e.target.value.trim() && e.target.value !== cur.name && patch(cur.id, { name: e.target.value.trim() })} className="w-44" /></label>
              <label className="text-[12px]">نشانی
                <Input defaultValue={cur.address} key={`a${cur.id}`} onBlur={(e) => e.target.value !== cur.address && patch(cur.id, { address: e.target.value })} className="w-56" /></label>
            </div>
          )}

          {/* موجودی انبار انتخاب‌شده */}
          <div className="mt-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[13px] font-semibold">موجودی «{cur?.name ?? '—'}»</h3>
              <Input aria-label="جست‌وجوی کالا در این انبار" placeholder="جست‌وجوی نام/کد کالا…" value={qText} onChange={(e) => setQText(e.target.value)} className="w-56" />
            </div>
            {!stock && <p role="status" className="text-muted">در حال بارگذاری…</p>}
            {stock && (
              <>
                <Table head={['کالا', 'SKU', 'در این انبار', 'موجودی کل']} empty={!items.length && !variants.length}>
                  {items.map((i) => (
                    <tr key={i.productId}>
                      <td className="max-w-[240px]"><span className="block truncate font-medium">{i.name}</span></td>
                      <td dir="ltr" className="text-start text-[12px] text-subtle">{i.sku || '—'}</td>
                      <td>{fa(i.qty)}</td>
                      <td className="text-subtle">{i.total == null ? '—' : fa(i.total)}</td>
                    </tr>
                  ))}
                </Table>
                {variants.length > 0 && (
                  <div className="mt-4">
                    <h4 className="mb-2 text-[13px] font-semibold">مدل‌های همین انبار</h4>
                    <Table head={['کالا', 'مدل', 'SKU', 'در این انبار', 'موجودی کل']}>
                      {variants.map((v) => (
                        <tr key={v.variantId}>
                          <td className="max-w-[200px]"><span className="block truncate font-medium">{v.name}</span></td>
                          <td>{v.variant}</td>
                          <td dir="ltr" className="text-start text-[12px] text-subtle">{v.sku || '—'}</td>
                          <td>{fa(v.qty)}</td>
                          <td className="text-subtle">{v.total == null ? '—' : fa(v.total)}</td>
                        </tr>
                      ))}
                    </Table>
                  </div>
                )}
              </>
            )}
          </div>

          {/* جابه‌جایی بین دو انبار */}
          <div className="mt-4">
            <h3 className="mb-2 text-[13px] font-semibold">جابه‌جایی موجودی بین انبارها</h3>
            {manage ? (
              <form onSubmit={sendTransfer} className="flex flex-wrap items-end gap-2 rounded-xl bg-white p-3 shadow-raised">
                <label className="text-[12px]">از انبار
                  <Select value={sel ?? ''} onChange={(e) => pickWarehouse(Number(e.target.value))} className="w-44">
                    {(whs || []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </Select></label>
                <label className="text-[12px]">به انبار
                  <Select value={tf.toId} onChange={(e) => setTf({ ...tf, toId: e.target.value })} className="w-44">
                    <option value="">— انتخاب —</option>
                    {others.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </Select></label>
                <label className="text-[12px]">کالا/مدل (موجود در این انبار)
                  <Select value={tf.item} onChange={(e) => setTf({ ...tf, item: e.target.value })} className="w-72">
                    <option value="">— انتخاب —</option>
                    {choices.map((c) => <option key={c.key} value={c.key}>{c.label} ({fa(c.qty)})</option>)}
                  </Select></label>
                <label className="text-[12px]">تعداد
                  <Input type="number" min="1" value={tf.qty} onChange={(e) => setTf({ ...tf, qty: e.target.value })} className="w-24" /></label>
                <label className="text-[12px]">توضیح
                  <Input value={tf.note} onChange={(e) => setTf({ ...tf, note: e.target.value })} className="w-40" placeholder="اختیاری" /></label>
                <button type="submit" className={btn.primary} disabled={busy || !others.length || !choices.length}>{busy ? '…' : 'ثبت جابه‌جایی'}</button>
              </form>
            ) : (
              <p className="rounded-md bg-snow p-3 text-[12px] text-subtle">برای جابه‌جایی به نقش «انبار» یا مدیر کل نیاز دارید.</p>
            )}
            {!others.length && <p className="mt-2 text-[12px] text-subtle">برای جابه‌جایی حداقل یک انبار فعال دیگر لازم است.</p>}
          </div>

          {/* رویداد جابه‌جایی‌ها */}
          <div className="mt-4">
            <h3 className="mb-2 text-[13px] font-semibold">رویداد جابه‌جایی‌ها</h3>
            {!transfers && <p role="status" className="text-muted">در حال بارگذاری…</p>}
            {transfers && (
              <Table head={['کالا', 'از', 'به', 'تعداد', 'توضیح', 'توسط', 'زمان']} empty={!transfers.length}>
                {transfers.map((t) => (
                  <tr key={t.id}>
                    <td className="max-w-[200px]"><span className="block truncate font-medium">{t.product}{t.variantName ? ` — ${t.variantName}` : ''}</span></td>
                    <td>{t.from}</td>
                    <td>{t.to}</td>
                    <td>{fa(t.qty)}</td>
                    <td className="text-[12px] text-subtle">{t.note || '—'}</td>
                    <td>{t.userId ? `#${t.userId}` : '—'}</td>
                    <td className="whitespace-nowrap text-[12px] text-subtle">{fmtDT(t.createdAt)}</td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </>
      )}
    </div>
  )
}

export default function Inventory({ token, toast, onChanged, perms = [] }) {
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

      {can(perms, 'warehouse.read') && <Warehouses token={token} toast={toast} perms={perms} onChanged={refresh} />}
    </section>
  )
}
