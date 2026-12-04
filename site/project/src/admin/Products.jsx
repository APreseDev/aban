import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, assetUrl, postFile, downloadFile } from '../api/client.js'
import { toCsv, download, PRODUCT_COLUMNS } from './csv.js'
import { btn, fa, Field, Input, Select, Textarea, Check, Modal, Table, Pill, ImageField } from './kit.jsx'
import { can } from './perms.js'

const blank = { name: '', slug: '', category: '', brand: '', price: '', oldPrice: '', priceUsd: '', oldPriceUsd: '', inStock: true, isMock: false, short: '', description: '', sku: '', stock: '', images: [], specs: [], variants: [], priceLocked: false, profitPercent: 0 }
const PAGE = 50

// ویرایش سریع موجودی از لیست (بدون باز کردن فرم). خالی = موجودی عددی پیگیری نمی‌شود.
function QuickStock({ p, token, toast, onSaved }) {
  const [val, setVal] = useState(p.stock ?? '')
  const [busy, setBusy] = useState(false)
  useEffect(() => setVal(p.stock ?? ''), [p.stock])
  const dirty = String(val) !== String(p.stock ?? '')
  const submit = async (e) => {
    e.preventDefault()
    if (val !== '' && (!Number.isInteger(Number(val)) || Number(val) < 0)) { toast('موجودی باید عدد صحیح ۰ یا بیشتر باشد.', true); return }
    setBusy(true)
    try { onSaved(await api(`/api/admin/products/${p.id}/stock`, { method: 'PATCH', token, body: { stock: val === '' ? null : Number(val) } })); toast('موجودی ذخیره شد.') }
    catch (x) { toast(x.message, true) } finally { setBusy(false) }
  }
  return (
    <form onSubmit={submit} className="flex items-center gap-1">
      <Input type="number" min="0" aria-label={`موجودی «${p.name}»`} placeholder="نامحدود" value={val} onChange={(e) => setVal(e.target.value)} className="!h-8 w-20 text-center" />
      {dirty && <button type="submit" disabled={busy} className={`${btn.primary} !h-8`}>{busy ? '…' : 'ثبت'}</button>}
    </form>
  )
}

