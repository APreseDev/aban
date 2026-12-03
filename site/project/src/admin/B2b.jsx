import { Fragment, useCallback, useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { btn, fa, Table, Pill, Input, Select, Textarea } from './kit.jsx'
import { SEGMENTS } from '../utils/partner.js'

function useList(path, token, toast) {
  const [items, setItems] = useState(null)
  const load = useCallback(async () => { try { setItems(await api(path, { token, fresh: true })) } catch (e) { toast(e.message, true); setItems([]) } }, [path, token, toast])
  useEffect(() => { load() }, [load])
  return [items, load]
}
const Head = ({ id, children, filter }) => <div className="flex flex-wrap items-center justify-between gap-2"><h1 id={id} className="mb-4 text-[20px] font-semibold">{children}</h1>{filter}</div>
const Loading = () => <p role="status" className="text-muted">در حال بارگذاری…</p>
const Filter = ({ value, onChange, map }) => <select aria-label="فیلتر وضعیت" value={value} onChange={(e) => onChange(e.target.value)} className="mb-4 h-9 rounded-md border border-silver bg-white px-2 text-[13px]"><option value="">همه</option>{Object.entries(map).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
const patcher = (token, toast, load, onChanged) => async (path, body, msg = 'ذخیره شد.') => { try { await api(path, { method: 'PATCH', token, body }); toast(msg); await load(); onChanged?.() } catch (x) { toast(x.message, true) } }

const P_FA = { pending: 'در انتظار', approved: 'تأیید شده', rejected: 'رد شده' }
const P_TONE = { pending: 'gold', approved: 'green', rejected: 'red' }
export function Partners({ token, toast, onChanged }) {
  const [st, setSt] = useState('pending')
  const [items, load] = useList(`/api/admin/partners${st ? `?status=${st}` : ''}`, token, toast)
  const [note, setNote] = useState({})
  const act = patcher(token, toast, load, onChanged)
  const revoke = async (a) => { if (!window.confirm('همکاری این کاربر لغو و به مشتری عادی برگردانده شود؟')) return; try { await api(`/api/admin/partners/user/${a.userId}/revoke`, { method: 'POST', token }); toast('همکاری لغو شد.'); await load() } catch (x) { toast(x.message, true) } }
  return (
    <section aria-labelledby="pt-h">
      <Head id="pt-h" filter={<Filter value={st} onChange={setSt} map={P_FA} />}>همکاران و قیمت ویژه</Head>
      {items === null ? <Loading /> : (
        <Table head={['کاربر', 'نوع', 'شرکت / شهر', 'وضعیت', 'اقدام']} empty={!items.length}>
          {items.map((a) => (<Fragment key={a.id}>
            <tr>
              <td>{a.userName}<div dir="ltr" className="text-start text-[11px] text-subtle">{a.userPhone}</div></td><td>{SEGMENTS[a.segment]}</td>
              <td>{a.company}<div className="text-[11px] text-subtle">{a.city}{a.economicCode ? ` — ${a.economicCode}` : ''}</div></td><td><Pill tone={P_TONE[a.status]}>{P_FA[a.status]}</Pill></td>
              <td><div className="flex flex-wrap gap-1">{a.status === 'pending' && <><button type="button" className={btn.primary} onClick={() => act(`/api/admin/partners/${a.id}`, { status: 'approved', adminNote: note[a.id] || '' }, 'تأیید شد.')}>تأیید</button><button type="button" className={btn.ghost} onClick={() => act(`/api/admin/partners/${a.id}`, { status: 'rejected', adminNote: note[a.id] || '' }, 'رد شد.')}>رد</button></>}{a.status === 'approved' && <button type="button" className={btn.ghost} onClick={() => revoke(a)}>لغو همکاری</button>}</div></td>
            </tr>
            {a.status === 'pending' && <tr className="bg-snow"><td colSpan={5} className="text-[12px]">{a.note && <p className="mb-1">توضیح متقاضی: {a.note}</p>}<Input aria-label={`یادداشت ${a.id}`} placeholder="یادداشت (در پیامک رد نمایش داده می‌شود)" onChange={(e) => setNote({ ...note, [a.id]: e.target.value })} /></td></tr>}
          </Fragment>))}
        </Table>)}
    </section>
  )
}

const R_FA = { new: 'جدید', quoted: 'قیمت داده شد', closed: 'بسته', cancelled: 'لغو' }
export function Rfqs({ token, toast, onChanged }) {
  const [st, setSt] = useState('')
  const [items, load] = useList(`/api/admin/rfqs${st ? `?status=${st}` : ''}`, token, toast)
  const [d, setD] = useState({})
  const act = patcher(token, toast, load, onChanged)
  const val = (r, k, def) => d[r.id]?.[k] ?? def
  const upd = (r, k, v) => setD({ ...d, [r.id]: { ...d[r.id], [k]: v } })
  return (
    <section aria-labelledby="rq-h">
      <Head id="rq-h" filter={<Filter value={st} onChange={setSt} map={R_FA} />}>درخواست‌های قیمت</Head>
      {items === null ? <Loading /> : (
        <Table head={['کد', 'مشتری', 'پروژه', 'وضعیت', 'مبلغ']} empty={!items.length}>
          {items.map((r) => (<Fragment key={r.id}>
            <tr><td dir="ltr" className="text-start font-medium">{r.code}</td><td>{r.name}<div dir="ltr" className="text-start text-[11px] text-subtle">{r.phone}</div></td><td>{r.project}<div className="text-[11px] text-subtle">{r.company} {r.city}</div></td><td><Pill tone={r.status === 'quoted' ? 'green' : r.status === 'new' ? 'gold' : 'gray'}>{R_FA[r.status]}</Pill></td><td>{r.quoteTotal != null ? fa(r.quoteTotal) : '—'}</td></tr>
            <tr className="bg-snow"><td colSpan={5} className="space-y-2 text-[12px]">
              <ul className="list-disc ps-5">{r.items.map((i, k) => <li key={k}>{i.name} × {fa(i.qty)} {i.unit}{i.sku ? ` (${i.sku})` : ''}</li>)}</ul>
              {r.details && <p>توضیحات: {r.details}</p>}
              <div className="grid gap-2 sm:grid-cols-4">
                <Input aria-label={`مبلغ ${r.code}`} type="number" min="0" placeholder="مبلغ کل (تومان)" value={val(r, 'quoteTotal', r.quoteTotal ?? '')} onChange={(e) => upd(r, 'quoteTotal', e.target.value)} />
                <Input aria-label={`اعتبار ${r.code}`} type="date" value={val(r, 'quoteValidUntil', r.quoteValidUntil ?? '')} onChange={(e) => upd(r, 'quoteValidUntil', e.target.value)} />
                <Select aria-label={`وضعیت ${r.code}`} value={val(r, 'status', r.status)} onChange={(e) => upd(r, 'status', e.target.value)}>{Object.entries(R_FA).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
                <button type="button" className={btn.primary} onClick={() => act(`/api/admin/rfqs/${r.id}`, { status: val(r, 'status', r.status), quoteTotal: val(r, 'quoteTotal', r.quoteTotal ?? '') === '' ? null : Number(val(r, 'quoteTotal', r.quoteTotal)), quoteValidUntil: val(r, 'quoteValidUntil', r.quoteValidUntil ?? '') || null, quoteNote: val(r, 'quoteNote', r.quoteNote) })}>ذخیره</button>
              </div>
              <Textarea aria-label={`توضیح قیمت ${r.code}`} rows={2} placeholder="توضیح برای مشتری (شرایط پرداخت، ارسال…)" value={val(r, 'quoteNote', r.quoteNote)} onChange={(e) => upd(r, 'quoteNote', e.target.value)} />
            </td></tr>
          </Fragment>))}
        </Table>)}
    </section>
  )
}

const W_FA = { pending: 'در انتظار', approved: 'فعال', rejected: 'رد شده', void: 'باطل' }
export function Warranties({ token, toast, onChanged }) {
  const [st, setSt] = useState('pending')
  const [items, load] = useList(`/api/admin/warranties${st ? `?status=${st}` : ''}`, token, toast)
  const act = patcher(token, toast, load, onChanged)
  return (
    <section aria-labelledby="wr-h">
      <Head id="wr-h" filter={<Filter value={st} onChange={setSt} map={W_FA} />}>گارانتی‌ها</Head>
      {items === null ? <Loading /> : (
        <Table head={['کد', 'دستگاه / سریال', 'مشتری', 'خرید → پایان', 'وضعیت', 'اقدام']} empty={!items.length}>
          {items.map((w) => (
            <tr key={w.id}><td dir="ltr" className="text-start font-medium">{w.code}</td><td>{w.productName}<div dir="ltr" className="text-start text-[11px] text-subtle">{w.serial}</div></td><td>{w.name}<div dir="ltr" className="text-start text-[11px] text-subtle">{w.phone}</div></td><td className="text-[12px]">{w.purchaseDate} → {w.expiresOn}{w.expired && <span className="text-primary"> (منقضی)</span>}</td><td><Pill tone={w.status === 'approved' ? 'green' : w.status === 'pending' ? 'gold' : 'red'}>{W_FA[w.status]}</Pill></td>
              <td><div className="flex flex-wrap gap-1">{['approved', 'rejected', 'void'].filter((x) => x !== w.status).map((x) => <button key={x} type="button" className={btn.ghost} onClick={() => act(`/api/admin/warranties/${w.id}`, { status: x })}>{W_FA[x]}</button>)}</div></td></tr>))}
        </Table>)}
    </section>
  )
}

const S_FA = { new: 'جدید', scheduled: 'زمان‌بندی شد', done: 'انجام شد', cancelled: 'لغو' }
export function Services({ token, toast, onChanged }) {
  const [st, setSt] = useState('')
  const [items, load] = useList(`/api/admin/services${st ? `?status=${st}` : ''}`, token, toast)
  const [d, setD] = useState({})
  const act = patcher(token, toast, load, onChanged)
  const upd = (r, k, v) => setD({ ...d, [r.id]: { ...d[r.id], [k]: v } })
  return (
    <section aria-labelledby="sv-h">
      <Head id="sv-h" filter={<Filter value={st} onChange={setSt} map={S_FA} />}>درخواست‌های نصب و تعمیر</Head>
      {items === null ? <Loading /> : (
        <Table head={['کد', 'مشتری', 'خدمت / دستگاه', 'وضعیت']} empty={!items.length}>
          {items.map((r) => (<Fragment key={r.id}>
            <tr><td dir="ltr" className="text-start font-medium">{r.code}</td><td>{r.name}<div dir="ltr" className="text-start text-[11px] text-subtle">{r.phone}</div></td><td>{r.kindText} — {r.device}<div className="text-[11px] text-subtle">{r.city}، {r.address}</div></td><td><Pill tone={r.status === 'done' ? 'green' : r.status === 'new' ? 'gold' : 'gray'}>{S_FA[r.status]}</Pill></td></tr>
            <tr className="bg-snow"><td colSpan={4} className="space-y-2 text-[12px]">
              {r.description && <p>شرح: {r.description}</p>}{r.preferredDate && <p>تاریخ مناسب مشتری: {r.preferredDate}</p>}{r.warrantyCode && <p>گارانتی: <span dir="ltr">{r.warrantyCode}</span></p>}
              <div className="grid gap-2 sm:grid-cols-4">
                <Select aria-label={`وضعیت ${r.code}`} value={d[r.id]?.status ?? r.status} onChange={(e) => upd(r, 'status', e.target.value)}>{Object.entries(S_FA).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
                <Input aria-label={`تاریخ مراجعه ${r.code}`} type="date" value={d[r.id]?.scheduledAt ?? r.scheduledAt ?? ''} onChange={(e) => upd(r, 'scheduledAt', e.target.value)} />
                <Input aria-label={`یادداشت ${r.code}`} placeholder="یادداشت" value={d[r.id]?.adminNote ?? r.adminNote} onChange={(e) => upd(r, 'adminNote', e.target.value)} />
                <button type="button" className={btn.primary} onClick={() => act(`/api/admin/services/${r.id}`, { status: d[r.id]?.status ?? r.status, scheduledAt: (d[r.id]?.scheduledAt ?? r.scheduledAt) || null, adminNote: d[r.id]?.adminNote ?? r.adminNote })}>ذخیره</button>
              </div>
            </td></tr>
          </Fragment>))}
        </Table>)}
    </section>
  )
}
