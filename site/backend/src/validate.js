import { HttpError } from './http.js'

const FA = '۰۱۲۳۴۵۶۷۸۹'
const AR = '٠١٢٣٤٥٦٧٨٩'
export const normDigits = (s) => String(s).replace(/[۰-۹]/g, (d) => FA.indexOf(d)).replace(/[٠-٩]/g, (d) => AR.indexOf(d))

const fail = (field, msg) => { throw new HttpError(400, msg, { [field]: msg }) }

export const v = {
  str(x, field, { min = 1, max = 200, label = field } = {}) {
    if (typeof x !== 'string') fail(field, `${label} نامعتبر است.`)
    const s = x.trim().replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    if (s.length < min) fail(field, min === 1 ? `${label} را وارد کنید.` : `${label} باید حداقل ${min} نویسه باشد.`)
    if (s.length > max) fail(field, `${label} حداکثر ${max} نویسه است.`)
    return s
  },
  optStr(x, field, o = {}) { return x == null || x === '' ? '' : v.str(x, field, { ...o, min: 0 }) },
  int(x, field, { min = 0, max = 2_000_000_000, label = field } = {}) {
    const n = typeof x === 'string' && x.trim() !== '' ? Number(normDigits(x)) : x
    if (!Number.isInteger(n) || n < min || n > max) fail(field, `${label} نامعتبر است.`)
    return n
  },
  num(x, field, { min = 0, max = 1e12, label = field } = {}) {
    const n = typeof x === 'string' && x.trim() !== '' ? Number(normDigits(x).replace(/[,٬]/g, '')) : x
    if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max) fail(field, `${label} نامعتبر است.`)
    return n
  },
  phone(x, field = 'phone') {
    const s = normDigits(typeof x === 'string' ? x : '').replace(/[\s-]/g, '')
    if (!/^09\d{9}$/.test(s)) fail(field, 'شماره موبایل معتبر نیست (مثال: 09123456789).')
    return s
  },
  password(x, field = 'password') {
    if (typeof x !== 'string' || x.length < 8) fail(field, 'رمز عبور باید حداقل ۸ نویسه باشد.')
    if (x.length > 128) fail(field, 'رمز عبور خیلی طولانی است.')
    return x
  },
  bool(x) { return x === true || x === 1 || x === '1' || x === 'true' },
  slug(x, field = 'slug') {
    const s = v.str(x, field, { max: 120, label: 'شناسه (slug)' })
    if (!/^[\p{L}\p{N}][\p{L}\p{N}-]*$/u.test(s)) fail(field, 'شناسه فقط شامل حروف، عدد و خط تیره باشد.')
    return s
  },
  url(x, field, { required = true } = {}) {
    if (x == null || x === '') { if (required) fail(field, 'آدرس الزامی است.'); return null }
    const s = v.str(x, field, { max: 500 })
    if (!/^(\/(?!\/)[^\s\\]*|https?:\/\/[^\s]+)$/.test(s)) fail(field, 'آدرس نامعتبر است.')
    return s
  },
  obj(x) { if (!x || typeof x !== 'object' || Array.isArray(x)) throw new HttpError(400, 'بدنه درخواست نامعتبر است.'); return x },
}