// perms: فهرست مجوزهای کاربر از سرور (کارت ۴.۴)؛ دکمه‌های نوشتنی فقط برای دارندگان مجوز نمایش داده می‌شوند.
export default function Products({ token, toast, onChanged, perms = [] }) {
  const [items, setItems] = useState(null)
  const [cats, setCats] = useState([])
  const [brands, setBrands] = useState([])
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState(null)
  const [errs, setErrs] = useState({})
  const [busy, setBusy] = useState(false)
  const [rate, setRate] = useState(0)
  const [lowTh, setLowTh] = useState(5)
  const [sf, setSf] = useState('') // فیلتر موجودی: '' | low | out
  const [page, setPage] = useState(0)
  const [imp, setImp] = useState(null) // نتیجهٔ ورود CSV/اکسل
  const [impBusy, setImpBusy] = useState(false)
  const [impPrev, setImpPrev] = useState(null) // پیش‌نمایش ورود: {rows, prev} — قبل از اعمال، هیچ‌چیزی نوشته نشده
  const [sel, setSel] = useState(() => new Set()) // انتخاب چندمحصولی برای ویرایش گروهی
  const [bulk, setBulk] = useState(null) // {form:{...}, prev:null|نتیجه dryRun}

  const load = useCallback(async () => {
    try {
      const [p, c, b] = await Promise.all([api('/api/products?limit=500', { timeout: 30000, fresh: true }), api('/api/categories'), api('/api/brands')])
      // بیش از ۵۰۰ محصول: بقیهٔ صفحه‌ها هم گرفته می‌شود تا چیزی از پنل جا نماند
      for (let page = 2; p.items.length < p.total && page <= 40; page++) {
        const more = await api(`/api/products?limit=500&page=${page}`, { timeout: 30000, fresh: true })
        if (!more.items.length) break
        p.items = p.items.concat(more.items)
      }
      setItems(p.items); setCats(c.flatMap((x) => [x, ...(x.children || [])])); setBrands(b.map((x) => x.name))
    } catch (e) { toast(e.message, true); setItems([]) }
  }, [toast])
  useEffect(() => { load(); api('/api/settings').then((s) => { setRate(s.usdRate || 0); setLowTh(s.lowStockThreshold ?? 5) }).catch(() => {}) }, [load])
  const tom = (usd, margin = 0) => (usd !== '' && rate ? Math.round((Number(usd) * rate * (1 + (Number(margin) || 0) / 100)) / 1000) * 1000 : null)

  const isLow = useCallback((s) => s != null && lowTh > 0 && s > 0 && s <= lowTh, [lowTh])
  const lowItem = useCallback((p) => (p.variants?.length ? p.variants.some((x) => isLow(x.stock)) : isLow(p.stock)), [isLow])
  const shown = useMemo(() => (items || []).filter((p) => (!q || p.name.includes(q) || p.slug.includes(q) || (p.brand || '').includes(q)) && (!sf || (sf === 'out' ? !p.inStock : lowItem(p)))), [items, q, sf, lowItem])
  useEffect(() => setPage(0), [q, sf])
  const pages = Math.max(1, Math.ceil(shown.length / PAGE))
  const open = (p) => { setErrs({}); setEdit(p ? { id: p.id, form: { ...blank, ...p, oldPrice: p.oldPrice ?? '', priceUsd: p.priceUsd ?? '', oldPriceUsd: p.oldPriceUsd ?? '', stock: p.stock ?? '', description: p.description || '', sku: p.sku || '', images: p.images?.length ? [...p.images] : p.image ? [p.image] : [], variants: (p.variants || []).map((v) => ({ ...v, stock: v.stock ?? '' })), specs: (p.specs || []).map((s) => [...s]) } } : { form: { ...blank, category: cats[0]?.slug || '' } }) }
  const set = (k, v) => setEdit((s) => ({ ...s, form: { ...s.form, [k]: v } }))

  const save = async (e) => {
    e.preventDefault(); setBusy(true); setErrs({})
    const f = edit.form
    // با «قفل قیمت دستی»، قیمت تومانی باید دستی وارد شود؛ null می‌فرستیم تا پیام روشنِ سرور برگردد.
    const lockNeedsManual = (locked, usd, manual) => locked && usd !== '' && usd != null && (manual === '' || manual == null)
    const body = { name: f.name, slug: f.slug, category: f.category, brand: f.brand, price: lockNeedsManual(!!f.priceLocked, f.priceUsd, f.price) ? null : Number(f.price), oldPrice: f.oldPrice === '' ? null : Number(f.oldPrice), priceUsd: f.priceUsd === '' ? null : Number(f.priceUsd), oldPriceUsd: f.oldPriceUsd === '' ? null : Number(f.oldPriceUsd), inStock: f.inStock, isMock: f.isMock, short: f.short, description: f.description, sku: f.sku, stock: f.stock === '' || f.variants.length ? null : Number(f.stock), images: f.images.filter(Boolean),
      priceLocked: !!f.priceLocked, profitPercent: Number(f.profitPercent) || 0,
      specs: f.specs.filter((s) => s[0] || s[1]), variants: f.variants.filter((v) => v.name).map((v) => {
        const vUsd = f.priceUsd === '' || v.priceUsd === '' || v.priceUsd == null ? '' : v.priceUsd
        return { id: v.id, stock: v.stock === '' || v.stock == null ? null : Number(v.stock), name: v.name, price: lockNeedsManual(!!f.priceLocked || !!v.priceLocked, vUsd, v.price) ? null : Number(v.price), priceUsd: vUsd === '' ? null : Number(vUsd), inStock: v.inStock !== false, priceLocked: !!v.priceLocked, profitPercent: v.profitPercent === '' || v.profitPercent == null ? null : Number(v.profitPercent) }
      }) }
    try {
      await api(edit.id ? `/api/admin/products/${edit.id}` : '/api/admin/products', { method: edit.id ? 'PUT' : 'POST', token, body })
      toast('محصول ذخیره شد.'); setEdit(null); await load(); onChanged?.()
    } catch (x) { setErrs(x.details || {}); toast(x.message, true) } finally { setBusy(false) }
  }
  const del = async (p) => {
    if (!window.confirm(`«${p.name}» حذف شود؟`)) return
    try { await api(`/api/admin/products/${p.id}`, { method: 'DELETE', token }); toast('حذف شد.'); await load(); onChanged?.() } catch (x) { toast(x.message, true) }
  }
  // ورود گروهی از CSV یا اکسل (کارت ۴.۳): فایل خام به سرور می‌رود، سرستون‌ها نگاشت و
  // «پیش‌نمایش» (dryRun) ساخته می‌شود؛ هیچ داده‌ای تا تأیید شما نوشته نمی‌شود.
  const importFile = async (e) => {
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file) return
    setImpBusy(true); setImp(null); setImpPrev(null)
    try {
      const parsed = await postFile('/api/admin/products/import/parse', file, token)
      if (!parsed.rows.length) throw new Error('ردیفی در فایل پیدا نشد. ردیف اول باید عنوان ستون‌ها باشد (نمونه را دانلود کنید).')
      const prev = await api('/api/admin/products/import', { method: 'POST', token, body: { rows: parsed.rows, dryRun: true } })
      setImpPrev({ file: file.name, rows: parsed.rows, prev })
    } catch (x) { toast(x.message, true) } finally { setImpBusy(false) }
  }
  // اعمال ورود پس از تأیید پیش‌نمایش (همان ردیف‌ها؛ دوباره از سرور سنجیده می‌شود)
  const importApply = async () => {
    if (!impPrev) return
    setImpBusy(true)
    try {
      const r = await api('/api/admin/products/import', { method: 'POST', token, body: { rows: impPrev.rows } })
      setImpPrev(null); setImp(r); await load(); onChanged?.()
    } catch (x) { toast(x.message, true) } finally { setImpBusy(false) }
  }
  const exportCsv = () => download('products.csv', toCsv([PRODUCT_COLUMNS, ...(items || []).map((p) => PRODUCT_COLUMNS.map((k) => (k === 'images' ? (p.images || []).join('|') : k === 'category' ? p.category : k === 'inStock' ? (p.inStock ? '1' : '0') : p[k] ?? '')))]))
  const exportXlsx = async () => {
    setImpBusy(true)
    try { await downloadFile('/api/admin/products/export.xlsx', token, 'products.xlsx') } catch (x) { toast(x.message, true) } finally { setImpBusy(false) }
  }
  const sampleCsv = () => download('products-sample.csv', toCsv([PRODUCT_COLUMNS, ['شیر روشویی نمونه', 'sample-faucet-1', cats[0]?.slug || 'faucets', 'Zarsham', '2450000', '2900000', '', '10', 'SKU-001', 'توضیح کوتاه', 'توضیح کامل محصول', '/uploads/xxxx.png|/uploads/yyyy.png', '1']]))

  // ویرایش گروهی (کارت ۴.۳): انتخاب چندمحصولی + پیش‌نمایش dryRun، سپس اعمال
  const toggleSel = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const pageIds = () => shown.slice(page * PAGE, (page + 1) * PAGE).map((p) => p.id)
  const togglePageSel = () => setSel((s) => {
    const n = new Set(s); const ids = pageIds()
    const all = ids.length > 0 && ids.every((id) => n.has(id))
    ids.forEach((id) => (all ? n.delete(id) : n.add(id)))
    return n
  })
  const bulkBlank = { category: '', brand: '', inStock: '', priceMode: '', priceValue: '' }
  const openBulk = () => setBulk({ form: { ...bulkBlank }, prev: null })
  const bulkSet = (k, val) => setBulk((s) => ({ ...s, form: { ...s.form, [k]: val }, prev: null }))
  const bulkPreview = async () => {
    const f = bulk.form
    const changes = {}
    if (f.category) changes.category = f.category
    if (f.brand.trim()) changes.brand = f.brand.trim()
    if (f.inStock !== '') changes.inStock = f.inStock === '1'
    if (f.priceMode) { changes.priceMode = f.priceMode; changes.priceValue = Number(f.priceValue) }
    if (!Object.keys(changes).length) { toast('هیچ تغییری انتخاب نشده است.', true); return }
    setImpBusy(true)
    try {
      const prev = await api('/api/admin/products/bulk-edit', { method: 'POST', token, body: { ids: [...sel], changes, dryRun: true } })
      setBulk((s) => ({ ...s, prev }))
    } catch (x) { toast(x.message, true) } finally { setImpBusy(false) }
  }
  const bulkApply = async () => {
    const f = bulk.form
    const changes = {}
    if (f.category) changes.category = f.category
    if (f.brand.trim()) changes.brand = f.brand.trim()
    if (f.inStock !== '') changes.inStock = f.inStock === '1'
    if (f.priceMode) { changes.priceMode = f.priceMode; changes.priceValue = Number(f.priceValue) }
    setImpBusy(true)
    try {
      const r = await api('/api/admin/products/bulk-edit', { method: 'POST', token, body: { ids: [...sel], changes } })
      setBulk(null); setSel(new Set())
      toast(`ویرایش گروهی اعمال شد: ${fa(r.changed)} تغییر، ${fa(r.unchanged)} بدون تغییر، ${fa(r.lockedSkipped)} قفل‌شده رد شد.`)
      await load(); onChanged?.()
    } catch (x) { toast(x.message, true) } finally { setImpBusy(false) }
  }
  const rowSet = (list, i, patch) => set(list, edit.form[list].map((r, j) => (j === i ? (Array.isArray(r) ? patch : { ...r, ...patch }) : r)))

  return (
    <section aria-labelledby="p-h">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 id="p-h" className="text-[20px] font-semibold">محصولات</h1>
        <div className="flex gap-2">
          <Input aria-label="جست‌وجوی محصول" placeholder="جست‌وجو…" value={q} onChange={(e) => setQ(e.target.value)} className="w-48" />
          <Select aria-label="فیلتر موجودی" value={sf} onChange={(e) => setSf(e.target.value)} className="!h-9 w-40"><option value="">همهٔ کالاها</option><option value="low">کم‌موجودی{lowTh > 0 ? ` (≤ ${fa(lowTh)})` : ''}</option><option value="out">ناموجود</option></Select>
          {can(perms, 'product.import') && <label className={`${btn.ghost} h-9 cursor-pointer`}>{impBusy ? 'در حال ورود…' : 'ورود CSV/اکسل'}<input type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={importFile} disabled={impBusy} /></label>}
          <button type="button" className={`${btn.ghost} h-9`} onClick={exportCsv} title="خروجی CSV">خروجی CSV</button>
          {can(perms, 'product.read') && <button type="button" className={`${btn.ghost} h-9`} onClick={exportXlsx} disabled={impBusy} title="خروجی اکسل (.xlsx)">خروجی اکسل</button>}
          {can(perms, 'product.bulk') && <button type="button" className={`${btn.ghost} h-9`} onClick={openBulk} disabled={!sel.size}>ویرایش گروهی{sel.size > 0 ? ` (${fa(sel.size)})` : ''}</button>}
          {can(perms, 'product.write') && <button type="button" className={btn.primary} onClick={() => open(null)}>+ محصول جدید</button>}
        </div>
      </div>
      {imp && (
        <div role="status" className="mb-3 rounded-md bg-gold/20 p-3 text-[12px] leading-6">
          ورود انجام شد: <b>{fa(imp.created)}</b> محصول جدید، <b>{fa(imp.updated)}</b> به‌روزرسانی{imp.errors.length > 0 && <>، <b className="text-primary">{fa(imp.errors.length)}</b> ردیف با خطا</>}.
          {imp.errors.length > 0 && <ul className="mt-1 list-disc ps-5 text-primary">{imp.errors.slice(0, 20).map((x, i) => <li key={i}>ردیف {fa(x.row)}: {x.error}</li>)}</ul>}
          <button type="button" className="ms-2 text-primary underline" onClick={() => setImp(null)}>بستن</button>
          <p className="mt-1 text-muted">ستون‌ها: {PRODUCT_COLUMNS.join('، ')} — <button type="button" className="text-primary underline" onClick={sampleCsv}>دانلود نمونهٔ CSV</button>. تصاویر چندگانه را با | جدا کنید؛ دسته را با نامک یا نام فارسی بنویسید.</p>
        </div>
      )}
      {items !== null && shown.length > 0 && (
        <div role="status" className={`mb-3 flex flex-wrap items-center gap-3 rounded-md p-3 text-[12px] ${sel.size ? 'bg-blue-100 text-blue-800' : 'bg-snow text-muted'}`}>
          <button type="button" className="text-primary underline" onClick={togglePageSel}>انتخاب/لغو انتخاب صفحهٔ فعلی</button>
          {sel.size > 0 && <>
            <span><b>{fa(sel.size)}</b> محصول انتخاب شده.</span>
            {can(perms, 'product.bulk') && <button type="button" className="text-primary underline" onClick={openBulk}>ویرایش گروهی…</button>}
            <button type="button" className="text-muted underline" onClick={() => setSel(new Set())}>لغو انتخاب</button>
          </>}
        </div>
      )}
      {items === null ? <p role="status" className="text-muted">در حال بارگذاری…</p> : (
        <Table head={['انتخاب', 'تصویر', 'نام', 'دسته', 'برند', 'قیمت (تومان)', 'موجودی', 'وضعیت', 'عملیات']} empty={!shown.length}>
          {shown.slice(page * PAGE, (page + 1) * PAGE).map((p) => (
            <tr key={p.id}>
              <td><input type="checkbox" aria-label={`انتخاب ${p.name}`} checked={sel.has(p.id)} onChange={() => toggleSel(p.id)} className="size-4 accent-[#A40D19]" /></td>
              <td>{p.image ? <img src={assetUrl(p.image)} alt="" className="size-10 rounded object-cover" /> : <span className="block size-10 rounded bg-snow" />}</td>
              <td className="max-w-[240px]"><div className="truncate font-medium">{p.name}</div><div dir="ltr" className="truncate text-start text-[11px] text-subtle">{p.slug}</div></td>
              <td>{p.category}</td><td>{p.brand || '—'}</td><td>{fa(p.price)}{p.priceUsd != null && <div className="text-[11px] text-subtle" dir="ltr">${p.priceUsd}</div>}{p.priceLocked && <div className="text-[11px] font-medium text-gold">قفل قیمت دستی</div>}</td>
              <td>{p.variants?.length
                ? <button type="button" className="text-[12px] text-primary underline" onClick={() => open(p)} title="موجودی هر مدل را در فرم ویرایش ثبت کنید">{p.variants.map((x) => (x.stock == null ? '∞' : fa(x.stock))).join(' / ')}</button>
                : can(perms, 'product.stock') ? <QuickStock p={p} token={token} toast={toast} onSaved={(u) => { setItems((list) => list.map((x) => (x.id === u.id ? u : x))); onChanged?.() }} /> : <span className="text-muted">{p.stock == null ? '∞' : fa(p.stock)}</span>}</td>
              <td><div className="flex flex-wrap gap-1"><Pill tone={!p.inStock ? 'red' : lowItem(p) ? 'gold' : 'green'}>{!p.inStock ? 'ناموجود' : lowItem(p) ? 'کم‌موجودی' : 'موجود'}</Pill>{p.isMock && <Pill tone="gold">نمایشی</Pill>}</div></td>
              <td><div className="flex gap-1.5">{can(perms, 'product.write') && <button type="button" className={btn.ghost} onClick={() => open(p)}>ویرایش</button>}{can(perms, 'product.write') && <button type="button" className={btn.danger} onClick={() => del(p)}>حذف</button>}</div></td>
            </tr>
          ))}
        </Table>
      )}
      {items !== null && pages > 1 && (
        <div className="mt-3 flex items-center justify-center gap-3 text-[13px]">
          <button type="button" className={btn.ghost} disabled={page === 0} onClick={() => setPage(page - 1)}>قبلی</button>
          <span>صفحه {fa(page + 1)} از {fa(pages)} ({fa(shown.length)} محصول)</span>
          <button type="button" className={btn.ghost} disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>بعدی</button>
        </div>
      )}
      {edit && (
        <Modal wide title={edit.id ? 'ویرایش محصول' : 'محصول جدید'} onClose={() => setEdit(null)}>
          <form onSubmit={save} noValidate className="grid gap-3 sm:grid-cols-2">
            <Field label="نام" error={errs.name}><Input value={edit.form.name} onChange={(e) => set('name', e.target.value)} /></Field>
            <Field label="نامک (slug لاتین)" error={errs.slug} hint="مثلاً my-faucet-01"><Input dir="ltr" value={edit.form.slug} onChange={(e) => set('slug', e.target.value)} /></Field>
            <Field label="دسته" error={errs.category}><Select value={edit.form.category} onChange={(e) => set('category', e.target.value)}>{cats.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</Select></Field>
            <Field label="برند" error={errs.brand} hint="برند جدید خودکار ساخته می‌شود.">
              <Input list="brand-list" value={edit.form.brand} onChange={(e) => set('brand', e.target.value)} /><datalist id="brand-list">{brands.map((b) => <option key={b} value={b} />)}</datalist>
            </Field>
            <Field label="قیمت دلاری (اختیاری)" error={errs.priceUsd} hint={edit.form.priceUsd !== '' ? (edit.form.priceLocked ? 'قفل قیمت دستی فعال است؛ قیمت تومانی دستی اعمال می‌شود و با تغییر نرخ عوض نمی‌شود.' : rate ? `با نرخ ${fa(rate)} و سود ${fa(Number(edit.form.profitPercent) || 0)}٪ → ${fa(tom(edit.form.priceUsd, edit.form.profitPercent))} تومان؛ با تغییر نرخ خودکار عوض می‌شود.` : 'ابتدا در «نرخ دلار» نرخ را ثبت کنید.') : 'اگر پر شود، قیمت تومانی از روی نرخ دلار محاسبه می‌شود.'}><Input type="number" min="0" step="any" dir="ltr" value={edit.form.priceUsd} onChange={(e) => set('priceUsd', e.target.value)} /></Field>
            <Field label="قیمت دلاری قبل از تخفیف" error={errs.oldPriceUsd} hint={edit.form.priceUsd === '' ? 'فقط همراه قیمت دلاری' : 'خالی = بدون تخفیف'}><Input type="number" min="0" step="any" dir="ltr" disabled={edit.form.priceUsd === ''} value={edit.form.oldPriceUsd} onChange={(e) => set('oldPriceUsd', e.target.value)} /></Field>
            <Field label="حاشیه سود (٪)" error={errs.profitPercent} hint="قیمت = دلاری × نرخ × (۱ + سود/۱۰۰). صفر = بدون حاشیه. مدل‌ها می‌توانند سود متفاوتی داشته باشند."><Input type="number" min="0" max="1000" step="any" dir="ltr" value={edit.form.profitPercent} onChange={(e) => set('profitPercent', e.target.value)} /></Field>
            <Field label="قیمت (تومان)" error={errs.price} hint={edit.form.priceLocked && edit.form.priceUsd !== '' ? 'قفل قیمت دستی: همین قیمت دستی اعمال می‌شود.' : edit.form.priceUsd !== '' ? 'از روی قیمت دلاری و حاشیه سود محاسبه می‌شود.' : undefined}><Input type="number" min="0" disabled={edit.form.priceUsd !== '' && !edit.form.priceLocked} value={edit.form.priceUsd !== '' && !edit.form.priceLocked ? (tom(edit.form.priceUsd, edit.form.profitPercent) ?? '') : edit.form.price} onChange={(e) => set('price', e.target.value)} /></Field>
            <Field label="قیمت قبل از تخفیف (تومان)" error={errs.oldPrice} hint="خالی = بدون تخفیف"><Input type="number" min="0" disabled={edit.form.priceUsd !== '' && !edit.form.priceLocked} value={edit.form.priceUsd !== '' && !edit.form.priceLocked ? (edit.form.oldPriceUsd !== '' ? (tom(edit.form.oldPriceUsd, edit.form.profitPercent) ?? '') : '') : edit.form.oldPrice} onChange={(e) => set('oldPrice', e.target.value)} /></Field>
            <Field label="موجودی (تعداد)" error={errs.stock} hint={edit.form.variants.length ? 'کالای چندمدلی: موجودی را برای هر مدل در بخش «مدل‌ها» وارد کنید.' : `خالی = فقط «موجود/ناموجود». عدد = موجودی دقیق؛ با هر سفارش کم می‌شود، در ۰ ناموجود می‌شود و وقتی به ${fa(lowTh)} یا کمتر برسد در سایت «تنها X عدد در انبار باقی مانده» نمایش داده می‌شود.`}><Input type="number" min="0" disabled={edit.form.variants.length > 0} value={edit.form.variants.length ? '' : edit.form.stock} onChange={(e) => set('stock', e.target.value)} /></Field>
            <Field label="کد محصول (SKU)" error={errs.sku}><Input dir="ltr" value={edit.form.sku} onChange={(e) => set('sku', e.target.value)} /></Field>
            <div className="flex flex-wrap items-center gap-5 sm:col-span-2"><Check label="موجود" checked={edit.form.variants.length ? edit.form.variants.some((x) => (x.stock === '' || x.stock == null ? x.inStock !== false : Number(x.stock) > 0)) : edit.form.stock !== '' ? Number(edit.form.stock) > 0 : edit.form.inStock} disabled={edit.form.stock !== '' || edit.form.variants.length > 0} onChange={(e) => set('inStock', e.target.checked)} /><Check label="نمایشی (فیک)" checked={edit.form.isMock} onChange={(e) => set('isMock', e.target.checked)} /><Check label="قفل قیمت دستی" checked={!!edit.form.priceLocked} onChange={(e) => set('priceLocked', e.target.checked)} /></div>
            {edit.form.priceLocked && <p className="sm:col-span-2 rounded-md bg-gold/20 p-2.5 text-[12px] leading-6">قفل قیمت دستی فعال است: این محصول و مدل‌هایش با تغییر نرخ دلار عوض نمی‌شوند و قیمت تومانی را خودتان کنترل می‌کنید. با برداشتن قفل، قیمت دوباره از نرخ روز و حاشیه سود محاسبه می‌شود.</p>}
            <Field label="توضیح کوتاه" error={errs.short} className="sm:col-span-2"><Textarea value={edit.form.short} onChange={(e) => set('short', e.target.value)} /></Field>
            <Field label="توضیحات کامل (هر پاراگراف در یک خط)" error={errs.description} className="sm:col-span-2"><Textarea rows={6} value={edit.form.description} onChange={(e) => set('description', e.target.value)} /></Field>
            <fieldset className="sm:col-span-2"><legend className="mb-1 text-[12px] font-medium text-muted">تصاویر محصول (اولین تصویر = تصویر اصلی؛ حداکثر ۸)</legend>
              {edit.form.images.map((img, i) => (
                <div key={i} className="mb-2 flex items-start gap-2">
                  <div className="min-w-0 flex-1"><ImageField label={`تصویر ${fa(i + 1)}`} value={img} onChange={(v) => set('images', edit.form.images.map((x, j) => (j === i ? v : x)))} token={token} error={errs[`images.${i}`]} /></div>
                  <button type="button" className={`${btn.danger} mt-6`} aria-label={`حذف تصویر ${fa(i + 1)}`} onClick={() => set('images', edit.form.images.filter((_, j) => j !== i))}>✕</button>
                </div>))}
              {edit.form.images.length < 8 && <button type="button" className={btn.ghost} onClick={() => set('images', [...edit.form.images, ''])}>+ تصویر</button>}
            </fieldset>

            <fieldset className="sm:col-span-2"><legend className="mb-1 text-[12px] font-medium text-muted">مشخصات فنی</legend>
              {edit.form.specs.map((s, i) => (
                <div key={i} className="mb-1.5 flex gap-2">
                  <Input aria-label="عنوان مشخصه" placeholder="عنوان" value={s[0]} onChange={(e) => rowSet('specs', i, [e.target.value, s[1]])} />
                  <Input aria-label="مقدار مشخصه" placeholder="مقدار" value={s[1]} onChange={(e) => rowSet('specs', i, [s[0], e.target.value])} />
                  <button type="button" className={btn.danger} aria-label="حذف مشخصه" onClick={() => set('specs', edit.form.specs.filter((_, j) => j !== i))}>✕</button>
                </div>))}
              <button type="button" className={btn.ghost} onClick={() => set('specs', [...edit.form.specs, ['', '']])}>+ مشخصه</button>
            </fieldset>
            <fieldset className="sm:col-span-2"><legend className="mb-1 text-[12px] font-medium text-muted">مدل‌ها (گونه‌ها)</legend>
              {edit.form.variants.map((v, i) => (
                <div key={i} className="mb-1.5 flex flex-wrap items-center gap-2">
                  <Input aria-label="نام مدل" placeholder="نام مدل" value={v.name} onChange={(e) => rowSet('variants', i, { name: e.target.value })} />
                  {edit.form.priceUsd !== '' && !(edit.form.priceLocked || v.priceLocked)
                    ? <Input aria-label="قیمت دلاری مدل" type="number" min="0" step="any" dir="ltr" placeholder="قیمت دلاری" value={v.priceUsd ?? ''} onChange={(e) => rowSet('variants', i, { priceUsd: e.target.value })} className="w-36" />
                    : <Input aria-label="قیمت مدل" type="number" min="0" placeholder="قیمت" value={v.price} onChange={(e) => rowSet('variants', i, { price: e.target.value })} className="w-36" />}
                  <Input aria-label={`حاشیه سود مدل ${i + 1}`} type="number" min="0" max="1000" step="any" dir="ltr" placeholder="سود ٪" title="خالی = ارث از حاشیه سود محصول" value={v.profitPercent ?? ''} onChange={(e) => rowSet('variants', i, { profitPercent: e.target.value })} className="w-20" />
                  <Input aria-label="موجودی مدل" type="number" min="0" placeholder="موجودی (نامحدود)" value={v.stock ?? ''} onChange={(e) => rowSet('variants', i, { stock: e.target.value })} className="w-32" />
                  <Check label="موجود" checked={v.stock !== '' && v.stock != null ? Number(v.stock) > 0 : v.inStock !== false} disabled={v.stock !== '' && v.stock != null} onChange={(e) => rowSet('variants', i, { inStock: e.target.checked })} />
                  <Check label="قفل قیمت" checked={!!v.priceLocked} onChange={(e) => rowSet('variants', i, { priceLocked: e.target.checked })} />
                  <button type="button" className={btn.danger} aria-label="حذف مدل" onClick={() => set('variants', edit.form.variants.filter((_, j) => j !== i))}>✕</button>
                </div>))}
              <button type="button" className={btn.ghost} onClick={() => set('variants', [...edit.form.variants, { name: '', price: edit.form.price, priceUsd: edit.form.priceUsd, inStock: true, stock: '', priceLocked: false, profitPercent: null }])}>+ مدل</button>
            </fieldset>
            <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" className={btn.ghost} onClick={() => setEdit(null)}>انصراف</button><button type="submit" className={btn.primary} disabled={busy}>{busy ? 'در حال ذخیره…' : 'ذخیره'}</button></div>
          </form>
        </Modal>
      )}
      {impPrev && (
        <Modal wide title="پیش‌نمایش ورود اطلاعات" onClose={() => !impBusy && setImpPrev(null)}>
          <div className="mb-3 rounded-md bg-gold/20 p-3 text-[12px] leading-6">
            فایل «{impPrev.file}» خوانده شد و <b>هنوز هیچ داده‌ای ذخیره نشده است.</b> پس از بررسی، با «اعمال ورود» ذخیره می‌شود.
            <div className="mt-1.5 flex flex-wrap gap-4">
              <span>محصول جدید: <b>{fa(impPrev.prev.created)}</b></span>
              <span>به‌روزرسانی: <b>{fa(impPrev.prev.updated)}</b></span>
              <span className={impPrev.prev.errors.length ? 'text-primary' : ''}>ردیف با خطا: <b>{fa(impPrev.prev.errors.length)}</b></span>
            </div>
          </div>
          {impPrev.prev.errors.length > 0 && (
            <div className="mb-3 max-h-48 overflow-auto rounded-md border border-primary/30 p-3 text-[12px]">
              <p className="mb-1 font-medium text-primary">ردیف‌های نامعتبر (این ردیف‌ها ذخیره نمی‌شوند):</p>
              <ul className="list-disc ps-5">{impPrev.prev.errors.map((x, i) => <li key={i}>ردیف {fa(x.row + 1)}: {x.error}</li>)}</ul>
            </div>
          )}
          <div className="mb-3 max-h-56 overflow-auto rounded-md border border-silver p-3 text-[12px]">
            <p className="mb-1.5 font-medium">برنامهٔ هر ردیف ({fa(impPrev.prev.items.length)} ردیف):</p>
            <ul className="space-y-1">
              {impPrev.prev.items.map((x, i) => (
                <li key={i} className="flex items-center justify-between gap-2 border-b border-silver/50 pb-1">
                  <span>ردیف {fa(x.row + 1)}: {x.name}</span>
                  <Pill tone={x.action === 'create' ? 'green' : 'blue'}>{x.action === 'create' ? 'جدید' : 'به‌روزرسانی'}</Pill>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className={btn.ghost} onClick={() => setImpPrev(null)} disabled={impBusy}>انصراف</button>
            <button type="button" className={btn.primary} onClick={importApply} disabled={impBusy}>{impBusy ? 'در حال اعمال…' : 'اعمال ورود'}</button>
          </div>
        </Modal>
      )}
      {bulk && (
        <Modal wide title={`ویرایش گروهی ${fa(sel.size)} محصول`} onClose={() => !impBusy && setBulk(null)}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="دسته‌بندی" hint="خالی = تغییر نکند"><Select value={bulk.form.category} onChange={(e) => bulkSet('category', e.target.value)}><option value="">— تغییر نکند —</option>{cats.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</Select></Field>
            <Field label="برند" hint="خالی = تغییر نکند؛ برند جدید ساخته می‌شود"><Input list="brand-list-bulk" value={bulk.form.brand} onChange={(e) => bulkSet('brand', e.target.value)} placeholder="— تغییر نکند —" /><datalist id="brand-list-bulk">{brands.map((b) => <option key={b} value={b} />)}</datalist></Field>
            <Field label="وضعیت موجودی" hint="کالای چندمدلی یا دارای شمارش موجودی تغییر نمی‌کند"><Select value={bulk.form.inStock} onChange={(e) => bulkSet('inStock', e.target.value)}><option value="">— تغییر نکند —</option><option value="1">موجود</option><option value="0">ناموجود</option></Select></Field>
            <Field label="تغییر قیمت" hint="قفل‌شده‌ها رد می‌شوند؛ قیمت جدید از فرمول دلاری×نرخ×سود محاسبه می‌شود">
              <div className="flex gap-2">
                <Select value={bulk.form.priceMode} onChange={(e) => bulkSet('priceMode', e.target.value)} className="w-40"><option value="">— تغییر نکند —</option><option value="percent">درصد (±)</option><option value="fixed">مبلغ ثابت (تومان)</option></Select>
                {bulk.form.priceMode && <Input aria-label="مقدار تغییر قیمت" type="number" dir="ltr" step="any" value={bulk.form.priceValue} onChange={(e) => bulkSet('priceValue', e.target.value)} placeholder={bulk.form.priceMode === 'percent' ? 'مثلاً 10 یا -5' : 'مثلاً 2500000'} />}
              </div>
            </Field>
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" className={btn.ghost} onClick={() => setBulk(null)} disabled={impBusy}>انصراف</button>
            <button type="button" className={btn.dark} onClick={bulkPreview} disabled={impBusy}>{impBusy ? 'در حال سنجش…' : 'پیش‌نمایش'}</button>
            <button type="button" className={btn.primary} onClick={bulkApply} disabled={impBusy || !bulk.prev}>{impBusy ? 'در حال اعمال…' : 'اعمال تغییرات'}</button>
          </div>
          {bulk.prev && (
            <div className="mt-3 rounded-md bg-gold/20 p-3 text-[12px] leading-6">
              <p className="mb-1"><b>پیش‌نمایش — هنوز چیزی ذخیره نشده است.</b></p>
              <div className="flex flex-wrap gap-4">
                <span>یافت شده: <b>{fa(bulk.prev.found)}</b></span>
                <span>تغییر: <b>{fa(bulk.prev.changed)}</b></span>
                <span>بدون تغییر: <b>{fa(bulk.prev.unchanged)}</b></span>
                <span>پیدا نشد: <b>{fa(bulk.prev.notFound)}</b></span>
                {bulk.prev.priceChanged > 0 && <span>قیمت عوض می‌شود: <b>{fa(bulk.prev.priceChanged)}</b></span>}
                {bulk.prev.lockedSkipped > 0 && <span className="text-gold">قفل‌شده رد شد: <b>{fa(bulk.prev.lockedSkipped)}</b></span>}
              </div>
              <ul className="mt-1.5 max-h-44 list-disc overflow-auto ps-5">
                {bulk.prev.items.filter((x) => x.action === 'not_found' || x.notes.length || x.priceBefore != null).slice(0, 40).map((x, i) => (
                  <li key={i}>
                    {x.action === 'not_found' ? <>شناسه {fa(x.id)} پیدا نشد.</> : <>
                      {x.name}
                      {x.priceBefore != null && <>: قیمت {fa(x.priceBefore)} → <b>{fa(x.priceAfter)}</b> تومان</>}
                      {x.notes.includes('locked') && <span className="text-gold"> (قفل قیمت دستی — تغییر نمی‌کند)</span>}
                      {x.notes.includes('variant_locked') && <span className="text-gold"> (برخی مدل‌ها قفل است)</span>}
                      {x.notes.includes('has_variants') && <> (کالای چندمدلی — وضعیت موجودی از مدل‌ها خوانده می‌شود)</>}
                      {x.notes.includes('tracked_stock') && <> (دارای شمارش موجودی — وضعیت تغییر نمی‌کند)</>}
                    </>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Modal>
      )}
    </section>
  )
}
