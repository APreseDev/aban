import { useCallback, useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { btn, faDate, Table, Pill, Input, Select } from './kit.jsx'

// کارت ۴.۵ — «ثبت تغییرات»: گزارش قابل جست‌وجوی «چه کسی / چه چیزی / چه زمانی».
// ردیف‌ها از audit_log می‌آیند که فقط خلاصهٔ کوتاه و بدون PII دارد (بدنهٔ درخواست ذخیره نشده است).
// خواندن این صفحه سمت سرور هم فقط برای مدیر کل مجاز است (audit.read).
const ENTITIES = [
  ['', 'همه'], ['order', 'سفارش'], ['product', 'محصول'], ['user', 'کاربر'], ['coupon', 'کد تخفیف'],
  ['settings', 'تنظیمات'], ['banner', 'بنر'], ['slide', 'اسلاید'], ['message', 'پیام مشتری'], ['review', 'نظر'],
  ['notification', 'اعلان'], ['rate', 'نرخ ارز'], ['return', 'مرجوعی'], ['partner', 'همکاری'], ['question', 'سؤال'],
]
const METHOD_FA = { POST: 'ثبت', PUT: 'ویرایش', PATCH: 'ویرایش', DELETE: 'حذف' }
const Loading = () => <p role="status" className="text-muted">در حال بارگذاری…</p>

export default function Audit({ token, toast }) {
  const [q, setQ] = useState('')
  const [entity, setEntity] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [rows, setRows] = useState(null)
  const load = useCallback(async (qs) => {
    setRows(null)
    try { setRows(await api(`/api/admin/audit?${qs}`, { token })) } catch (x) { toast(x.message, true); setRows([]) }
  }, [token, toast])
  useEffect(() => { load(new URLSearchParams().toString()) }, [load])
  const search = (e) => {
    e.preventDefault()
    const p = new URLSearchParams()
    if (q.trim()) p.set('q', q.trim())
    if (entity) p.set('entity', entity)
    if (from) p.set('from', from)
    if (to) p.set('to', to)
    load(p.toString())
  }
  return (
    <section aria-labelledby="a-h">
      <h1 id="a-h" className="mb-4 text-[20px] font-semibold">تاریخچه تغییرات</h1>
      <p className="mb-3 max-w-3xl text-[12px] leading-6 text-muted">هر ایجاد/ویرایش/حذف موفقِ مدیریتی اینجا با نام فاعل، زمان و شرح کوتاه ثبت می‌شود. برای حفظ حریم خصوصی، بدنهٔ درخواست‌ها و اطلاعات مشتری (تلفن/نشانی) ذخیره نمی‌شود؛ درخواست‌های ردشده هم ثبت نمی‌شوند چون تغییری رخ نداده است. حداکثر ۳۰۰ ردیف آخر نمایش داده می‌شود؛ برای محدودکردن، فیلتر استفاده کنید.</p>
      <form onSubmit={search} className="mb-4 grid gap-3 rounded-lg bg-white p-4 shadow-raised sm:grid-cols-2 lg:grid-cols-5" noValidate>
        <label className="text-[13px]">جست‌وجو در شرح/مسیر/فاعل
          <Input className="mt-1" value={q} onChange={(e) => setQ(e.target.value)} placeholder="مثلاً کد سفارش یا نام کاربر" />
        </label>
        <label className="text-[13px]">نوع
          <Select className="mt-1" value={entity} onChange={(e) => setEntity(e.target.value)}>
            {ENTITIES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
          </Select>
        </label>
        <label className="text-[13px]">از تاریخ
          <Input type="date" className="mt-1" dir="ltr" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="text-[13px]">تا تاریخ
          <Input type="date" className="mt-1" dir="ltr" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <button type="submit" className={`${btn.primary} mt-1 h-fit`}>جست‌وجو</button>
      </form>
      {rows === null ? <Loading /> : (
        <Table head={['زمان', 'فاعل', 'عمل', 'شرح', 'مسیر']} empty={!rows.length}>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="whitespace-nowrap">{faDate(r.createdAt)}</td>
              <td>{r.actor}</td>
              <td><Pill tone={r.method === 'DELETE' ? 'red' : r.method === 'POST' ? 'green' : 'blue'}>{METHOD_FA[r.method] || r.method}</Pill> <span className="text-muted">{r.entity}{r.entityId ? ` #${r.entityId}` : ''}</span></td>
              <td>{r.summary}</td>
              <td dir="ltr" className="text-start text-[12px] text-muted">{r.method} {r.path}</td>
            </tr>
          ))}
        </Table>
      )}
      {rows?.length === 300 && <p className="mt-2 text-[12px] text-muted">۳۰۰ ردیف آخر نمایش داده شد؛ برای دیدن موارد بیشتر، فیلترها را تنگ‌تر کنید.</p>}
    </section>
  )
}
