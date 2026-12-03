import { useCallback, useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { btn, fa, faDate, Field, Input, Select, Check } from './kit.jsx'

// نرخ دلار: ثبت دستی یا دریافت خودکار از یک API. با هر تغییر، قیمت همه‌ی کالاهای «دلاری» دوباره محاسبه می‌شود.
export default function Rate({ token, toast, onChanged }) {
  const [r, setR] = useState(null)
  const [f, setF] = useState({})
  const [errs, setErrs] = useState({})
  const [busy, setBusy] = useState('')
  const load = useCallback(() => api('/api/admin/rate', { token }).then((d) => { setR(d); setF({ ...d, value: d.value || '' }) }).catch((e) => toast(e.message, true)), [token, toast])
  useEffect(() => { load() }, [load])
  if (!r) return <p role="status" className="text-muted">در حال بارگذاری…</p>
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  const save = async (e) => {
    e.preventDefault(); setBusy('save'); setErrs({})
    try {
      const body = { mode: f.mode, url: f.url, path: f.path, unit: f.unit, interval: f.interval, maxJump: f.maxJump, step: f.step }
      if (String(f.value) !== String(r.value || '')) body.value = f.value
      const d = await api('/api/admin/rate', { method: 'PUT', token, body })
      setR(d); setF({ ...d, value: d.value || '' }); toast(body.value ? `نرخ ثبت شد؛ قیمت ${fa(d.linkedProducts)} کالای دلاری به‌روز شد.` : 'تنظیمات ذخیره شد.'); onChanged?.()
    } catch (x) { setErrs(x.details || {}); toast(x.message, true) } finally { setBusy('') }
  }
  const refresh = async () => {
    setBusy('refresh')
    try { const d = await api('/api/admin/rate/refresh', { method: 'POST', token }); setR(d.rate); setF({ ...d.rate, value: d.rate.value || '' }); toast(d.ok ? `نرخ جدید: ${fa(d.value)} تومان` : d.error, !d.ok); onChanged?.() }
    catch (x) { toast(x.message, true) } finally { setBusy('') }
  }

  return (
    <section aria-labelledby="rt-h">
      <h1 id="rt-h" className="mb-1 text-[20px] font-semibold">نرخ دلار</h1>
      <p className="mb-4 max-w-2xl text-[13px] leading-7 text-muted">برای هر محصول می‌توانید «قیمت دلاری» بگذارید. قیمت تومانی = قیمت دلاری × نرخ روز (گردشده). مثلاً محصول ۲۰ دلاری با نرخ ۳۰۰٬۰۰۰ تومان، ۶٬۰۰۰٬۰۰۰ تومان نمایش داده می‌شود و با نرخ ۲۰۰٬۰۰۰ تومان، ۴٬۰۰۰٬۰۰۰ تومان. محصولات بدون قیمت دلاری تغییر نمی‌کنند.</p>
      <div className="mb-4 grid max-w-3xl gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-white p-4 shadow-raised"><p className="text-[12px] text-muted">نرخ فعلی</p><p className="mt-1 text-[22px] font-bold">{r.value ? `${fa(r.value)}` : '—'} <span className="text-[12px] font-normal">تومان</span></p></div>
        <div className="rounded-xl bg-white p-4 shadow-raised"><p className="text-[12px] text-muted">آخرین به‌روزرسانی</p><p className="mt-1 text-[14px] font-semibold">{r.updatedAt ? new Date(r.updatedAt).toLocaleString('fa-IR') : '—'}</p></div>
        <div className="rounded-xl bg-white p-4 shadow-raised"><p className="text-[12px] text-muted">کالاهای دلاری</p><p className="mt-1 text-[22px] font-bold">{fa(r.linkedProducts)}</p></div>
      </div>
      {r.mode === 'auto' && <p className="mb-3 max-w-3xl text-[12px] text-muted">حالت خودکار فعال است: هر {fa(r.interval)} دقیقه نرخ از {r.sourceName ? `API رایگان «${r.sourceName}»` : 'API تنظیم‌شده'} گرفته می‌شود و قیمت کالاهای دلاری به‌روز می‌شود.</p>}
      {r.stale && <p role="alert" className="mb-3 max-w-3xl rounded-md bg-gold/30 p-3 text-[12px] leading-6">هشدار: نرخ بیش از سه برابر فاصله‌ی تعیین‌شده به‌روز نشده است. قیمت‌ها با آخرین نرخ موفق نمایش داده می‌شوند؛ سرویس نرخ یا اتصال سرور را بررسی کنید یا نرخ را دستی ثبت کنید.</p>}
      {r.error && <p role="alert" className="mb-3 max-w-3xl rounded-md bg-primary/10 p-3 text-[12px] leading-6 text-primary">آخرین خطای دریافت خودکار: {r.error}</p>}
      <form onSubmit={save} noValidate className="grid max-w-3xl gap-3 rounded-xl bg-white p-4 shadow-raised sm:grid-cols-2">
        <Field label="نرخ دلار (تومان) — ثبت دستی" error={errs.value} hint="با ذخیره، قیمت همه‌ی کالاهای دلاری همان لحظه عوض می‌شود."><Input type="number" min="0" dir="ltr" value={f.value} onChange={set('value')} /></Field>
        <Field label="گرد کردن قیمت به" error={errs.step} hint="مثلاً ۱٬۰۰۰ = نزدیک‌ترین هزار تومان"><Select value={f.step} onChange={set('step')}>{[1, 100, 1000, 10000, 100000].map((n) => <option key={n} value={n}>{fa(n)} تومان</option>)}</Select></Field>
        <Field label="حالت" error={errs.mode} className="sm:col-span-2"><Select value={f.mode} onChange={set('mode')}><option value="manual">دستی (فقط خودم ثبت می‌کنم)</option><option value="auto">خودکار (از API دریافت شود)</option></Select></Field>
        <fieldset className="grid gap-3 rounded-lg border border-silver/70 p-3 sm:col-span-2 sm:grid-cols-2" disabled={f.mode !== 'auto'}>
          <legend className="px-1 text-[12px] font-medium text-muted">دریافت خودکار</legend>
          <Field label="آدرس API (https)" error={errs.url} hint="سرویسی که نرخ دلار را به‌صورت JSON برمی‌گرداند؛ در صورت نیاز کلید API را در آدرس بگذارید." className="sm:col-span-2"><Input dir="ltr" value={f.url} onChange={set('url')} placeholder="https://…" /></Field>
          <Field label="مسیر فیلد در JSON" error={errs.path} hint="مثلاً data.usd.price — اگر پاسخ فقط یک عدد است خالی بگذارید."><Input dir="ltr" value={f.path} onChange={set('path')} /></Field>
          <Field label="واحد عدد دریافتی" error={errs.unit}><Select value={f.unit} onChange={set('unit')}><option value="toman">تومان</option><option value="rial">ریال (تقسیم بر ۱۰)</option></Select></Field>
          <Field label="هر چند دقیقه به‌روز شود" error={errs.interval} hint="حداقل ۵"><Input type="number" min="5" value={f.interval} onChange={set('interval')} /></Field>
          <Field label="سقف جهش مجاز (٪)" error={errs.maxJump} hint="اگر نرخ دریافتی بیش از این درصد با نرخ قبلی فرق کند، اعمال نمی‌شود (محافظ خطای سرویس). ۰ = بدون محدودیت"><Input type="number" min="0" max="100" value={f.maxJump} onChange={set('maxJump')} /></Field>
        </fieldset>
        <div className="flex flex-wrap justify-end gap-2 sm:col-span-2">
          <button type="button" className={btn.ghost} disabled={!!busy || !r.url} onClick={refresh} title={r.url ? '' : 'ابتدا آدرس API را ذخیره کنید'}>{busy === 'refresh' ? 'در حال دریافت…' : 'دریافت همین حالا (آدرس ذخیره‌شده)'}</button>
          <button type="submit" className={btn.primary} disabled={!!busy}>{busy === 'save' ? 'در حال ذخیره…' : 'ذخیره'}</button>
        </div>
      </form>
    </section>
  )
}
