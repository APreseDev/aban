// آدرس API: در توسعه با پروکسی Vite (vite.config.js) خالی می‌ماند؛ در production آدرس کامل بک‌اند را با VITE_API_URL بدهید.
const BASE = (import.meta.env?.VITE_API_URL || '').replace(/\/$/, '')

// آدرس کامل فایل‌های آپلودشده (/uploads/...) یا تصاویر public
export const assetUrl = (u) => (u && u.startsWith('/uploads/') ? BASE + u : u)

export class ApiError extends Error {
  constructor(status, message, details) { super(message); this.status = status; this.details = details }
}

// fresh: true ⇒ مرورگر پیش از استفاده از کش، با سرور دوباره‌سنجی می‌کند (برای پنل مدیریت و موجودی سبد)
export async function api(path, { method = 'GET', body, token, timeout = 6000, headers, fresh } = {}) {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeout)
  try {
    const res = await fetch(BASE + path, {
      method, signal: ctrl.signal, ...(fresh ? { cache: 'no-cache' } : {}),
      headers: { ...headers, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    const text = await res.text()
    let data = null
    try { data = text ? JSON.parse(text) : null } catch { /* پاسخ غیر JSON (مثلاً صفحه خطای پروکسی) */ }
    if (!res.ok) throw new ApiError(res.status, data?.error || 'خطا در ارتباط با سرور.', data?.details)
    if (text && data === null) throw new ApiError(502, 'پاسخ سرور نامعتبر است.')
    return data
  } catch (e) {
    if (e instanceof ApiError) throw e
    throw new ApiError(0, 'ارتباط با سرور برقرار نشد.')
  } finally { clearTimeout(t) }
}

// آپلود تصویر (فقط مدیر): بدنه خام با Content-Type تصویر؛ پاسخ {url}
export async function uploadDoc(file, token) {
  if (file.size > 15 * 1024 * 1024) throw new ApiError(413, 'حجم فایل باید کمتر از ۱۵ مگابایت باشد.')
  let res
  try { res = await fetch(BASE + '/api/admin/upload-doc', { method: 'POST', headers: { 'Content-Type': 'application/pdf', Authorization: `Bearer ${token}` }, body: file }) } catch { throw new ApiError(0, 'ارتباط با سرور برقرار نشد.') }
  let data = null
  try { data = await res.json() } catch { /* */ }
  if (!res.ok) throw new ApiError(res.status, data?.error || 'آپلود ناموفق بود.')
  return data.url
}

// ارسال فایل خام (xlsx/csv) به یک مسیر ادمین — کارت ۴.۳ (ورود محصولات از اکسل)
export async function postFile(path, file, token) {
  if (file.size > 3 * 1024 * 1024) throw new ApiError(413, 'حجم فایل باید کمتر از ۳ مگابایت باشد.')
  let res
  try {
    res = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream', Authorization: `Bearer ${token}` }, body: file })
  } catch { throw new ApiError(0, 'ارتباط با سرور برقرار نشد.') }
  let data = null
  try { data = await res.json() } catch { /* پاسخ غیر JSON */ }
  if (!res.ok) throw new ApiError(res.status, data?.error || 'خواندن فایل ناموفق بود.', data?.details)
  if (data == null) throw new ApiError(502, 'پاسخ سرور نامعتبر است.')
  return data
}

// دانلود فایل از API با توکن (مثلاً خروجی اکسل) — کارت ۴.۳
export async function downloadFile(path, token, filename, fallbackType = 'application/octet-stream') {
  let res
  try { res = await fetch(BASE + path, { headers: { Authorization: `Bearer ${token}` } }) } catch { throw new ApiError(0, 'ارتباط با سرور برقرار نشد.') }
  if (!res.ok) {
    let data = null
    try { data = await res.json() } catch { /* */ }
    throw new ApiError(res.status, data?.error || 'دریافت فایل ناموفق بود.', data?.details)
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(new Blob([await blob.arrayBuffer()], { type: blob.type || fallbackType }))
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function uploadImage(file, token) {
  if (file.size > 3 * 1024 * 1024) throw new ApiError(413, 'حجم تصویر باید کمتر از ۳ مگابایت باشد.')
  let res
  try {
    res = await fetch(BASE + '/api/admin/upload', { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream', Authorization: `Bearer ${token}` }, body: file })
  } catch { throw new ApiError(0, 'ارتباط با سرور برقرار نشد.') }
  let data = null
  try { data = await res.json() } catch { /* */ }
  if (!res.ok) throw new ApiError(res.status, data?.error || 'آپلود ناموفق بود.')
  return data.url
}
