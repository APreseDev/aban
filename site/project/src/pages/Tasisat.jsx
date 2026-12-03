import { useEffect, useState } from 'react'
import { Container, PageTitle, Button } from '../components/ui/index.jsx'
import { Link, useSearchParams } from '../router.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { api } from '../api/client.js'
import { toFa, faDateTime as faDate } from '../utils/format.js'
import { INSULATION, CLIMATE, pumpSelect, boilerSelect, radiatorSelect } from '../utils/calc.js'
import { inp, box } from './B2b.jsx'

const Num = ({ label, value, onChange, ...r }) => <label className="block text-[13px]">{label}<input type="number" inputMode="decimal" min="0" value={value} onChange={(e) => onChange(e.target.value)} className={inp} {...r} /></label>
const Sel = ({ label, value, onChange, opts }) => <label className="block text-[13px]">{label}<select value={value} onChange={(e) => onChange(e.target.value)} className={inp}>{Object.entries(opts).map(([k, o]) => <option key={k} value={k}>{o.label}</option>)}</select></label>
const Out = ({ children }) => <div role="status" className="space-y-1 rounded-lg bg-snow p-3 text-[14px] leading-7">{children}</div>
const Find = ({ q }) => <Link to={`/shop/?q=${encodeURIComponent(q)}`} className="text-primary underline">مشاهدهٔ محصولات مرتبط</Link>

