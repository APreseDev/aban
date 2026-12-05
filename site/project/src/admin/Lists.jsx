import { Fragment, useCallback, useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { btn, fa, faDate, Table, Pill } from './kit.jsx'
import { toCsv, download } from './csv.js'
import { can, statusOptions, ROLE_NAMES } from './perms.js'

export const statusFa = { pending: 'در انتظار تأیید', confirmed: 'تأیید شده', shipped: 'ارسال شده', delivered: 'تحویل شده', cancelled: 'لغو شده' }
const tone = { pending: 'gold', confirmed: 'blue', shipped: 'blue', delivered: 'green', cancelled: 'red' }

function useList(path, token, toast) {
  const [items, setItems] = useState(null)
  const load = useCallback(async () => { try { setItems(await api(path, { token })) } catch (e) { toast(e.message, true); setItems([]) } }, [path, token, toast])
  useEffect(() => { load() }, [load])
  return [items, load]
}
const Head = ({ id, children }) => <h1 id={id} className="mb-4 text-[20px] font-semibold">{children}</h1>
const Loading = () => <p role="status" className="text-muted">در حال بارگذاری…</p>

const payFa = { cash: 'نقدی', online: 'آنلاین', installment: 'اقساطی' }
const payStFa = { pending: 'در انتظار پرداخت', paid: 'پرداخت‌شده', failed: 'ناموفق' }
const shipFa = { post: 'ارسال به نشانی', tipax: 'تیپاکس', barbari: 'باربری', pickup: 'تحویل حضوری' }
const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

// فاکتور چاپی در پنجرهٔ جدا (چاپ فقط خود فاکتور را می‌گیرد)
function printInvoice(o) {
  const w = window.open('', '_blank', 'width=800,height=900')
  if (!w) return
  const rows = o.items.map((i) => `<tr><td>${esc(i.name)}</td><td>${fa(i.qty)}</td><td>${fa(i.price)}</td><td>${fa(i.price * i.qty)}</td></tr>`).join('')
  w.document.write(`<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>فاکتور ${esc(o.code)}</title><style>
    body{font-family:Tahoma,Vazirmatn,sans-serif;font-size:13px;padding:24px;color:#111}h1{font-size:18px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin:12px 0}
    th,td{border:1px solid #bbb;padding:6px 8px;text-align:right}th{background:#f3f3f3}.m{color:#555}.t{font-weight:700;font-size:15px}dl{margin:0}dt{display:inline;color:#555}dd{display:inline;margin:0 4px 0 14px}</style></head><body>
    <h1>فاکتور سفارش ${esc(o.code)}</h1><p class="m">تاریخ: ${esc(faDate(o.createdAt))} — وضعیت: ${esc(statusFa[o.status] || o.status)}</p>
    <p><b>تحویل‌گیرنده:</b> ${esc(o.name)} — ${esc(o.phone)}</p><p><b>نشانی:</b> ${esc([o.province, o.city, o.address].filter(Boolean).join('، '))}${o.postal ? ` — کد پستی: ${esc(o.postal)}` : ''}</p>
    <p><b>روش ارسال:</b> ${esc(shipFa[o.shipMethod] || '')} — <b>روش پرداخت:</b> ${esc(payFa[o.payment] || '')}</p>${o.note ? `<p><b>توضیحات:</b> ${esc(o.note)}</p>` : ''}
    <table><thead><tr><th>کالا</th><th>تعداد</th><th>قیمت واحد (تومان)</th><th>مبلغ (تومان)</th></tr></thead><tbody>${rows}</tbody></table>
    <p>جمع کالاها: ${fa(o.subtotal)} تومان</p>${o.discount ? `<p>تخفیف${o.coupon ? ` (${esc(o.coupon)})` : ''}: ${fa(o.discount)} تومان</p>` : ''}<p>هزینه ارسال: ${o.shipping ? fa(o.shipping) + ' تومان' : 'رایگان / طبق توافق'}</p>
    <p class="t">مبلغ نهایی: ${fa(o.total)} تومان</p><script>onload=()=>print()</script></body></html>`)
  w.document.close()
}

// برچسب ارسال مرسوله (کارت ۴.۵) در پنجرهٔ جدا؛ اندازهٔ برگهٔ استاندارد ۸×۱۲ سانتی.
// تلفن/نشانی دقیقاً همان چیزی است که سرور در اختیار این نقش گذاشته (نقش‌های بدون PII ماسک‌شده/خالی می‌بینند).
function printLabel(o) {
  const w = window.open('', '_blank', 'width=560,height=800')
  if (!w) return
  const items = o.items.map((i) => `${esc(i.name)} ×${fa(i.qty)}`).join(' — ')
  const payable = o.paymentStatus === 'paid' ? 0 : o.total
  w.document.write(`<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>برچسب ${esc(o.code)}</title><style>
    @page{size:8cm 12cm;margin:3mm}body{font-family:Tahoma,Vazirmatn,sans-serif;font-size:11px;color:#111;margin:0;padding:2mm;box-sizing:border-box}
    .hd{display:flex;justify-content:space-between;align-items:center;border-bottom:1.5px solid #111;padding-bottom:2px;margin-bottom:4px}
    .b{font-size:15px;font-weight:700}.code{font-size:22px;font-weight:700;letter-spacing:1px;text-align:center;border:1.5px solid #111;padding:4px;margin:5px 0}
    p{margin:2px 0;line-height:1.5}.m{color:#555}.big{font-size:13px;font-weight:700}.itm{border-top:1px dashed #999;margin-top:4px;padding-top:3px}</style></head><body>
    <div class="hd"><span class="b">آبان — برچسب ارسال</span><span>${esc(shipFa[o.shipMethod] || '')}</span></div>
    <div class="code">${esc(o.code)}</div>
    <p class="m">ثبت: ${esc(faDate(o.createdAt))} — وضعیت: ${esc(statusFa[o.status] || o.status)}</p>
    <p class="big">تحویل‌گیرنده: ${esc(o.name)}</p><p>تلفن: <span dir="ltr">${esc(o.phone || '—')}</span></p>
    <p><b>نشانی:</b> ${esc([o.province, o.city, o.address].filter(Boolean).join('، ') || '—')}${o.postal ? ` — کد پستی: <span dir="ltr">${esc(o.postal)}</span>` : ''}</p>
    <p class="big">مبلغ قابل وصول: ${payable ? `${fa(payable)} تومان` : 'پیش‌پرداخت شده'}</p>
    ${o.note ? `<p><b>توضیح:</b> ${esc(o.note)}</p>` : ''}
    <p class="itm">${fa(o.items.length)} قلم / ${fa(o.items.reduce((s, i) => s + i.qty, 0))} عدد: ${items}</p>
    <script>onload=()=>print()</script></body></html>`)
  w.document.close()
}

export function Orders({ token, toast, onChanged, perms = [], staffRole = null }) {
  const [st, setSt] = useState('')
  const [q, setQ] = useState('')
  const [items, load] = useList(`/api/admin/orders?limit=1000${st ? `&status=${st}` : ''}`, token, toast)
  const [open, setOpen] = useState(null)
  const [trk, setTrk] = useState({}) // کارت ۴.۸ — مقدارِ در حال تایپِ کد رهگیری، به‌ازای هر سفارش
  const change = async (o, status) => {
    try { await api(`/api/admin/orders/${o.id}`, { method: 'PATCH', token, body: { status } }); toast('وضعیت سفارش تغییر کرد.'); await load(); onChanged?.() } catch (x) { toast(x.message, true); await load() }
  }
  const saveTrack = async (o, code) => {
    try { await api(`/api/admin/orders/${o.id}`, { method: 'PATCH', token, body: { trackingCode: code } }); toast('کد رهگیری مرسوله ثبت شد.'); await load(); onChanged?.() } catch (x) { toast(x.message, true); await load() }
  }
  const setPay = async (o, paymentStatus) => {
    const ref = paymentStatus === 'paid' ? (window.prompt('شمارهٔ پیگیری/رسید پرداخت (اختیاری):', o.paymentRef || '') ?? null) : ''
    if (ref === null) { await load(); return }
    try { await api(`/api/admin/orders/${o.id}/payment`, { method: 'PATCH', token, body: { paymentStatus, ref } }); toast('وضعیت پرداخت ثبت شد.'); await load() } catch (x) { toast(x.message, true); await load() }
  }
  const t = q.trim().toLowerCase()
  const shown = (items || []).filter((o) => !t || `${o.code} ${o.name} ${o.phone} ${o.city}`.toLowerCase().includes(t))
  const exportCsv = () => download('orders.csv', toCsv([
    ['کد', 'تاریخ', 'نام', 'موبایل', 'استان', 'شهر', 'نشانی', 'کد پستی', 'روش ارسال', 'کد رهگیری', 'روش پرداخت', 'جمع کالاها', 'تخفیف', 'کد تخفیف', 'هزینه ارسال', 'مبلغ نهایی', 'وضعیت', 'وضعیت پرداخت', 'اقلام'],
    ...shown.map((o) => [o.code, faDate(o.createdAt), o.name, o.phone, o.province, o.city, o.address, o.postal, shipFa[o.shipMethod], o.trackingCode || '', payFa[o.payment], o.subtotal, o.discount, o.coupon, o.shipping, o.total, statusFa[o.status], payStFa[o.paymentStatus], o.items.map((i) => `${i.name} ×${i.qty}`).join(' | ')]),
  ]))
  return (
    <section aria-labelledby="o-h">
      <div className="flex flex-wrap items-center justify-between gap-2"><Head id="o-h">سفارش‌ها</Head>
        <div className="mb-4 flex flex-wrap gap-2">
          <input aria-label="جست‌وجوی سفارش" placeholder="کد، نام یا موبایل…" value={q} onChange={(e) => setQ(e.target.value)} className="h-9 w-44 rounded-md border border-silver bg-white px-2.5 text-[13px]" />
          <select aria-label="فیلتر وضعیت" value={st} onChange={(e) => setSt(e.target.value)} className="h-9 rounded-md border border-silver bg-white px-2 text-[13px]">
            <option value="">همه وضعیت‌ها</option>{Object.entries(statusFa).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <button type="button" className={`${btn.ghost} h-9`} onClick={exportCsv} disabled={!shown.length}>خروجی CSV</button>
        </div></div>
      {items === null ? <Loading /> : (
        <Table head={['کد', 'مشتری', 'شهر', 'مبلغ (تومان)', 'تاریخ', 'وضعیت', 'جزئیات']} empty={!shown.length}>
          {shown.map((o) => (<Fragment key={o.id}>
            <tr>
              <td dir="ltr" className="text-start font-medium">{o.code}</td><td>{o.name}<div dir="ltr" className="text-start text-[11px] text-subtle">{o.phone}</div></td><td>{o.city}</td><td>{fa(o.total)}</td><td>{faDate(o.createdAt)}</td>
              <td><select aria-label={`وضعیت سفارش ${o.code}`} value={o.status} onChange={(e) => change(o, e.target.value)} className="h-8 rounded-md border border-silver bg-white px-1.5 text-[12px]">{statusOptions(staffRole, o).map((k) => <option key={k} value={k}>{statusFa[k]}</option>)}</select></td>
              <td><button type="button" className={btn.ghost} aria-expanded={open === o.id} onClick={() => setOpen(open === o.id ? null : o.id)}>{open === o.id ? 'بستن' : 'مشاهده'}</button></td>
            </tr>
            {open === o.id && <tr className="bg-snow"><td colSpan={7}>
              <p className="mb-1 text-[12px]"><b>نشانی:</b> {[o.province, o.city, o.address].filter(Boolean).join('، ')}{o.postal && <> — <b>کد پستی:</b> <span dir="ltr">{o.postal}</span></>}{o.note && <> — <b>توضیح:</b> {o.note}</>}</p>
              <p className="mb-1 text-[12px]"><b>ارسال:</b> {shipFa[o.shipMethod]} — <b>پرداخت:</b> {payFa[o.payment]}{o.installmentMonths ? ` (${fa(o.installmentMonths)} ماهه)` : ''} — <b>جمع کالاها:</b> {fa(o.subtotal)}{o.discount > 0 && <> — <b>تخفیف:</b> {fa(o.discount)}{o.coupon && ` (${o.coupon})`}</>} — <b>هزینه ارسال:</b> {fa(o.shipping)}</p>
              <p className="mb-1 flex flex-wrap items-center gap-2 text-[12px]"><b>وضعیت پرداخت:</b> {can(perms, 'payment.record')
                ? <select aria-label={`وضعیت پرداخت ${o.code}`} value={o.paymentStatus || 'pending'} onChange={(e) => setPay(o, e.target.value)} className="h-8 rounded-md border border-silver bg-white px-1.5">{Object.entries(payStFa).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                : <span>{payStFa[o.paymentStatus] || payStFa.pending}</span>}{o.paymentRef && <span dir="ltr">{o.paymentRef}</span>}{(o.invoiceCompany || o.invoiceEcoCode) && <span>— <b>خریدار حقوقی:</b> {o.invoiceCompany} {o.invoiceEcoCode && <span dir="ltr">({o.invoiceEcoCode})</span>}</span>}</p>
              <ul className="text-[12px]">{o.items.map((i, k) => <li key={k}>{i.name} × {fa(i.qty)} — {fa(i.price)} تومان</li>)}</ul>
              {can(perms, 'order.status') && (
                <p className="mb-1 mt-2 flex flex-wrap items-center gap-2 text-[12px]">
                  <b>کد رهگیری مرسوله:</b>
                  <input dir="ltr" aria-label={`کد رهگیری ${o.code}`} value={trk[o.id] ?? o.trackingCode ?? ''} onChange={(e) => setTrk({ ...trk, [o.id]: e.target.value })} placeholder="مثلاً PG123456789IR" className="h-8 w-48 rounded-md border border-silver bg-white px-1.5 text-[12px]" />
                  <button type="button" className={btn.ghost} onClick={() => saveTrack(o, (trk[o.id] ?? o.trackingCode ?? '').trim())}>ثبت کد رهگیری</button>
                  <span className="text-subtle">فقط برای سفارشِ ارسال‌شده؛ خالی = حذف کد.</span>
                  {o.shippedAt && <span>ارسال: {faDate(o.shippedAt)}</span>}
                </p>
              )}
              <button type="button" className={`${btn.ghost} mt-2`} onClick={() => printInvoice(o)}>چاپ فاکتور</button>
              <button type="button" className={`${btn.ghost} mt-2 mr-2`} onClick={() => printLabel(o)}>چاپ برچسب ارسال</button>
            </td></tr>}
          </Fragment>))}
        </Table>)}
    </section>
  )
}

export function Messages({ token, toast, onChanged, perms = [] }) {
  const [items, load] = useList('/api/admin/messages', token, toast)
  const mark = async (m) => { try { await api(`/api/admin/messages/${m.id}`, { method: 'PATCH', token, body: { handled: !m.handled } }); await load(); onChanged?.() } catch (x) { toast(x.message, true) } }
  return (
    <section aria-labelledby="m-h"><Head id="m-h">پیام‌های تماس</Head>
      {items === null ? <Loading /> : (
        <Table head={['فرستنده', 'پیام', 'تاریخ', 'وضعیت', 'عملیات']} empty={!items.length}>
          {items.map((m) => (<tr key={m.id}>
            <td>{m.name}<div dir="ltr" className="text-start text-[11px] text-subtle">{m.phone}</div></td><td className="max-w-[340px]">{m.message}</td><td>{faDate(m.created_at)}</td>
            <td><Pill tone={m.handled ? 'green' : 'gold'}>{m.handled ? 'رسیدگی شد' : 'جدید'}</Pill></td>
            <td>{can(perms, 'message.handle') && <button type="button" className={btn.ghost} onClick={() => mark(m)}>{m.handled ? 'بازگردانی' : 'رسیدگی شد'}</button>}</td></tr>))}
        </Table>)}
    </section>
  )
}

export function Reviews({ token, toast, onChanged, perms = [] }) {
  const [items, load] = useList('/api/admin/reviews', token, toast)
  const approve = async (r) => { try { await api(`/api/admin/reviews/${r.id}`, { method: 'PATCH', token, body: { approved: !r.approved } }); await load(); onChanged?.() } catch (x) { toast(x.message, true) } }
  const del = async (r) => { if (!window.confirm('نظر حذف شود؟')) return; try { await api(`/api/admin/reviews/${r.id}`, { method: 'DELETE', token }); await load(); onChanged?.() } catch (x) { toast(x.message, true) } }
  return (
    <section aria-labelledby="r-h"><Head id="r-h">نظرات</Head>
      {items === null ? <Loading /> : (
        <Table head={['محصول', 'کاربر', 'امتیاز', 'نظر', 'وضعیت', 'عملیات']} empty={!items.length}>
          {items.map((r) => (<tr key={r.id}>
            <td className="max-w-[200px]">{r.product}</td><td>{r.user}</td><td aria-label={`${r.rating} از ۵`}>{'★'.repeat(r.rating)}<span className="text-silver">{'★'.repeat(5 - r.rating)}</span></td><td className="max-w-[300px]">{r.body}</td>
            <td><Pill tone={r.approved ? 'green' : 'gold'}>{r.approved ? 'تأیید شده' : 'در انتظار'}</Pill></td>
            <td><div className="flex gap-1.5">{can(perms, 'review.moderate') && <button type="button" className={btn.ghost} onClick={() => approve(r)}>{r.approved ? 'لغو تأیید' : 'تأیید'}</button>}{can(perms, 'review.moderate') && <button type="button" className={btn.danger} onClick={() => del(r)}>حذف</button>}</div></td></tr>))}
        </Table>)}
    </section>
  )
}

export function Users({ token, toast, perms = [] }) {
  const [items, reload] = useList('/api/admin/users', token, toast)
  const [pw, setPw] = useState(null)
  // مدیریت دسترسی (تکمیل ۴.۴): انتخاب نقش فقط برای دارندهٔ user.role؛ اعمال نهایی سمت سرور است.
  const setRole = async (u) => {
    const isAdm = u.role === 'admin'
    const target = window.prompt(
      `نقش جدید «${u.name}» را وارد کنید.\nبرای مدیر: یکی از ${Object.keys(ROLE_NAMES).join('، ')}\nبرای مشتریِ عادی: customer`,
      isAdm ? (u.staffRole || 'super_admin') : 'customer')
    if (target == null) return
    const staffRole = target === 'customer' ? null : target
    if (!window.confirm(`نقش «${u.name}» به «${staffRole || 'مشتری'}» تغییر کند؟`)) return
    try { await api(`/api/admin/users/${u.id}/role`, { method: 'PATCH', token, body: { role: staffRole ? 'admin' : 'customer', staffRole } }); toast('نقش به‌روز شد.'); reload() } catch (x) { toast(x.message, true) }
  }
  const reset = async (u) => {
    if (!window.confirm(`رمز «${u.name}» بازنشانی شود؟ رمز فعلی و ورودهای قبلی او باطل می‌شود.`)) return
    try { const r = await api(`/api/admin/users/${u.id}/reset-password`, { method: 'POST', token }); setPw({ name: u.name, phone: u.phone, password: r.password }) } catch (x) { toast(x.message, true) }
  }
  return (
    <section aria-labelledby="u-h"><Head id="u-h">کاربران</Head>
      {pw && <div role="status" className="mb-3 rounded-md bg-gold/25 p-3 text-[13px]">رمز موقت <b>{pw.name}</b> (<span dir="ltr">{pw.phone}</span>): <code dir="ltr" className="rounded bg-white px-2 py-0.5 font-bold">{pw.password}</code> — فقط همین یک‌بار نمایش داده می‌شود؛ آن را به کاربر بدهید تا بعد از ورود تغییر دهد.</div>}
      {items === null ? <Loading /> : (
        <Table head={['نام', 'موبایل', 'نقش', 'سفارش‌ها', 'عضویت', 'عملیات']} empty={!items.length}>
          {items.map((u) => (<tr key={u.id}><td>{u.name}</td><td dir="ltr" className="text-start">{u.phone}</td><td>
            {u.role ? <Pill tone={u.role === 'admin' ? 'blue' : 'gray'}>{u.role === 'admin' ? (u.staffRole ? `مدیر — ${ROLE_NAMES[u.staffRole] || u.staffRole}` : 'مدیر') : 'مشتری'}</Pill> : '—'}</td><td>{u.orders != null ? fa(u.orders) : '—'}</td><td>{u.createdAt ? faDate(u.createdAt) : '—'}</td>
            <td className="whitespace-nowrap">{can(perms, 'user.reset') && <button type="button" className={btn.ghost} onClick={() => reset(u)}>بازنشانی رمز</button>}{can(perms, 'user.role') && <button type="button" className={btn.ghost} onClick={() => setRole(u)}>تغییر نقش</button>}</td></tr>))}
        </Table>)}
    </section>
  )
}
