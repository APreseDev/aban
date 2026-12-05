import { useState } from 'react'
import { api } from '../api/client.js'
import { btn, Field, Input, Textarea } from './kit.jsx'

// کارت ۶.۵ — ارسال اعلان وب به اشتراک‌های دارای اجازهٔ کاربر (ارائه‌دهندهٔ قابل تعویض؛ آزمایش = fake)
export function Push({ token, toast }) {
  const [form, setForm] = useState({ title: '', body: '' })
  const [errs, setErrs] = useState({})
  const [busy, setBusy] = useState(false)
  const send = async () => {
    setBusy(true); setErrs({})
    try {
      const r = await api('/api/admin/push/send', { method: 'POST', token, body: form })
      toast(`اعلان ارسال شد: ${r.sent} موفق، ${r.failed} ناموفق از ${r.total} اشتراک.`)
    } catch (e) { setErrs(e.fields || {}); toast(e.message, true) }
    setBusy(false)
  }
  return (
    <section aria-labelledby="push-h" className="space-y-4">
      <h1 id="push-h" className="text-[20px] font-semibold">اعلان وب (Push)</h1>
      <div className="rounded-xl bg-white p-4 shadow-raised">
        <p className="mb-3 text-[13px] text-muted">اعلان فقط به کاربرانی می‌رسد که در مرورگرشان اجازه داده و عضو شده‌اند (گزارش نتیجه در دفتر اعلان‌ها ثبت می‌شود).</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="عنوان" error={errs.title}><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Field label="متن" error={errs.body}><Textarea rows={3} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></Field></div>
        </div>
        <div className="mt-3"><button type="button" className={btn.primary} disabled={busy} onClick={send}>{busy ? 'در حال ارسال…' : 'ارسال اعلان'}</button></div>
      </div>
    </section>
  )
}
