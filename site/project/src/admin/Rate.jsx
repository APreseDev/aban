import { useCallback, useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { btn, fa, faDate, Field, Input, Select, Modal } from './kit.jsx'

const EVENT = { auto: 'خودکار', manual: 'دستی', step: 'پله گرد کردن', rollback: 'بازگردانی' }
const REASON = { rate: 'نرخ', manual: 'دستی', rollback: 'بازگردانی', lock: 'قفل', margin: 'سود' }
const money = (n) => (n == null ? '—' : fa(n))

// نرخ دلار: ثبت دستی یا دریافت خودکار از یک API. با هر تغییر، قیمت همه‌ی کالاهای «دلاری»ِ قفل‌نشده دوباره محاسبه می‌شود.
export default function Rate({ token, toast, onChanged }) {
  const [r, setR] = useState(null)
  const [f, setF] = useState({})
  const [errs, setErrs] = useState({})
  const [busy, setBusy] = useState('')
  const [prev, setPrev] = useState(null)      // پیش‌نمایشِ باز
  const [prevLoading, setPrevLoading] = useState(false)
  const [hist, setHist] = useState(null)      // { latestId, items }
  const [openId, setOpenId] = useState(null)  // رویدادِ باز در تاریخچه
  const [detail, setDetail] = useState(null)
  const [rb, setRb] = useState(null)          // بازگردانیِ در انتظار تأیید

  const load = useCallback(() => api('/api/admin/rate', { token }).then((d) => { setR(d); setF({ ...d, value: d.value || '' }) }).catch((e) => toast(e.message, true)), [token, toast])
  const loadHist = useCallback(() => api('/api/admin/rate/history', { token }).then(setHist).catch(() => setHist({ latestId: null, items: [] })), [token])
  useEffect(() => { load(); loadHist() }, [load, loadHist])
  if (!r) return <p role="status" className="text-muted">در حال بارگذاری…</p>
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  const save = async (e) => {
    e.preventDefault(); setBusy('save'); setErrs({})
    try {
      const body = { mode: f.mode, url: f.url, path: f.path, unit: f.unit, interval: f.interval, maxJump: f.maxJump, step: f.step }
      if (String(f.value) !== String(r.value || '')) body.value = f.value
      const d = await api('/api/admin/rate', { method: 'PUT', token, body })
      setR(d); setF({ ...d, value: d.value || '' }); toast(body.value ? `نرخ ثبت شد؛ قیمت ${fa(d.applied?.productsChanged ?? d.linkedProducts)} کالای دلاری به‌روز شد.` : 'تنظیمات ذخیره شد.'); onChanged?.(); loadHist()
    } catch (x) { setErrs(x.details || {}); toast(x.message, true) } finally { setBusy('') }
  }
  const refresh = async () => {
    setBusy('refresh')
    try { const d = await api('/api/admin/rate/refresh', { method: 'POST', token }); setR(d.rate); setF({ ...d.rate, value: d.rate.value || '' }); toast(d.ok ? `نرخ جدید: ${fa(d.value)} تومان` : d.error, !d.ok); onChanged?.(); loadHist() }
    catch (x) { toast(x.message, true) } finally { setBusy('') }
  }
  const doPreview = async () => {
    setErrs({}); setPrevLoading(true)
    try {
      const q = new URLSearchParams()
      if (String(f.value ?? '') !== '') q.set('value', f.value)
      if (String(f.step ?? '') !== '') q.set('step', f.step)
      setPrev(await api(`/api/admin/rate/preview?${q}`, { token }))
    } catch (x) { setErrs(x.details || {}); toast(x.message, true) } finally { setPrevLoading(false) }
  }
  const confirmPreview = async () => {
    setBusy('apply'); setErrs({})
    try {
      const body = { step: f.step }
      if (String(f.value ?? '') !== '') body.value = f.value
      const d = await api('/api/admin/rate', { method: 'PUT', token, body })
      setR(d); setF({ ...d, value: d.value || '' }); setPrev(null)
      toast(`اعمال شد: ${fa(d.applied?.productsChanged ?? 0)} محصول و ${fa(d.applied?.variantsChanged ?? 0)} مدل تغییر کرد.`)
      onChanged?.(); loadHist()
    } catch (x) { setErrs(x.details || {}); toast(x.message, true) } finally { setBusy('') }
  }
  const openDetail = async (id) => {
    if (openId === id) { setOpenId(null); setDetail(null); return }
    setOpenId(id); setDetail(null)
    try { setDetail(await api(`/api/admin/rate/history/${id}`, { token })) } catch (x) { toast(x.message, true) }
  }
  const doRollback = async () => {
    setBusy('rb')
    try {
      const d = await api(`/api/admin/rate/history/${rb.id}/rollback`, { method: 'POST', token })
      setRb(null); setDetail(null); setOpenId(null)
      toast(`بازگردانی انجام شد: ${fa(d.restored)} قیمت برگشت${d.conflicts ? `، ${fa(d.conflicts)} مورد دست‌خورده دست نخورد` : ''}.`)
      await load(); loadHist(); onChanged?.()
    } catch (x) { toast(x.message, true) } finally { setBusy('') }
  }

  const latestId = hist?.latestId
  const rows = prev?.rows || []

  return (
    <section aria-labelledby="rt-h">
      <h1 id="rt-h" className="mb-1 text-[20px] font-semibold">نرخ دلار</h1>
      <p className="mb-4 max-w-2xl text-[13px] leading-7 text-muted">برای هر محصول می‌توانید «قیمت دلاری» بگذارید. قیمت تومانی = قیمت دلاری × نرخ روز × (۱ + حاشیه سود محصول) گردشده. محصولات بدون قیمت دلاری و محصولات «قفل قیمت دستی» تغییر نمی‌کنند. هر تغییری پیش‌نمایش، تأیید و ثبت تاریخچه دارد.</p>
      <div className="mb-4 grid max-w-3xl gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-white p-4 shadow-raised"><p className="text-[12px] text-muted">نرخ فعلی</p><p className="mt-1 text-[22px] font-bold">{r.value ? `${fa(r.value)}` : '—'} <span className="text-[12px] font-normal">تومان</span></p></div>
        <div className="rounded-xl bg-white p-4 shadow-raised"><p className="text-[12px] text-muted">آخرین به‌روزرسانی</p><p className="mt-1 text-[14px] font-semibold">{r.updatedAt ? new Date(r.updatedAt).toLocaleString('fa-IR') : '—'}</p></div>
        <div className="rounded-xl bg-white p-4 shadow-raised"><p className="text-[12px] text-muted">کالاهای دلاری</p><p className="mt-1 text-[22px] font-bold">{fa(r.linkedProducts)}</p></div>
      </div>
      {r.mode === 'auto' && <p className="mb-3 max-w-3xl text-[12px] text-muted">حالت خودکار فعال است: هر {fa(r.interval)} دقیقه نرخ از {r.sourceName ? `API رایگان «${r.sourceName}»` : 'API تنظیم‌شده'} گرفته می‌شود و قیمت کالاهای دلاری به‌روز می‌شود.</p>}
      {r.stale && <p role="alert" className="mb-3 max-w-3xl rounded-md bg-gold/30 p-3 text-[12px] leading-6">هشدار: نرخ بیش از سه برابر فاصله‌ی تعیین‌شده به‌روز نشده است. قیمت‌ها با آخرین نرخ موفق نمایش داده می‌شوند؛ سرویس نرخ یا اتصال سرور را بررسی کنید یا نرخ را دستی ثبت کنید.</p>}
      {(r.failStreak > 0 || r.error) && (
        <p role="alert" className="mb-3 max-w-3xl rounded-md bg-primary/10 p-3 text-[12px] leading-6 text-primary">
          {r.failStreak >= 3 && <><b>هشدار مدیر:</b> دریافت خودکار نرخ {fa(r.failStreak)} بار پیاپی ناموفق بوده است. آخرین نرخ موفق نگه داشته شده و قیمت‌ها ثابت مانده‌اند؛ با رفع مشکل، به‌روزرسانی خودکار ادامه می‌یابد.<br /></>}
          آخرین خطای دریافت خودکار: {r.error}
        </p>
      )}
      <form onSubmit={save} noValidate className="mb-6 grid max-w-3xl gap-3 rounded-xl bg-white p-4 shadow-raised sm:grid-cols-2">
        <Field label="نرخ دلار (تومان) — ثبت دستی" error={errs.value} hint="برای اعمال گروهی، اول «پیش‌نمایش» را ببینید و بعد تأیید کنید."><Input type="number" min="0" dir="ltr" value={f.value} onChange={set('value')} /></Field>
        <Field label="گرد کردن قیمت به" error={errs.step} hint="مثلاً ۱٬۰۰۰ = نزدیک‌ترین هزار تومان"><Select value={f.step} onChange={set('step')}>{[...new Set([1, 100, 1000, 10000, 100000, Number(f.step) || 1000])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{fa(n)} تومان</option>)}</Select></Field>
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
          <button type="button" className={btn.ghost} disabled={!!busy} onClick={doPreview}>{prevLoading ? 'در حال محاسبه…' : 'پیش‌نمایش تغییر قیمت‌ها'}</button>
          <button type="button" className={btn.ghost} disabled={!!busy || !r.url} onClick={refresh} title={r.url ? '' : 'ابتدا آدرس API را ذخیره کنید'}>{busy === 'refresh' ? 'در حال دریافت…' : 'دریافت همین حالا (آدرس ذخیره‌شده)'}</button>
          <button type="submit" className={btn.primary} disabled={!!busy}>{busy === 'save' ? 'در حال ذخیره…' : 'ذخیره'}</button>
        </div>
      </form>

      {/* ---- تاریخچه قیمت‌گذاری + بازگردانی ---- */}
      <h2 className="mb-2 text-[16px] font-semibold">تاریخچه قیمت‌گذاری</h2>
      <p className="mb-3 max-w-3xl text-[12px] text-muted">هر اعمالِ نرخ، پیش‌نمایش و تأیید می‌خواهد و در اینجا ثبت می‌شود. بازگردانی فقط برای «آخرین» رویداد ممکن است و فقط قیمت‌هایی را برمی‌گرداند که از آن زمان دست نخورده‌اند؛ قیمت سفارش‌ها و فاکتورهای ثبت‌شده هرگز عوض نمی‌شود.</p>
      {!hist?.items?.length && <p className="mb-4 text-[13px] text-muted">هنوز رویدادی ثبت نشده است.</p>}
      {!!hist?.items?.length && (
        <div className="mb-6 overflow-x-auto rounded-xl bg-white shadow-raised">
          <table className="w-full text-right text-[13px]">
            <thead className="border-b border-silver/70 text-[12px] text-muted"><tr><th className="p-3">زمان</th><th className="p-3">رویداد</th><th className="p-3">نرخ قبل</th><th className="p-3">نرخ بعد</th><th className="p-3">تغییرات</th><th className="p-3">کاربر</th><th className="p-3">عملیات</th></tr></thead>
            <tbody>
              {hist.items.map((h) => (
                <FragmentRow key={h.id} h={h} latest={h.id === latestId} open={openId === h.id} onOpen={() => openDetail(h.id)} onRollback={() => setRb(h)} canRollback={h.id === latestId} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {openId && detail && (
        <div className="mb-6 rounded-xl bg-white p-4 shadow-raised">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[14px] font-semibold">رویداد {fa(detail.id)} — {EVENT[detail.event] || detail.event}</h3>
            <span className="text-[12px] text-muted">{faDate(detail.createdAt)}</span>
          </div>
          <p className="mb-2 text-[12px] text-muted">
            {fa(detail.productsChanged)} محصول و {fa(detail.variantsChanged)} مدل تغییر کرد؛ {fa(detail.lockedCount)} ردیف قفل‌شده دست نخورد.
            {detail.rollback.total > 0 && <> بازگردانی: {fa(detail.rollback.restorable)} قیمت قابل برگشت، {fa(detail.rollback.conflicts)} مورد دست‌خورده (دست نخورده باقی می‌ماند).</>}
          </p>
          {!detail.items.length && <p className="text-[12px] text-muted">این رویداد هیچ قیمتی را تغییر نداده است.</p>}
          {!!detail.items.length && (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-[12px]">
                <thead className="border-b border-silver/70 text-muted"><tr><th className="p-2">کالا/مدل</th><th className="p-2">نوع</th><th className="p-2">قیمت قبل</th><th className="p-2">قیمت بعد</th><th className="p-2">دلیل</th></tr></thead>
                <tbody>{detail.items.slice(0, 50).map((it) => (
                  <tr key={it.id} className="border-b border-silver/40"><td className="p-2">{it.label || `#${it.entityId}`}</td><td className="p-2">{it.entity === 'product' ? 'محصول' : 'مدل'}</td>
                    <td className="p-2" dir="ltr">{money(it.priceBefore)}</td><td className="p-2" dir="ltr">{money(it.priceAfter)}</td><td className="p-2">{REASON[it.reason] || it.reason}{it.note ? ` — ${it.note}` : ''}</td></tr>
                ))}</tbody>
              </table>
              {detail.items.length > 50 && <p className="p-2 text-[11px] text-muted">۵۰ مورد از {fa(detail.items.length)} نمایش داده شده است.</p>}
            </div>
          )}
        </div>
      )}

      {prev && (
        <Modal wide title={`پیش‌نمایش تغییر قیمت‌ها — نرخ ${fa(prev.value)}${prev.step !== prev.stepBefore ? ` (پله ${fa(prev.step)})` : ''}`} onClose={() => setPrev(null)}>
          <div className="grid gap-2 sm:grid-cols-4">
            <Stat label="قیمت‌های عوض‌شده" value={fa(prev.changed)} />
            <Stat label="محصول" value={`${fa(prev.productsChanged)} از ${fa(prev.productsTotal)}`} />
            <Stat label="مدل" value={`${fa(prev.variantsChanged)} از ${fa(prev.variantsTotal)}`} />
            <Stat label="قفل‌شده (دست نمی‌خورد)" value={fa((prev.locked?.products || 0) + (prev.locked?.variants || 0))} />
          </div>
          {!prev.changed && <p className="mt-3 text-[13px] text-muted">با این نرخ هیچ قیمتی تغییر نمی‌کند.</p>}
          {!!prev.changed && (
            <div className="mt-3 max-h-[45vh] overflow-auto rounded-lg border border-silver/70">
              <table className="w-full text-right text-[12px]">
                <thead className="sticky top-0 border-b border-silver/70 bg-white text-muted"><tr><th className="p-2">کالا/مدل</th><th className="p-2">نوع</th><th className="p-2">قیمت قبل</th><th className="p-2">قیمت بعد</th><th className="p-2">اختلاف</th></tr></thead>
                <tbody>{rows.map((x) => (
                  <tr key={`${x.entity}-${x.id}`} className="border-b border-silver/40">
                    <td className="p-2">{x.label || `#${x.id}`}</td><td className="p-2">{x.entity === 'product' ? 'محصول' : 'مدل'}</td>
                    <td className="p-2" dir="ltr">{money(x.priceBefore)}</td>
                    <td className="p-2" dir="ltr">{money(x.priceAfter)}</td>
                    <td className="p-2" dir="ltr">{x.priceAfter > x.priceBefore ? '+' : ''}{money(x.priceAfter - x.priceBefore)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {prev.truncated && <p className="mt-2 text-[11px] text-muted">فقط ۳۰۰ ردیف نمایش داده شده است؛ پس از اعمال، همهٔ ردیف‌ها تغییر می‌کنند.</p>}
          <p className="mt-3 text-[12px] leading-6 text-muted">پیش‌نمایش فقط خواندنی است و چیزی ذخیره نمی‌کند. با «اعمال»، همین محاسبه در یک تراکنش انجام و در تاریخچه ثبت می‌شود؛ قیمت سفارش‌ها و فاکتورهای قبلی تغییری نمی‌کند.</p>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button type="button" className={btn.ghost} onClick={() => setPrev(null)}>انصراف</button>
            <button type="button" className={btn.primary} disabled={!!busy || !prev.changed} onClick={confirmPreview}>{busy === 'apply' ? 'در حال اعمال…' : 'اعمال و ثبت در تاریخچه'}</button>
          </div>
        </Modal>
      )}

      {rb && (
        <Modal title="بازگردانی قیمت‌ها" onClose={() => setRb(null)}>
          <p className="text-[13px] leading-7">رویداد <b>{fa(rb.id)}</b> ({EVENT[rb.event]}) با نرخ {money(rb.value)} بازگردانی می‌شود. فقط قیمت‌هایی برمی‌گردند که از آن زمان دست نخورده‌اند؛ تغییرات دستیِ بعدی حفظ می‌شوند.</p>
          <p className="mt-2 text-[12px] leading-6 text-muted">قیمت سفارش‌ها و فاکتورهای ثبت‌شده هرگز عوض نمی‌شود. اگر حالت «خودکار» فعال باشد و نرخ منبع تغییری نکرده باشد، ممکن است در چرخهٔ بعد دوباره اعمال شود؛ برای ماندگاری، حالت «دستی» را انتخاب کنید.</p>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button type="button" className={btn.ghost} onClick={() => setRb(null)}>انصراف</button>
            <button type="button" className={btn.danger} disabled={!!busy} onClick={doRollback}>{busy === 'rb' ? 'در حال بازگردانی…' : 'تأیید بازگردانی'}</button>
          </div>
        </Modal>
      )}
    </section>
  )
}

const Stat = ({ label, value }) => (
  <div className="rounded-lg bg-snow p-3"><p className="text-[11px] text-muted">{label}</p><p className="mt-1 text-[16px] font-bold">{value}</p></div>
)

function FragmentRow({ h, latest, open, onOpen, onRollback, canRollback }) {
  return (
    <>
      <tr className="border-b border-silver/40">
        <td className="p-3 text-[12px]">{faDate(h.createdAt)}</td>
        <td className="p-3">{EVENT[h.event] || h.event}</td>
        <td className="p-3" dir="ltr">{money(h.valueBefore)}</td>
        <td className="p-3" dir="ltr">{money(h.value)}</td>
        <td className="p-3">{fa(h.productsChanged)} محصول / {fa(h.variantsChanged)} مدل</td>
        <td className="p-3">{h.user || '—'}</td>
        <td className="p-3">
          <div className="flex gap-2">
            <button type="button" className={btn.ghost} onClick={onOpen}>{open ? 'بستن' : 'جزئیات'}</button>
            {canRollback && <button type="button" className={btn.danger} onClick={onRollback}>بازگردانی</button>}
          </div>
        </td>
      </tr>
    </>
  )
}