// ---------- ماشین‌حساب‌های انتخاب تجهیزات ----------
export function Calculators() {
  const sp = useSearchParams()
  const [tab, setTab] = useState(['pump', 'boiler', 'radiator'].includes(sp.get('t')) ? sp.get('t') : 'pump')
  const [pump, setPump] = useState({ mode: 'circulation', kw: '24', deltaT: '20', pipeLength: '60', units: '8', floors: '5' })
  const [boil, setBoil] = useState({ area: '120', insulation: 'medium', climate: 'moderate', ceiling: '2.7', bathrooms: '1', dhw: true })
  const [rad, setRad] = useState({ area: '20', ceiling: '2.7', insulation: 'medium', climate: 'moderate', externalWalls: '1', windows: '1', wattPerSection: '150' })
  const p = pumpSelect(pump), b = boilerSelect(boil), r = radiatorSelect(rad)
  const tabs = [['pump', 'انتخاب پمپ'], ['boiler', 'انتخاب پکیج'], ['radiator', 'انتخاب رادیاتور']]
  return (
    <>
      <PageTitle sub="برآورد اولیه برای انتخاب تجهیزات؛ برای پروژه‌های بزرگ با مشاور تأسیسات هماهنگ کنید.">ماشین‌حساب تاسیساتی</PageTitle>
      <Container className="pb-10"><div className="mx-auto max-w-xl space-y-4">
        <div role="tablist" aria-label="نوع محاسبه" className="grid grid-cols-3 gap-2">{tabs.map(([k, l]) => <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)} className={`h-10 rounded-md text-[13px] font-medium ${tab === k ? 'bg-primary text-white' : 'bg-white shadow-raised'}`}>{l}</button>)}</div>
        <section role="tabpanel" className={box}>
          {tab === 'pump' && (<>
            <label className="block text-[13px]">کاربرد<select value={pump.mode} onChange={(e) => setPump({ ...pump, mode: e.target.value })} className={inp}><option value="circulation">پمپ سیرکولاتور (گرمایش مرکزی)</option><option value="booster">پمپ افزایش فشار آب ساختمان</option></select></label>
            {pump.mode === 'circulation' ? (<div className="grid grid-cols-3 gap-2"><Num label="توان (کیلووات)" value={pump.kw} onChange={(v) => setPump({ ...pump, kw: v })} /><Num label="اختلاف دمای رفت/برگشت" value={pump.deltaT} onChange={(v) => setPump({ ...pump, deltaT: v })} /><Num label="طول لوله‌کشی (متر)" value={pump.pipeLength} onChange={(v) => setPump({ ...pump, pipeLength: v })} /></div>)
              : (<div className="grid grid-cols-2 gap-2"><Num label="تعداد واحدها" value={pump.units} onChange={(v) => setPump({ ...pump, units: v })} /><Num label="تعداد طبقات" value={pump.floors} onChange={(v) => setPump({ ...pump, floors: v })} /></div>)}
            {p ? <Out><p>دبی مورد نیاز: <strong>{toFa(p.flow)}</strong> مترمکعب بر ساعت</p><p>هد مورد نیاز: <strong>{toFa(p.head)}</strong> متر</p><p className="text-[12px] text-muted">{p.note}</p><Find q="پمپ" /></Out> : <p className="text-[13px] text-muted">مقادیر را وارد کنید.</p>}
          </>)}
          {tab === 'boiler' && (<>
            <div className="grid grid-cols-2 gap-2"><Num label="مساحت (متر مربع)" value={boil.area} onChange={(v) => setBoil({ ...boil, area: v })} /><Num label="ارتفاع سقف (متر)" value={boil.ceiling} onChange={(v) => setBoil({ ...boil, ceiling: v })} step="0.1" /><Sel label="عایق‌بندی" value={boil.insulation} onChange={(v) => setBoil({ ...boil, insulation: v })} opts={INSULATION} /><Sel label="اقلیم" value={boil.climate} onChange={(v) => setBoil({ ...boil, climate: v })} opts={CLIMATE} /><Num label="تعداد حمام" value={boil.bathrooms} onChange={(v) => setBoil({ ...boil, bathrooms: v })} /></div>
            <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={boil.dhw} onChange={(e) => setBoil({ ...boil, dhw: e.target.checked })} />تأمین آب گرم مصرفی هم از پکیج</label>
            {b ? <Out><p>بار گرمایی ساختمان: <strong>{toFa(b.loadKw)}</strong> کیلووات</p><p>پکیج پیشنهادی: <strong>{toFa(b.recommendedKw)}</strong> کیلووات</p><p className="text-[12px] text-muted">{b.note}</p><Find q="پکیج" /></Out> : <p className="text-[13px] text-muted">مساحت را وارد کنید.</p>}
          </>)}
          {tab === 'radiator' && (<>
            <div className="grid grid-cols-2 gap-2"><Num label="مساحت اتاق (متر مربع)" value={rad.area} onChange={(v) => setRad({ ...rad, area: v })} /><Num label="ارتفاع سقف (متر)" value={rad.ceiling} onChange={(v) => setRad({ ...rad, ceiling: v })} step="0.1" /><Sel label="عایق‌بندی" value={rad.insulation} onChange={(v) => setRad({ ...rad, insulation: v })} opts={INSULATION} /><Sel label="اقلیم" value={rad.climate} onChange={(v) => setRad({ ...rad, climate: v })} opts={CLIMATE} /><Num label="تعداد دیوار بیرونی" value={rad.externalWalls} onChange={(v) => setRad({ ...rad, externalWalls: v })} /><Num label="تعداد پنجره" value={rad.windows} onChange={(v) => setRad({ ...rad, windows: v })} /><Num label="توان هر پره (وات)" value={rad.wattPerSection} onChange={(v) => setRad({ ...rad, wattPerSection: v })} /></div>
            {r ? <Out><p>توان مورد نیاز اتاق: <strong>{toFa(r.watts)}</strong> وات</p><p>تعداد پرهٔ لازم: <strong>{toFa(r.sections)}</strong> پره</p><p className="text-[12px] text-muted">{r.note}</p><Find q="رادیاتور" /></Out> : <p className="text-[13px] text-muted">مساحت و توان هر پره را وارد کنید.</p>}
          </>)}
        </section>
        <p className="text-center text-[12px] text-subtle">نتیجه تقریبی است. برای قیمت پروژه <Link to="/rfq/" className="text-primary underline">درخواست قیمت</Link> ثبت کنید.</p>
      </div></Container>
    </>
  )
}

