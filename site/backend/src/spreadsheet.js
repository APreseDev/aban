import zlib from 'node:zlib'
import { normDigits } from './validate.js'

// خواندن لیست متریال از فایل .xlsx یا .csv بدون هیچ کتابخانهٔ خارجی.
// .xlsx یک فایل zip از XML است؛ فقط همان‌قدر خوانده می‌شود که لازم است (برگهٔ اول، رشته‌های مشترک، عدد/متن).
// محدودیت‌ها برای امنیت: حجم بازشدهٔ هر بخش، تعداد ردیف/ستون و پذیرفتن نشدن zip های خراب (zip bomb با maxOutputLength).
const MAX_INFLATED = 20 * 1024 * 1024
export const MAX_ROWS = 1000
const MAX_COLS = 30

export class SheetError extends Error {}

function zipEntries(buf) {
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) throw new SheetError('فایل اکسل معتبر نیست.')
  const count = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16)
  if (count > 2000) throw new SheetError('فایل اکسل معتبر نیست.')
  const out = new Map()
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new SheetError('فایل اکسل معتبر نیست.')
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42)
    const name = buf.toString('utf8', p + 46, p + 46 + nlen)
    out.set(name, { method, csize, off })
    p += 46 + nlen + elen + clen
  }
  return out
}
function readEntry(buf, e) {
  if (e.off + 30 > buf.length || buf.readUInt32LE(e.off) !== 0x04034b50) throw new SheetError('فایل اکسل معتبر نیست.')
  const start = e.off + 30 + buf.readUInt16LE(e.off + 26) + buf.readUInt16LE(e.off + 28)
  const data = buf.subarray(start, start + e.csize)
  try {
    if (e.method === 0) return data.toString('utf8')
    if (e.method === 8) return zlib.inflateRawSync(data, { maxOutputLength: MAX_INFLATED }).toString('utf8')
  } catch { throw new SheetError('فایل اکسل خراب یا بیش از حد بزرگ است.') }
  throw new SheetError('نوع فشرده‌سازی فایل اکسل پشتیبانی نمی‌شود.')
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, g) => {
  if (g[0] === '#') { const n = g[1].toLowerCase() === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '' }
  return ENT[g.toLowerCase()]
})
const textOf = (xml) => { let t = ''; for (const m of xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) t += m[1]; return decode(t) }
const colIndex = (ref) => { let n = 0; for (const ch of /^[A-Z]+/i.exec(ref)?.[0] || 'A') n = n * 26 + (ch.toUpperCase().charCodeAt(0) - 64); return n - 1 }

export function parseXlsx(buf) {
  const files = zipEntries(buf)
  const sheetNames = [...files.keys()].filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/\d+/g).pop(), 10) - parseInt(b.match(/\d+/g).pop(), 10))
  if (!sheetNames.length) throw new SheetError('برگهٔ اطلاعات در فایل اکسل پیدا نشد.')
  const shared = []
  if (files.has('xl/sharedStrings.xml')) for (const m of readEntry(buf, files.get('xl/sharedStrings.xml')).matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)) shared.push(textOf(m[1]))
  const xml = readEntry(buf, files.get(sheetNames[0]))
  const rows = []
  for (const rm of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    if (rows.length >= MAX_ROWS + 5) break
    const row = []
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], body = cm[2] || ''
      const ref = /\br="([A-Z]+\d+)"/i.exec(attrs)?.[1]
      const ci = ref ? colIndex(ref) : row.length
      if (ci >= MAX_COLS) continue
      const t = /\bt="(\w+)"/.exec(attrs)?.[1]
      const vv = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1]
      let val = ''
      if (t === 's') val = shared[parseInt(vv, 10)] ?? ''
      else if (t === 'inlineStr') val = textOf(body)
      else if (vv != null) val = decode(vv)
      row[ci] = String(val).trim()
    }
    rows.push(Array.from(row, (x) => x ?? ''))
  }
  return rows
}

// CSV/TSV (جداکننده: , ; یا tab)؛ فیلد با «"» و کاراکتر BOM پشتیبانی می‌شود
export function parseCsv(text) {
  const t = text.replace(/^﻿/, '')
  const first = t.split(/\r?\n/, 1)[0] || ''
  const delim = [',', ';', '\t', '،'].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0]
  const rows = []
  let row = [], cur = '', q = false
  for (let i = 0; i < t.length && rows.length < MAX_ROWS + 5; i++) {
    const c = t[i]
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++ } else q = false } else cur += c }
    else if (c === '"') q = true
    else if (c === delim) { row.push(cur.trim()); cur = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cur.trim()); cur = ''; rows.push(row.slice(0, MAX_COLS)); row = [] }
    else cur += c
  }
  if (cur || row.length) { row.push(cur.trim()); rows.push(row.slice(0, MAX_COLS)) }
  return rows
}

export function parseSpreadsheet(buf) {
  if (!buf?.length) throw new SheetError('فایلی ارسال نشده است.')
  return buf.length > 3 && buf[0] === 0x50 && buf[1] === 0x4b ? parseXlsx(buf) : parseCsv(buf.toString('utf8'))
}

const H_NAME = /نام|شرح|کالا|محصول|متریال|مصالح|عنوان|name|item|desc|product/i
const H_QTY = /تعداد|مقدار|qty|quantity|count|amount/i
const H_SKU = /کد|sku|code|part/i
const H_UNIT = /واحد|unit/i
const clean = (x) => normDigits(String(x ?? '')).replace(/[٫]/g, '.').replace(/[٬,،\s]/g, '')

// ردیف‌های خام → [{ row, name, sku, qty, unit }]. سرستون (نام/تعداد/کد) خودکار تشخیص داده می‌شود؛ بدون سرستون: ستون اول نام و دوم تعداد.
export function extractMaterialRows(rows) {
  let head = -1, ci = { name: 0, qty: 1, sku: -1, unit: -1 }
  for (let i = 0; i < Math.min(rows.length, 6); i++) {
    const r = rows[i] || []
    const hasName = r.findIndex((c) => H_NAME.test(c || '') && !/^\d+$/.test(c))
    const hasQty = r.findIndex((c) => H_QTY.test(c || ''))
    if (hasName >= 0 && hasQty >= 0 && hasName !== hasQty) { head = i; ci = { name: hasName, qty: hasQty, sku: r.findIndex((c, k) => k !== hasName && k !== hasQty && H_SKU.test(c || '') && !H_NAME.test(c || '')), unit: r.findIndex((c) => H_UNIT.test(c || '')) }; break }
  }
  const out = []
  for (let i = head + 1; i < rows.length && out.length < MAX_ROWS; i++) {
    const r = rows[i] || []
    const name = String(r[ci.name] ?? '').trim()
    const sku = ci.sku >= 0 ? String(r[ci.sku] ?? '').trim() : ''
    if (!name && !sku) continue
    const qraw = clean(r[ci.qty])
    const qty = /^\d+(\.\d+)?$/.test(qraw) ? Math.ceil(parseFloat(qraw)) : (qraw === '' ? 1 : NaN)
    out.push({ row: i + 1, name: name.slice(0, 200), sku: sku.slice(0, 60), qty: Number.isFinite(qty) && qty > 0 ? Math.min(qty, 1_000_000) : 1, qtyValid: Number.isFinite(qty) && qty > 0, unit: ci.unit >= 0 ? String(r[ci.unit] ?? '').trim().slice(0, 20) : '' })
  }
  return out
}
