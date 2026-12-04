import { useEffect, useMemo, useState } from 'react'
import { Link } from '../router.jsx'
import { api } from '../api/client.js'
import { btn, fa, Pill } from './kit.jsx'

// داشبورد مدیریتی (کارت ۴.۱): همهٔ اعداد از /api/admin/dashboard (داده واقعی سفارش‌ها) و /api/admin/stats می‌آیند.
// «فروش» = جمع مبلغ سفارش‌های غیرلغوشده؛ روزها به وقت تهران است.

const TZ = 'Asia/Tehran'
const DAY = 86_400_000
const statusFa = { pending: 'در انتظار تأیید', confirmed: 'تأیید شده', shipped: 'ارسال شده', delivered: 'تحویل شده', cancelled: 'لغو شده' }
const tone = { pending: 'gold', confirmed: 'blue', shipped: 'blue', delivered: 'green', cancelled: 'red' }

// امروز به وقت تهران به‌صورت YYYY-MM-DD
const todayTehran = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const shiftDay = (s, n) => new Date(Date.parse(`${s}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)
const fmtDay = (s, opt = { month: 'short', day: 'numeric' }) => new Date(`${s}T00:00:00Z`).toLocaleDateString('fa-IR', { ...opt, timeZone: 'UTC' })
const fmtFull = (s) => fmtDay(s, { year: 'numeric', month: 'long', day: 'numeric' })

const PRESETS = [['today', 'امروز', 0], ['7', '۷ روز اخیر', 6], ['30', '۳۰ روز اخیر', 29]]

function Delta({ cur, prev }) {
  if (!prev && !cur) return <span className="text-[11px] text-subtle">بدون تغییر</span>
  if (!prev) return <span className="text-[11px] text-subtle">بازهٔ قبل داده نداشت</span>
  const p = Math.round(((cur - prev) / prev) * 100)
  if (p === 0) return <span className="text-[11px] text-subtle">بدون تغییر نسبت به بازهٔ قبل</span>
  return <span className={`text-[11px] ${p > 0 ? 'text-green-800' : 'text-primary'}`}>{p > 0 ? '▲ ' : '▼ '}{fa(Math.abs(p))}٪ {p > 0 ? 'بیشتر' : 'کمتر'} از بازهٔ قبل</span>
}

function Kpi({ label, value, unit, cur, prev, note }) {
  return (
    <li className="rounded-xl bg-white p-4 shadow-raised">
      <p className="text-[12px] text-muted">{label}</p>
      <p className="mt-1 text-[22px] font-bold leading-tight">{value}{unit && <span className="ms-1 text-[12px] font-normal text-muted">{unit}</span>}</p>
      <div className="mt-1 min-h-4">{cur !== undefined ? <Delta cur={cur} prev={prev} /> : <span className="text-[11px] text-subtle">{note}</span>}</div>
    </li>
  )
}

// نمودار میله‌ای فروش روزانه (SVG ساده بدون کتابخانه)؛ از راست به چپ = قدیمی به جدید
function SalesChart({ daily }) {
  const W = 640, H = 180, PAD = 6
  const max = Math.max(1, ...daily.map((d) => d.sales))
  const n = daily.length
  const slot = (W - PAD * 2) / n
  const bw = Math.max(2, slot * 0.7)
  const total = daily.reduce((a, d) => a + d.sales, 0)
  const labelEvery = Math.max(1, Math.ceil(n / 6))
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H + 22}`} role="img" aria-label={`نمودار فروش روزانه؛ جمع ${fa(total)} تومان در ${fa(n)} روز`} className="h-auto w-full">
        <line x1="0" x2={W} y1={H} y2={H} stroke="#CCCCCC" />
        {daily.map((d, i) => {
          const h = d.sales ? Math.max(2, (d.sales / max) * (H - 10)) : 0
          const x = W - PAD - (i + 1) * slot + (slot - bw) / 2
          return (
            <g key={d.day}>
              <rect x={x} y={H - h} width={bw} height={h} rx="2" fill="#A40D19"><title>{`${fmtFull(d.day)}: ${fa(d.sales)} تومان، ${fa(d.orders)} سفارش`}</title></rect>
              {i % labelEvery === 0 && <text x={x + bw / 2} y={H + 15} textAnchor="middle" fontSize="10" fill="#545454">{fmtDay(d.day)}</text>}
            </g>
          )
        })}
      </svg>
      <details className="mt-2 text-[12px]">
        <summary className="cursor-pointer text-primary">نمایش جدول روزانه</summary>
        <div className="mt-2 max-h-64 overflow-auto rounded-md border border-silver">
          <table className="w-full text-start">
            <thead className="sticky top-0 bg-snow text-muted"><tr><th scope="col" className="px-3 py-2 text-start font-medium">روز</th><th scope="col" className="px-3 py-2 text-start font-medium">سفارش</th><th scope="col" className="px-3 py-2 text-start font-medium">فروش (تومان)</th></tr></thead>
            <tbody>{[...daily].reverse().map((d) => <tr key={d.day} className="border-t border-silver/60"><td className="px-3 py-1.5">{fmtFull(d.day)}</td><td className="px-3 py-1.5">{fa(d.orders)}</td><td className="px-3 py-1.5">{fa(d.sales)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  )
}

export default function Dashboard({ token, tick }) {
  const [preset, setPreset] = useState('30')
  const [custom, setCustom] = useState({ from: '', to: '' })
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(true)
  const [s, setS] = useState(null)

  // بازهٔ درخواست: پیش‌فرض‌ها یا بازهٔ دلخواه (فقط وقتی هر دو تاریخ و ترتیبشان درست باشد)
  const range = useMemo(() => {
    if (preset === 'custom') return custom.from && custom.to && custom.from <= custom.to ? custom : null
    const days = PRESETS.find((p) => p[0] === preset)[2]
    const to = todayTehran()
    return { from: shiftDay(to, -days), to }
  }, [preset, custom, tick])
  const customInvalid = preset === 'custom' && custom.from && custom.to && custom.from > custom.to

  useEffect(() => {
    if (!range) return
    let stale = false
    setLoading(true); setErr('')
    api(`/api/admin/dashboard?from=${range.from}&to=${range.to}`, { token, fresh: true })
      .then((d) => { if (!stale) setData(d) })
      .catch((e) => { if (!stale) setErr(e.message) })
      .finally(() => { if (!stale) setLoading(false) })
    return () => { stale = true }
  }, [range, token])

  useEffect(() => { api('/api/admin/stats', { token, fresh: true }).then(setS).catch(() => setS(null)) }, [token, tick])

  const t = data?.totals, p = data?.previousTotals
  const ops = s && [
    ['محصولات', s.products, 'products'], ['کل سفارش‌ها', s.orders, 'orders'], ['سفارش در انتظار', s.pendingOrders, 'orders'],
    ['پیام جدید', s.unhandledMessages, 'messages'], ['نظر در انتظار تأیید', s.pendingReviews, 'reviews'], ['کاربران', s.users, null],
    ['کالای کم‌موجودی', s.lowStock, 'products'], ['کالای ناموجود', s.outOfStock, 'products'],
  ]

  return (
    <section aria-labelledby="d-h">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 id="d-h" className="text-[20px] font-semibold">داشبورد</h1>
        <div role="group" aria-label="بازهٔ زمانی گزارش" className="flex flex-wrap items-center gap-2">
          {PRESETS.map(([k, l]) => <button key={k} type="button" aria-pressed={preset === k} onClick={() => setPreset(k)} className={`${btn.ghost} h-9 ${preset === k ? '!border-charcoal !bg-charcoal !text-white' : ''}`}>{l}</button>)}
          <button type="button" aria-pressed={preset === 'custom'} onClick={() => setPreset('custom')} className={`${btn.ghost} h-9 ${preset === 'custom' ? '!border-charcoal !bg-charcoal !text-white' : ''}`}>بازهٔ دلخواه</button>
        </div>
      </div>

      {/* هشدار کمبود (کارت ۴.۲): از همان شمارش واقعی /api/admin/stats می‌آید */}
      {s && s.lowStock > 0 && (
        <div role="alert" className="mb-4 rounded-xl border border-gold bg-gold/20 p-3 text-[13px] leading-6">
          <b>{fa(s.lowStock)}</b> کالا به آستانهٔ کم‌موجودی رسیده است؛ موجودی آن‌ها را بررسی کنید.
          <Link to="/admin/inventory/" className="ms-2 text-primary underline">مشاهدهٔ گزارش موجودی</Link>
        </div>
      )}

      {/* هشدار سلامت منبع نرخ (کارت ۴.۱۰): شکست پیاپی یا نرخِ قدیمی — قیمت‌ها با آخرین نرخ موفق ثابت می‌مانند */}
      {s?.rateProblem && (
        <div role="alert" className="mb-4 rounded-xl border border-gold bg-gold/20 p-3 text-[13px] leading-6">
          {s.rateProblem}
          <Link to="/admin/rate/" className="ms-2 text-primary underline">بخش نرخ دلار</Link>
        </div>
      )}

      {preset === 'custom' && (
        <div className="mb-4 flex flex-wrap items-end gap-3 rounded-xl bg-white p-3 shadow-raised">
          <label className="text-[12px] text-muted"><span className="mb-1 block">از تاریخ</span><input type="date" dir="ltr" value={custom.from} max={custom.to || undefined} onChange={(e) => setCustom({ ...custom, from: e.target.value })} className="h-9 rounded-md border border-silver bg-white px-2 text-[13px] text-ink" /></label>
          <label className="text-[12px] text-muted"><span className="mb-1 block">تا تاریخ</span><input type="date" dir="ltr" value={custom.to} min={custom.from || undefined} onChange={(e) => setCustom({ ...custom, to: e.target.value })} className="h-9 rounded-md border border-silver bg-white px-2 text-[13px] text-ink" /></label>
          <p className="text-[12px] text-subtle">حداکثر ۳۶۶ روز</p>
          {customInvalid && <p role="alert" className="w-full text-[12px] text-primary">تاریخ شروع نباید بعد از تاریخ پایان باشد.</p>}
        </div>
      )}
      {preset === 'custom' && !range && !customInvalid && <p className="mb-4 text-[13px] text-muted">برای دیدن گزارش، هر دو تاریخ را انتخاب کنید.</p>}

      {err && <p role="alert" className="mb-4 rounded-md bg-red-50 p-3 text-[13px] text-primary">{err}</p>}
      {loading && !data && !err && range && <p role="status" className="text-muted">در حال بارگذاری گزارش…</p>}

      {data && range && (
        <div aria-busy={loading} className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
          <p className="mb-3 text-[12px] text-subtle">
            گزارش {fmtFull(data.range.from)}{data.range.from !== data.range.to && <> تا {fmtFull(data.range.to)}</>} ({fa(data.range.days)} روز، به وقت تهران) — «فروش» جمع سفارش‌های غیرلغوشده است.
          </p>

          {!data.hasData ? (
            <div className="rounded-xl bg-white p-8 text-center shadow-raised">
              <p className="text-[15px] font-semibold">در این بازه سفارشی ثبت نشده است.</p>
              <p className="mt-1 text-[13px] text-muted">بازهٔ دیگری را انتخاب کنید یا منتظر ثبت سفارش بمانید. اعداد این صفحه فقط از سفارش‌های واقعی سیستم می‌آیند.</p>
            </div>
          ) : (
            <>
              <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Kpi label="مجموع فروش" value={fa(t.sales)} unit="تومان" cur={t.sales} prev={p.sales} />
                <Kpi label="تعداد سفارش" value={fa(t.orders)} cur={t.orders} prev={p.orders} />
                <Kpi label="میانگین ارزش سفارش" value={fa(t.avgOrder)} unit="تومان" cur={t.avgOrder} prev={p.avgOrder} />
                <Kpi label="سفارش‌های پرداخت‌شده" value={fa(t.paidOrders)} note={`${fa(t.paidSales)} تومان`} />
              </ul>
              <p className="mt-2 text-[11px] text-subtle">مقایسه با بازهٔ هم‌اندازهٔ قبل ({fmtFull(data.previousRange.from)} تا {fmtFull(data.previousRange.to)}). سفارش‌های لغوشده در این بازه: {fa(t.cancelledOrders)}.</p>

              <div className="mt-4 rounded-xl bg-white p-4 shadow-raised">
                <h2 className="mb-2 text-[14px] font-semibold">فروش روزانه (تومان)</h2>
                <SalesChart daily={data.daily} />
              </div>

              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <div className="rounded-xl bg-white p-4 shadow-raised">
                  <h2 className="mb-2 text-[14px] font-semibold">وضعیت سفارش‌ها</h2>
                  <ul className="divide-y divide-silver/60 text-[13px]">
                    {data.statuses.map((r) => (
                      <li key={r.status} className="flex items-center justify-between gap-2 py-2">
                        <Pill tone={tone[r.status]}>{statusFa[r.status]}</Pill>
                        <span>{fa(r.count)} سفارش <span className="text-subtle">— {fa(r.amount)} تومان</span></span>
                      </li>))}
                  </ul>
                </div>
                <div className="rounded-xl bg-white p-4 shadow-raised">
                  <h2 className="mb-2 text-[14px] font-semibold">پرفروش‌ترین محصولات</h2>
                  {data.topProducts.length === 0 ? <p className="text-[13px] text-muted">موردی وجود ندارد.</p> : (
                    <ol className="divide-y divide-silver/60 text-[13px]">
                      {data.topProducts.map((x, i) => (
                        <li key={`${x.productId ?? 'n'}-${i}`} className="flex items-start justify-between gap-3 py-2">
                          <span className="min-w-0"><span className="text-subtle">{fa(i + 1)}. </span>{x.name}</span>
                          <span className="shrink-0 text-end">{fa(x.qty)} عدد<br /><span className="text-[11px] text-subtle">{fa(x.revenue)} تومان</span></span>
                        </li>))}
                    </ol>)}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {ops && (
        <div className="mt-8">
          <h2 className="mb-3 text-[14px] font-semibold">وضعیت عملیاتی (همین لحظه)</h2>
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">{ops.map(([l, n, to]) => (
            <li key={l} className="rounded-xl bg-white p-4 shadow-raised">
              <p className="text-[12px] text-muted">{l}</p><p className="mt-1 text-[22px] font-bold">{fa(n)}</p>
              {to && <Link to={`/admin/${to}/`} className="text-[12px] text-primary hover:underline">مشاهده</Link>}
            </li>))}</ul>
        </div>
      )}
    </section>
  )
}