// ---------- گارانتی ----------
const W_ST = { pending: 'در انتظار تأیید', approved: 'فعال', rejected: 'تأیید نشد', void: 'باطل' }
export function Warranty() {
  const { token, user } = useAuth()
  const [f, setF] = useState({ serial: '', productName: '', purchaseDate: '', orderCode: '', name: '', phone: '' })
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState(null), [mine, setMine] = useState([])
  const [q, setQ] = useState(''), [res, setRes] = useState(null), [qerr, setQerr] = useState('')
  useEffect(() => { if (token) api('/api/warranty/mine', { token }).then(setMine).catch(() => {}) }, [token, done])
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true)
    const body = Object.fromEntries(Object.entries(f).filter(([, x]) => x !== ''))
    try { setDone(await api('/api/warranty', { method: 'POST', token: token || undefined, body })) } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  const check = async (e) => { e.preventDefault(); setRes(null); setQerr(''); try { setRes(await api(`/api/warranty/check?serial=${encodeURIComponent(q.trim())}`)) } catch (x) { setQerr(x.message) } }
  const W = ({ w }) => <div role="status" className="rounded-lg bg-snow p-3 text-[13px] leading-7"><strong>{w.productName}</strong> — {W_ST[w.status]}{w.expired && <span className="text-primary"> (منقضی شده)</span>}<br />{w.code && <>کد: <span dir="ltr">{w.code}</span> — </>}خرید: {w.purchaseDate} — پایان گارانتی: {w.expiresOn}</div>
  return (
    <>
      <PageTitle sub="با ثبت شمارهٔ سریال، گارانتی دستگاه شما فعال و قابل پیگیری می‌شود.">ثبت و استعلام گارانتی</PageTitle>
      <Container className="pb-10"><div className="mx-auto max-w-xl space-y-6">
        <section className={box}>
          <h2 className="text-[15px] font-semibold">ثبت گارانتی</h2>
          {done ? <><W w={done} /><Button variant="outline" onClick={() => { setDone(null); setF({ ...f, serial: '' }) }}>ثبت دستگاه دیگر</Button></> : (
            <form onSubmit={submit} noValidate className="space-y-2">
              <input aria-label="شمارهٔ سریال" dir="ltr" placeholder="شمارهٔ سریال دستگاه" value={f.serial} onChange={set('serial')} className={inp} />
              <input aria-label="نام دستگاه" placeholder="نام / مدل دستگاه" value={f.productName} onChange={set('productName')} className={inp} />
              <label className="block text-[13px]">تاریخ خرید (میلادی)<input type="date" aria-label="تاریخ خرید" value={f.purchaseDate} onChange={set('purchaseDate')} className={inp} /></label>
              <input aria-label="کد سفارش" dir="ltr" placeholder="کد سفارش در فروشگاه (اختیاری؛ برای تأیید خودکار)" value={f.orderCode} onChange={(e) => setF({ ...f, orderCode: e.target.value.toUpperCase() })} className={inp} />
              {!user && <div className="grid gap-2 sm:grid-cols-2"><input aria-label="نام" placeholder="نام" value={f.name} onChange={set('name')} className={inp} /><input aria-label="موبایل" dir="ltr" inputMode="tel" placeholder="موبایل" value={f.phone} onChange={set('phone')} className={inp} /></div>}
              {err && <p role="alert" className="text-[13px] text-primary">{err}</p>}
              <Button type="submit" disabled={busy}>{busy ? 'لطفاً صبر کنید…' : 'ثبت گارانتی'}</Button>
            </form>)}
        </section>
        {mine.length > 0 && <section className="space-y-2"><h2 className="text-[15px] font-semibold">گارانتی‌های من</h2>{mine.map((w) => <W key={w.id} w={w} />)}</section>}
        <section className={box}>
          <h2 className="text-[15px] font-semibold">استعلام با شمارهٔ سریال</h2>
          <form onSubmit={check} noValidate className="grid gap-2 sm:grid-cols-[1fr_auto]"><input aria-label="سریال برای استعلام" dir="ltr" placeholder="شمارهٔ سریال" value={q} onChange={(e) => setQ(e.target.value)} className={inp} /><Button type="submit" variant="outline">استعلام</Button></form>
          {qerr && <p role="alert" className="text-[13px] text-primary">{qerr}</p>}
          {res?.map((w, i) => <W key={i} w={w} />)}
        </section>
      </div></Container>
    </>
  )
}

