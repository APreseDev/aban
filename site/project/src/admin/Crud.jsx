import { useCallback, useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { btn, Field, Input, Select, Textarea, Check, Modal, Table, Pill, ImageField } from './kit.jsx'

// جدول + فرم عمومی برای اسلایدها، بنرها، دسته‌ها و برندها.
// cfg: { title, path, list(items)->rows, columns:[{h, cell(item)}], fields:[{key,label,type,options,hint}], blank, toBody(form), fromItem(item) }
export default function Crud({ cfg, token, toast, onChanged }) {
  const [items, setItems] = useState(null)
  const [edit, setEdit] = useState(null) // {id?, form}
  const [errs, setErrs] = useState({})
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try { setItems(cfg.load ? await cfg.load(token) : await api(cfg.path, { token })) } catch (e) { toast(e.message, true); setItems([]) }
  }, [cfg, token, toast])
  useEffect(() => { load() }, [load])

  const open = (it) => { setErrs({}); setEdit(it ? { id: it.id, form: cfg.fromItem ? cfg.fromItem(it) : { ...it } } : { form: { ...cfg.blank } }) }
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setErrs({})
    try {
      await api(edit.id ? `${cfg.path}/${edit.id}` : cfg.path, { method: edit.id ? 'PUT' : 'POST', token, body: cfg.toBody(edit.form) })
      toast('ذخیره شد.'); setEdit(null); await load(); onChanged?.()
    } catch (x) { setErrs(x.details || {}); toast(x.message, true) } finally { setBusy(false) }
  }
  const del = async (it) => {
    if (!window.confirm('این مورد حذف شود؟')) return
    try { await api(`${cfg.path}/${it.id}`, { method: 'DELETE', token }); toast('حذف شد.'); await load(); onChanged?.() } catch (x) { toast(x.message, true) }
  }
  const toggle = async (it) => {
    try { await api(`${cfg.path}/${it.id}`, { method: 'PUT', token, body: cfg.toBody({ ...(cfg.fromItem ? cfg.fromItem(it) : it), active: !it.active }) }); await load(); onChanged?.() } catch (x) { toast(x.message, true) }
  }
  const set = (k, v) => setEdit((s) => ({ ...s, form: { ...s.form, [k]: v } }))

  return (
    <section aria-labelledby="crud-h">
      <div className="mb-4 flex items-center justify-between">
        <h1 id="crud-h" className="text-[20px] font-semibold">{cfg.title}</h1>
        <button type="button" className={btn.primary} onClick={() => open(null)}>+ افزودن</button>
      </div>
      {cfg.note && <p className="mb-3 rounded-md bg-gold/20 p-3 text-[12px] text-ink">{cfg.note}</p>}
      {items === null ? <p role="status" className="text-muted">در حال بارگذاری…</p> : (
        <Table head={[...cfg.columns.map((c) => c.h), 'عملیات']} empty={!items.length}>
          {items.map((it) => (
            <tr key={it.id}>
              {cfg.columns.map((c) => <td key={c.h}>{c.cell(it)}</td>)}
              <td><div className="flex flex-wrap gap-1.5">
                {'active' in it && <button type="button" className={btn.ghost} onClick={() => toggle(it)}>{it.active ? 'غیرفعال' : 'فعال‌سازی'}</button>}
                <button type="button" className={btn.ghost} onClick={() => open(it)}>ویرایش</button>
                <button type="button" className={btn.danger} onClick={() => del(it)}>حذف</button>
              </div></td>
            </tr>
          ))}
        </Table>
      )}
      {edit && (
        <Modal title={`${edit.id ? 'ویرایش' : 'افزودن'} — ${cfg.single}`} onClose={() => setEdit(null)}>
          <form onSubmit={save} className="grid gap-3 sm:grid-cols-2" noValidate>
            {cfg.fields.filter((f) => !(edit.id && f.createOnly)).map((f) => {
              const val = edit.form[f.key]
              const wide = f.wide ? 'sm:col-span-2' : ''
              if (f.type === 'image') return <div key={f.key} className="sm:col-span-2"><ImageField label={f.label} value={val} onChange={(v) => set(f.key, v)} token={token} error={errs[f.key]} /></div>
              if (f.type === 'check') return <div key={f.key} className={wide}><Check label={f.label} checked={!!val} onChange={(e) => set(f.key, e.target.checked)} /></div>
              return (
                <Field key={f.key} label={f.label} hint={f.hint} error={errs[f.key]} className={wide}>
                  {f.type === 'select' ? <Select value={val ?? ''} onChange={(e) => set(f.key, e.target.value)}>{f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
                    : f.type === 'textarea' ? <Textarea value={val ?? ''} onChange={(e) => set(f.key, e.target.value)} />
                    : <Input type={f.type || 'text'} dir={f.ltr ? 'ltr' : undefined} value={val ?? ''} onChange={(e) => set(f.key, e.target.value)} />}
                </Field>
              )
            })}
            <div className="flex justify-end gap-2 sm:col-span-2">
              <button type="button" className={btn.ghost} onClick={() => setEdit(null)}>انصراف</button>
              <button type="submit" className={btn.primary} disabled={busy}>{busy ? 'در حال ذخیره…' : 'ذخیره'}</button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  )
}
export { Pill }
