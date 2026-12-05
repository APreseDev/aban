import { useCallback, useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { faDateTime as faDate, formatPrice } from '../utils/format.js'
import { btn, Field, Input, Textarea, Pill } from './kit.jsx'

// کارت ۶.۷ — کیف پول و کارت هدیه: ساخت کارت هدیه، مشاهده/اصلاح کیف پول کاربر (هر تغییر با ردیف دفتر)
const REASON_FA = { gift_card: 'شارژ با کارت هدیه', order_payment: 'پرداخت سفارش', order_refund: 'بازگشت (لغو سفارش)', admin_adjust: 'اصلاح مدیر' }

export function Wallet({ token, toast }) {
  const [cards, setCards] = useState(null)
  const [form, setForm] = useState({ amount: 100_000, count: 1, expiresAt: '' })
  const [made, setMade] = useState(null)
  const [busy, setBusy] = useState(false)
  // جست‌وجوی کاربر با شمارهٔ موبایل
  const [phone, setPhone] = useState('')
  const [found, setFound] = useState(null)
  const [adj, setAdj] = useState({ delta: '', note: '' })
  const load = useCallback(async () => { try { setCards((await api('/api/admin/gift-cards', { token })).items) } catch (e) { toast(e.message, true); setCards([]) } }, [token, toast])
  useEffect(() => { load() }, [load])

  const create = async () => {
    setBusy(true)
    try {
      const r = await api('/api/admin/gift-cards', { method: 'POST', token, body: { amount: Number(form.amount), count: Number(form.count), expiresAt: form.expiresAt || undefined } })
      setMade(r.codes); toast(`${r.codes.length} کارت هدیه ساخته شد.`); await load()
    } catch (e) { toast(e.message, true) }
    setBusy(false)
  }
  const lookup = async () => {
    setFound(null)
    try {
      const users = await api('/api/admin/users', { token })
      const u = (users || []).find((x) => x.phone === phone.trim())
      if (!u) return toast('کاربری با این شماره پیدا نشد.', true)
      const w = await api(`/api/admin/users/${u.id}/wallet`, { token })
      setFound(w)
    } catch (e) { toast(e.message, true) }
  }
  const adjust = async (sign) => {
    const delta = Number(adj.delta)
    if (!delta) return toast('مبلغ را وارد کنید.', true)
    try {
      const r = await api(`/api/admin/users/${found.user.id}/wallet`, { method: 'POST', token, body: { delta: sign * Math.abs(delta), note: adj.note } })
      toast(`مانده جدید: ${formatPrice(r.balance)}`)
      setAdj({ delta: '', note: '' })
      setFound(await api(`/api/admin/users/${found.user.id}/wallet`, { token }))
    } catch (e) { toast(e.message, true) }
  }

  return (
    <section aria-labelledby="wl-h" className="space-y-6">
      <h1 id="wl-h" className="text-[20px] font-semibold">کیف پول و کارت هدیه</h1>

      <div className="rounded-xl bg-white p-4 shadow-raised">
        <h2 className="mb-3 text-[15px] font-semibold">ساخت کارت هدیه</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="مبلغ هر کارت (تومان)"><Input type="number" min="10000" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
          <Field label="تعداد (حداکثر ۱۰۰)"><Input type="number" min="1" max="100" value={form.count} onChange={(e) => setForm({ ...form, count: e.target.value })} /></Field>
          <Field label="تاریخ انقضا (اختیاری)"><Input type="date" value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} /></Field>
        </div>
        <div className="mt-3"><button type="button" className={btn.primary} disabled={busy} onClick={create}>{busy ? '…' : 'ساخت کدها'}</button></div>
        {made && (
          <div className="mt-3 rounded-lg bg-snow p-3">
            <p className="mb-1 text-[12px] text-muted">کدهای جدید (یک‌بار نمایش داده می‌شوند؛ جایی ذخیره کنید):</p>
            <ul className="space-y-0.5 font-mono text-[13px]" dir="ltr">{made.map((c) => <li key={c}>{c}</li>)}</ul>
          </div>
        )}
        <h3 className="mb-2 mt-4 text-[14px] font-semibold">کارت‌های اخیر</h3>
        {cards === null ? <p role="status" className="text-muted">در حال بارگذاری…</p> : !cards.length ? <p className="text-muted">کارتی ساخته نشده است.</p> : (
          <ul className="space-y-1 text-[13px]">
            {cards.slice(0, 20).map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2 border-b border-silver/50 pb-1">
                <span className="font-mono" dir="ltr">{c.code}</span>
                <span>{formatPrice(c.amount)}</span>
                {c.redeemedBy ? <Pill tone="gray">استفاده‌شده {c.redeemedAt ? `— ${faDate(c.redeemedAt)}` : ''}</Pill> : <Pill tone="green">آماده</Pill>}
                {c.expiresAt && <span className="text-[12px] text-subtle">انقضا: {faDate(c.expiresAt)}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-xl bg-white p-4 shadow-raised">
        <h2 className="mb-3 text-[15px] font-semibold">کیف پول کاربر</h2>
        <div className="flex gap-2">
          <Input dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="09xxxxxxxxx" className="max-w-56" />
          <button type="button" className={btn.ghost} onClick={lookup}>جست‌وجو</button>
        </div>
        {found && (
          <div className="mt-4">
            <p className="mb-1 text-[14px]">{found.user.name} — <span dir="ltr">{found.user.phone}</span></p>
            <p className="mb-3 text-[18px] font-bold">مانده: {formatPrice(found.balance)}</p>
            <div className="grid gap-2 sm:grid-cols-3">
              <Field label="مبلغ تغییر (تومان)"><Input type="number" value={adj.delta} onChange={(e) => setAdj({ ...adj, delta: e.target.value })} /></Field>
              <div className="sm:col-span-2"><Field label="یادداشت (الزامی برای ردپای دفتر)"><Textarea rows={2} value={adj.note} onChange={(e) => setAdj({ ...adj, note: e.target.value })} /></Field></div>
            </div>
            <div className="mt-2 flex gap-2">
              <button type="button" className={btn.primary} onClick={() => adjust(1)}>شارژ</button>
              <button type="button" className={btn.ghost} onClick={() => adjust(-1)}>کسر</button>
            </div>
            <h3 className="mb-2 mt-4 text-[14px] font-semibold">دفتر تراکنش</h3>
            <ul className="space-y-1 text-[12px]">
              {found.transactions.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-2 border-b border-silver/50 pb-1">
                  <span>{REASON_FA[t.reason] || t.reason}</span>
                  <span className={`font-semibold ${t.delta > 0 ? 'text-green-700' : 'text-primary'}`}>{t.delta > 0 ? '+' : '−'}{formatPrice(Math.abs(t.delta))}</span>
                  {t.note && <span className="text-subtle">{t.note}</span>}
                  <span className="ms-auto text-subtle">{faDate(t.createdAt)}</span>
                </li>
              ))}
              {!found.transactions.length && <li className="text-muted">تراکنشی نیست.</li>}
            </ul>
          </div>
        )}
      </div>
    </section>
  )
}