// ---------- درخواست نصب و تعمیر ----------
const KINDS = { install: 'نصب', repair: 'تعمیر', maintenance: 'سرویس دوره‌ای' }
const S_ST = { new: 'ثبت شد', scheduled: 'زمان‌بندی شد', done: 'انجام شد', cancelled: 'لغو شد' }
export function Service() {
  const { token, user } = useAuth()
  const [f, setF] = useState({ kind: 'install', name: '', phone: '', city: '', address: '', device: '', description: '', preferredDate: '', warrantyCode: '' })
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState(null), [mine, setMine] = useState([]), [track, setTrack] = useState({ code: '', phone: '' }), [tr, setTr] = useState(null)
  useEffect(() => { if (token) api('/api/service/mine', { token }).then(setMine).catch(() => {}) }, [token, done])
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try { setDone(await api('/api/service', { method: 'POST', token: token || undefined, body: Object.fromEntries(Object.entries(f).filter(([, x]) => x !== '')) })) } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  const doTrack = async (e) => { e.preventDefault(); setTr(null); setErr(''); try { setTr(await api(`/api/service/track?code=${encodeURIComponent(track.code.trim().toUpperCase())}&phone=${encodeURIComponent(track.phone.trim())}`)) } catch (x) { setErr(x.message) } }
  const R = ({ r }) => <div role="status" className="space-y-1 rounded-lg bg-snow p-3 text-[13px]"><p>کد پیگیری: <strong dir="ltr" className="text-primary">{r.code}</strong> — {r.kindText} {r.device}</p><p>وضعیت: <strong>{S_ST[r.status]}</strong>{r.scheduledAt && ` — مراجعه: ${r.scheduledAt}`}<span className="text-subtle"> ({faDate(r.createdAt)})</span></p>{r.adminNote && <p>توضیح: {r.adminNote}</p>}</div>
  return (
    <>
      <PageTitle sub="نصب، تعمیر و سرویس دوره‌ای پکیج، آبگرمکن، پمپ و رادیاتور.">درخواست نصب و تعمیر</PageTitle>
      <Container className="pb-10"><div className="mx-auto max-w-xl space-y-6">
        <section className={box}>
          {done ? <><R r={done} /><p className="text-[12px] text-muted">همکاران ما برای هماهنگی تماس می‌گیرند.</p><Button variant="outline" onClick={() => setDone(null)}>درخواست جدید</Button></> : (
            <form onSubmit={submit} noValidate className="space-y-2">
              <label className="block text-[13px]">نوع خدمت<select value={f.kind} onChange={set('kind')} className={inp}>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
              {!user && <div className="grid gap-2 sm:grid-cols-2"><input aria-label="نام" placeholder="نام" value={f.name} onChange={set('name')} className={inp} /><input aria-label="موبایل" dir="ltr" inputMode="tel" placeholder="موبایل" value={f.phone} onChange={set('phone')} className={inp} /></div>}
              <input aria-label="شهر" placeholder="شهر" value={f.city} onChange={set('city')} className={inp} />
              <textarea aria-label="آدرس" rows={2} placeholder="آدرس کامل محل نصب/تعمیر" value={f.address} onChange={set('address')} className="w-full rounded-md border border-silver p-3 text-[14px]" />
              <input aria-label="دستگاه" placeholder="دستگاه و مدل (مثلاً پکیج ۲۴ کیلووات)" value={f.device} onChange={set('device')} className={inp} />
              <textarea aria-label="توضیحات" rows={3} placeholder="شرح خرابی یا نیاز (اختیاری)" value={f.description} onChange={set('description')} className="w-full rounded-md border border-silver p-3 text-[14px]" />
              <label className="block text-[13px]">تاریخ مناسب (اختیاری)<input type="date" aria-label="تاریخ مناسب" value={f.preferredDate} onChange={set('preferredDate')} className={inp} /></label>
              <input aria-label="کد گارانتی" dir="ltr" placeholder="کد گارانتی (اختیاری)" value={f.warrantyCode} onChange={(e) => setF({ ...f, warrantyCode: e.target.value.toUpperCase() })} className={inp} />
              {err && <p role="alert" className="text-[13px] text-primary">{err}</p>}
              <Button type="submit" disabled={busy}>{busy ? 'لطفاً صبر کنید…' : 'ثبت درخواست'}</Button>
            </form>)}
        </section>
        {mine.length > 0 && <section className="space-y-2"><h2 className="text-[15px] font-semibold">درخواست‌های من</h2>{mine.map((r) => <R key={r.id} r={r} />)}</section>}
        <section className={box}>
          <h2 className="text-[15px] font-semibold">پیگیری درخواست</h2>
          <form onSubmit={doTrack} noValidate className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]"><input aria-label="کد پیگیری خدمات" dir="ltr" placeholder="SV100001" value={track.code} onChange={(e) => setTrack({ ...track, code: e.target.value })} className={inp} /><input aria-label="موبایل پیگیری خدمات" dir="ltr" inputMode="tel" placeholder="موبایل" value={track.phone} onChange={(e) => setTrack({ ...track, phone: e.target.value })} className={inp} /><Button type="submit" variant="outline">پیگیری</Button></form>
          {tr && <R r={tr} />}
        </section>
      </div></Container>
    </>
  )
}
