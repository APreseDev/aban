import crypto from 'node:crypto'
import { promisify } from 'node:util'
const scrypt = promisify(crypto.scrypt)
const b64 = (b) => Buffer.from(b).toString('base64url')

// اثرانگشت رمز: با تغییر رمز، توکن‌های قبلی خودکار باطل می‌شوند.
export const pwStamp = (hash) => crypto.createHash('sha256').update(String(hash)).digest('base64url').slice(0, 12)

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16)
  const key = await scrypt(pw, salt, 64)
  return `s1$${salt.toString('base64')}$${key.toString('base64')}`
}

export async function verifyPassword(pw, stored) {
  const [v, s, h] = String(stored).split('$')
  if (v !== 's1' || !s || !h) return false
  const expected = Buffer.from(h, 'base64')
  const key = await scrypt(pw, Buffer.from(s, 'base64'), expected.length)
  return crypto.timingSafeEqual(key, expected)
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
