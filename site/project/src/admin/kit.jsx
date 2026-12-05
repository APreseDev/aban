import { useEffect, useRef, useState } from 'react'
import { assetUrl, uploadImage } from '../api/client.js'

export const fa = (n) => Number(n ?? 0).toLocaleString('fa-IR')
export const faDate = (s) => { try { return new Date(s.replace(' ', 'T') + (s.includes('Z') || s.includes('+') ? '' : 'Z')).toLocaleDateString('fa-IR') } catch { return s } }

const inputCls = 'h-9 w-full rounded-md border border-silver bg-white px-2.5 text-[13px] text-ink outline-none focus:border-charcoal focus:ring-1 focus:ring-charcoal disabled:bg-snow'
export const btn = {
  primary: 'inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-gold px-3.5 text-[13px] font-semibold text-ink hover:brightness-95 disabled:opacity-50',
  dark: 'inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-charcoal px-3.5 text-[13px] font-medium text-white hover:bg-ink disabled:opacity-50',
  ghost: 'inline-flex h-8 items-center justify-center rounded-md border border-silver bg-white px-2.5 text-[12px] text-ink hover:bg-snow disabled:opacity-50',
  danger: 'inline-flex h-8 items-center justify-center rounded-md border border-primary/40 bg-white px-2.5 text-[12px] text-primary hover:bg-primary hover:text-white disabled:opacity-50',
}

export function Field({ label, error, hint, children, className = '' }) {
  return (
    <label className={`block text-[12px] font-medium text-muted ${className}`}>
      <span className="mb-1 block">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-[11px] font-normal text-subtle">{hint}</span>}
      {error && <span role="alert" className="mt-1 block text-[11px] font-normal text-primary">{error}</span>}
    </label>
  )
}
// «w-full» پیش‌فرض فقط وقتی اعمال شود که کلاس عرض دیگری (w-24 و…) داده نشده باشد؛
// برنده را ترتیب کلاس‌ها در CSS تولیدشده تعیین می‌کند، نه ترتیب در رشتهٔ کلاس — پس حذف می‌کنیم.
const withWidth = (cls, extra) => (/(^|\s)w-(?!full)/.test(extra || '') ? cls.replace(' w-full', '') : cls)
export const Input = (p) => <input {...p} className={`${withWidth(inputCls, p.className)} ${p.className || ''}`} />
export const Select = ({ children, ...p }) => <select {...p} className={`${withWidth(inputCls, p.className)} ${p.className || ''}`}>{children}</select>
export const Textarea = (p) => <textarea rows={3} {...p} className={`${withWidth(inputCls, p.className)} h-auto py-2 ${p.className || ''}`} />
export function Check({ label, ...p }) {
  return <label className="flex items-center gap-2 text-[13px] text-ink"><input type="checkbox" {...p} className="size-4 accent-[#A40D19]" />{label}</label>
}

export function Modal({ title, onClose, children, wide }) {
  const ref = useRef(null)
  useEffect(() => {
    const prev = document.activeElement
    ref.current?.focus()
    const f = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', f)
    return () => { document.removeEventListener('keydown', f); prev?.focus?.() }
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-3" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={`max-h-[92vh] w-full overflow-auto rounded-xl bg-white shadow-raised outline-none ${wide ? 'max-w-3xl' : 'max-w-xl'}`}>
        <div className="sticky top-0 flex items-center justify-between border-b border-silver bg-white px-4 py-3">
          <h2 className="text-[16px] font-semibold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="بستن" className="grid size-8 place-items-center rounded-md hover:bg-snow">✕</button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  )
}

export function Toast({ toast }) {
  if (!toast) return null
  return <div role="status" className={`fixed bottom-4 start-4 z-[60] rounded-md px-4 py-2.5 text-[13px] text-white shadow-raised ${toast.err ? 'bg-primary' : 'bg-charcoal'}`}>{toast.msg}</div>
}
export function useToast() {
  const [toast, set] = useState(null)
  const t = useRef(0)
  const show = (msg, err = false) => { set({ msg, err }); clearTimeout(t.current); t.current = setTimeout(() => set(null), 3500) }
  useEffect(() => () => clearTimeout(t.current), [])
  return [toast, show]
}

export const Table = ({ head, children, empty }) => (
  <div className="overflow-x-auto rounded-xl bg-white shadow-raised">
    <table className="w-full min-w-[640px] text-start text-[13px]">
      <thead className="bg-snow text-[12px] text-muted"><tr>{head.map((h) => <th key={h} scope="col" className="px-3 py-2.5 text-start font-medium">{h}</th>)}</tr></thead>
      <tbody className="[&>tr]:border-t [&>tr]:border-silver/60 [&_td]:px-3 [&_td]:py-2.5 [&_td]:align-middle">{children}</tbody>
    </table>
    {empty && <p className="p-6 text-center text-muted">موردی وجود ندارد.</p>}
  </div>
)

export function Pill({ tone = 'gray', children }) {
  const c = { gray: 'bg-snow text-subtle', green: 'bg-green-100 text-green-800', red: 'bg-red-100 text-primary', gold: 'bg-gold/30 text-ink', blue: 'bg-blue-100 text-blue-800' }[tone]
  return <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${c}`}>{children}</span>
}

// انتخاب/آپلود تصویر: آدرس دستی یا آپلود (فقط PNG/JPG/WebP/GIF تا ۳ مگابایت)
export function ImageField({ label, value, onChange, token, error }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const pick = async (e) => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    setBusy(true); setErr('')
    try { onChange(await uploadImage(f, token)) } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  return (
    <Field label={label} error={error || err} hint="آدرس تصویر را بنویسید یا فایل (PNG/JPG/WebP/GIF، حداکثر ۳ مگابایت) آپلود کنید.">
      <div className="flex items-center gap-2">
        {value ? <img src={assetUrl(value)} alt="" className="size-12 shrink-0 rounded-md border border-silver bg-snow object-cover" /> : <span className="size-12 shrink-0 rounded-md border border-dashed border-silver" />}
        <Input dir="ltr" value={value || ''} onChange={(e) => onChange(e.target.value)} placeholder="/uploads/… یا /slides/…" />
        <span className={`${btn.ghost} relative shrink-0 cursor-pointer overflow-hidden`}>{busy ? '…' : 'آپلود'}
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={pick} disabled={busy} aria-label={`آپلود ${label}`} className="absolute inset-0 cursor-pointer opacity-0" />
        </span>
      </div>
    </Field>
  )
}
