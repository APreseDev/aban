import crypto from 'node:crypto'
import { promisify } from 'node:util'
const scrypt = promisify(crypto.scrypt)
const b64 = (b) => Buffer.from(b).toString('base64url')

// پارامترهای جاری scrypt — داخل فرمت هش ذخیره می‌شوند تا بعدها بدون از دست دادن کاربران قابل تغییر باشند.
// فرمت: s1$N$r$p$salt$key (هش‌های قدیمی «s1$salt$key» با همین مقادیر پیش‌فرض خوانده می‌شوند).
export const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 }

// اثرانگشت رمز: با تغییر رمز، توکن‌های قبلی خودکار باطل می‌شوند.
export const pwStamp = (hash) => crypto.createHash('sha256').update(String(hash)).digest('base64url').slice(0, 12)

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16)
  const key = await scrypt(pw, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p })
  return `s1$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`
}

// آیا هش ذخیره‌شده با پارامترهای جاری ساخته نشده؟ (در ورود موفق ارتقا داده می‌شود)
export function needsRehash(stored) {
  const parts = String(stored || '').split('$')
  if (parts.length !== 6 || parts[0] !== 's1') return true // فرمت قدیمی یا نامعتبر
  const [ , n, r, p ] = parts
  return Number(n) !== SCRYPT.N || Number(r) !== SCRYPT.r || Number(p) !== SCRYPT.p
}

export async function verifyPassword(pw, stored) {
  try {
    const parts = String(stored || '').split('$')
    let N = SCRYPT.N, r = SCRYPT.r, p = SCRYPT.p, s, h
    if (parts.length === 6 && parts[0] === 's1') { [ , N, r, p, s, h ] = parts }
    else if (parts.length === 3 && parts[0] === 's1') { [ , s, h ] = parts } // فرمت قدیمی
    else return false
    // سقف امن پارامترها: هشِ خراب/خطرناک (مثلاً N نجومی که رم را می‌بلعد) «نادرست» است، نه 500
    N = Number(N); r = Number(r); p = Number(p)
    if (!Number.isInteger(N) || N < 16384 || N > 2 ** 21 || (N & (N - 1)) !== 0) return false
    if (!Number.isInteger(r) || r < 8 || r > 32 || !Number.isInteger(p) || p < 1 || p > 8) return false
    if (!s || !h) return false
    const expected = Buffer.from(h, 'base64')
    if (expected.length < 16 || expected.length > 256) return false
    const key = await scrypt(pw, Buffer.from(s, 'base64'), expected.length, { N, r, p })
    return crypto.timingSafeEqual(key, expected)
  } catch { return false } // ورودی خراب هرگز 500 نمی‌دهد
}

export function signToken(payload, secret, ttlSec) {
  const body = b64(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSec }))
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url')
  return `${body}.${sig}`
}

export function verifyToken(token, secret) {
  const [body, sig] = String(token || '').split('.')
  if (!body || !sig) return null
  const expected = crypto.createHmac('sha256', secret).update(body).digest()
  let given
  try { given = Buffer.from(sig, 'base64url') } catch { return null }
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    return p.exp > Math.floor(Date.now() / 1000) ? p : null
  } catch { return null }
}
