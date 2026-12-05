import { useCallback, useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { faDateTime as faDate } from '../utils/format.js'
import { btn, Field, Input, Select, Textarea, Pill } from './kit.jsx'

// کارت ۶.۴ — پیامک/ایمیل تبلیغاتی: ساخت و ارسال کمپین پیام + تاریخچه و نتیجهٔ تک‌تک گیرنده‌ها.
// ارسال فقط برای مشتریانی انجام می‌شود که در حساب خودشان رضایت داده‌اند و سوییچ تنظیمات روشن است.
const AUDIENCE_FA = { all: 'همهٔ رضایت‌دارها', buyers: 'خریدارانِ رضایت‌دار', newcomers: 'تازه‌ها (بدون خرید)' }
const CHANNEL_FA = { sms: 'پیامک', email: 'ایمیل', both: 'پیامک + ایمیل' }

export function Marketing({ token, toast }) {
  const [sends, setSends] = useState(null)
  const [form, setForm] = useState({ subject: '', body: '', channels: 'sms', audience: 'all' })
  const [errs, setErrs] = useState({})
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(null)
  const load = useCallback(async () => { try { setSends((await api('/api/admin/marketing/sends', { token })).items) } catch (e) { toast(e.message, true); setSends([]) } }, [token, toast])
  useEffect(() => { load() }, [load])

  const send = async () => {
    setBusy(true); setErrs({})
    try {
      const r = await api('/api/admin/marketing/sends', { method: 'POST', token, body: form })
      toast(`ارسال شد: ${r.sent} موفق، ${r.failed} ناموفق از ${r.total} گیرنده.`)
      setOpen(r.id)
      await load()
    } catch (e) { setErrs(e.fields || {}); toast(e.message, true) }
    setBusy(false)
  }

  return (
    <section aria-labelledby="mk-h" className="space-y-6">
      <h1 id="mk-h" className="text-[20px] font-semibold">پیام تبلیغاتی</h1>
      <div className="rounded-xl bg-white p-4 shadow-raised">
        <p className="mb-3 text-[13px] text-muted">ارسال فقط به مشتریانی انجام می‌شود که در حساب خود رضایت داده‌اند و در پیام، پیوند لغو عضویت گذاشته می‌شود. متغیرها: <code dir="ltr">{'{{name}}'}</code>، <code dir="ltr">{'{{site}}'}</code>، <code dir="ltr">{'{{unsubscribe}}'}</code></p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="عنوان (برای ایمیل)" error={errs.subject}><Input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></Field>
          <Field label="کانال" error={errs.channels}><Select value={form.channels} onChange={(e) => setForm({ ...form, channels: e.target.value })}>{Object.entries(CHANNEL_FA).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          <Field label="گروه گیرندگان" error={errs.audience}><Select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })}>{Object.entries(AUDIENCE_FA).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          <div className="sm:col-span-2"><Field label="متن پیام" error={errs.body}><Textarea rows={4} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder={'سلام {{name}} عزیز؛ فروش ویژهٔ {{site}} شروع شد. لغو: {{unsubscribe}}'} /></Field></div>
        </div>
        <div className="mt-3"><button type="button" className={btn.primary} disabled={busy} onClick={send}>{busy ? 'در حال ارسال…' : 'ارسال پیام'}</button></div>
      </div>

      <div className="rounded-xl bg-white p-4 shadow-raised">
        <h2 className="mb-3 text-[15px] font-semibold">تاریخچهٔ ارسال‌ها</h2>
        {sends === null ? <p role="status" className="text-muted">در حال بارگذاری…</p> : !sends.length ? <p className="text-muted">هنوز ارسالی ثبت نشده است.</p> : (
          <ul className="space-y-2">
            {sends.map((s) => (
              <li key={s.id} className="rounded-lg border border-silver p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[14px] font-medium">{s.subject || '—'} <span className="text-[12px] font-normal text-subtle">{faDate(s.createdAt)}</span></div>
                  <div className="flex items-center gap-2 text-[12px]">
                    <span>{CHANNEL_FA[s.channels] || s.channels} · {AUDIENCE_FA[s.audience] || s.audience}</span>
                    <Pill tone={s.failed ? 'red' : 'green'}>{s.sent}/{s.total} موفق{s.failed ? `، ${s.failed} خطا` : ''}</Pill>
                    <button type="button" className={btn.ghost} onClick={() => setOpen(open === s.id ? null : s.id)}>{open === s.id ? 'بستن' : 'گیرندگان'}</button>
                  </div>
                </div>
                {open === s.id && <Recipients id={s.id} token={token} toast={toast} />}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

function Recipients({ id, token, toast }) {
  const [d, setD] = useState(null)
  useEffect(() => { api(`/api/admin/marketing/sends/${id}`, { token }).then(setD).catch((e) => toast(e.message, true)) }, [id, token, toast])
  if (!d) return <p role="status" className="mt-2 text-[12px] text-muted">در حال بارگذاری…</p>
  return (
    <div className="mt-2 border-t border-silver pt-2">
      <p className="mb-2 text-[13px] whitespace-pre-line text-muted">{d.body}</p>
      <ul className="space-y-1 text-[12px]">
        {d.recipients.map((r, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2">
            <Pill tone={r.status === 'sent' ? 'green' : 'red'}>{r.status === 'sent' ? 'موفق' : 'ناموفق'}</Pill>
            <span>{r.channel === 'sms' ? 'پیامک' : 'ایمیل'} — <span dir="ltr">{r.recipient}</span></span>
            {r.error && <span className="text-red-600">{r.error}</span>}
          </li>
        ))}
        {!d.recipients.length && <li className="text-muted">گیرنده‌ای ثبت نشده.</li>}
      </ul>
    </div>
  )
}
