import { HttpError } from './http.js'
import { v } from './validate.js'

// اتصال به اینستاگرام (Instagram API with Instagram Login). نیازمند حساب «حرفه‌ای» (Business/Creator) و توکن دسترسی طولانی‌مدت.
// توکن فقط روی سرور و در جدول settings نگه‌داری می‌شود و هرگز به مرورگر یا پاسخ عمومی نمی‌رود.
const API = 'https://graph.instagram.com'
const VERSION = 'v26.0'
const K = { posts: 'ig.posts', following: 'ig.following', username: 'ig.username', token: 'ig.token', followers: 'ig.followers', followersAt: 'ig.followersAt', manual: 'ig.manual', tokenAt: 'ig.tokenAt', error: 'ig.error', attemptAt: 'ig.attemptAt' }
const get = async (db, k) => (await db.prepare('SELECT value FROM settings WHERE key = ?').get(K[k]))?.value ?? ''
const put = (db, k, val) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(K[k], String(val))

const num = (s) => (s === '' ? null : Number(s))

export async function getInstagram(db) {
  const rows = await db.prepare("SELECT key, value FROM settings WHERE key LIKE 'ig.%'").all()
  const m = new Map(rows.map((r) => [r.key, r.value]))
  const g = (k) => m.get(K[k]) ?? ''
  const username = g('username')
  const token = g('token')
  const live = num(g('followers'))
  const manual = num(g('manual'))
  return {
    username, url: username ? `https://www.instagram.com/${username}/` : '',
    hasToken: !!token, tokenAt: g('tokenAt') || null,
    followers: token && live !== null ? live : manual, // با توکن: عدد زنده؛ بدون توکن: عدد دستی
    posts: token ? num(g('posts')) : null, following: token ? num(g('following')) : null,
    manualFollowers: manual, followersAt: g('followersAt') || null, error: g('error') || null,
    attemptAt: Number(g('attemptAt')) || 0,
  }
}
export async function publicInstagram(db) {
  const i = await getInstagram(db)
  if (!i.username) return {}
  return { instagram: { username: i.username, url: i.url, followers: i.followers ?? undefined, posts: i.posts ?? undefined, following: i.following ?? undefined } }
}

export async function saveInstagram(db, b) {
  v.obj(b)
  if (b.username !== undefined) {
    const u = String(b.username).trim().replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/.*$/, '')
    if (u && !/^[A-Za-z0-9._]{1,30}$/.test(u)) throw new HttpError(400, 'نام کاربری اینستاگرام نامعتبر است (فقط حروف انگلیسی، عدد، نقطه و _).', { username: 'نامعتبر' })
    await put(db, 'username', u)
  }
  if (b.manualFollowers !== undefined) await put(db, 'manual', b.manualFollowers === '' || b.manualFollowers === null ? '' : v.int(b.manualFollowers, 'manualFollowers', { label: 'تعداد دنبال‌کننده' }))
  if (b.clearToken) { await put(db, 'token', ''); await put(db, 'followers', ''); await put(db, 'posts', ''); await put(db, 'following', ''); await put(db, 'error', '') }
  else if (typeof b.token === 'string' && b.token.trim()) {
    const t = b.token.trim()
    if (!/^[A-Za-z0-9_\-.]{20,600}$/.test(t)) throw new HttpError(400, 'توکن نامعتبر است.', { token: 'نامعتبر' })
    await put(db, 'token', t); await put(db, 'tokenAt', new Date().toISOString()); await put(db, 'error', '')
  }
  return getInstagram(db)
}

const safeMsg = (j, status) => `پاسخ اینستاگرام ${status}${j?.error?.code ? ` (کد ${j.error.code})` : ''}: ${String(j?.error?.message || 'خطا').replace(/access_token=[^&\s]+/g, 'access_token=…').slice(0, 160)}`

// تعداد دنبال‌کننده‌ها را می‌گیرد؛ در صورت نزدیک شدن توکن به انقضا (≥۳۰ روز از ثبت/تمدید) آن را تمدید می‌کند.
export async function refreshInstagram(db, fetchFn = fetch) {
  const token = await get(db, 'token')
  await put(db, 'attemptAt', Date.now())
  const fail = async (msg) => { await put(db, 'error', `${new Date().toISOString()} — ${msg}`); return { ok: false, error: msg } }
  if (!token) return fail('توکن ثبت نشده است.')
  const call = async (url) => {
    const res = await fetchFn(url, { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' }, redirect: 'error' })
    let j = null; try { j = JSON.parse(await res.text()) } catch { /* */ }
    return { res, j }
  }
  try {
    // تمدید توکن (حداقل ۲۴ ساعت از عمرش گذشته باشد؛ اعتبار ۶۰ روز)
    const age = Date.now() - Date.parse((await get(db, 'tokenAt')) || 0)
    if (age > 30 * 86400_000) {
      const { res, j } = await call(`${API}/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`)
      if (res.ok && j?.access_token) { await put(db, 'token', j.access_token); await put(db, 'tokenAt', new Date().toISOString()) }
      else return await fail(`تمدید توکن ناموفق بود؛ توکن جدید بسازید. ${safeMsg(j, res.status)}`)
    }
    const { res, j } = await call(`${API}/${VERSION}/me?fields=followers_count,follows_count,media_count,username&access_token=${encodeURIComponent(await get(db, 'token'))}`)
    if (!res.ok) return await fail(safeMsg(j, res.status))
    if (!Number.isInteger(j?.followers_count)) return await fail('تعداد دنبال‌کننده در پاسخ نبود (حساب باید Business یا Creator باشد).')
    await put(db, 'posts', Number.isInteger(j.media_count) ? j.media_count : ''); await put(db, 'following', Number.isInteger(j.follows_count) ? j.follows_count : '')
    await put(db, 'followers', j.followers_count); await put(db, 'followersAt', new Date().toISOString()); await put(db, 'error', '')
    if (!(await get(db, 'username')) && /^[A-Za-z0-9._]{1,30}$/.test(j.username || '')) await put(db, 'username', j.username)
    return { ok: true, followers: j.followers_count }
  } catch { return await fail('اتصال به اینستاگرام ناموفق بود.') }
}

// هر ساعت (و پس از خطا هر ۱۵ دقیقه) تعداد دنبال‌کننده‌ها را تازه می‌کند.
export function startInstagramScheduler(db, log = console) {
  const tick = async () => {
    try {
      const ig = await getInstagram(db)
      if (!ig.hasToken) return
      const at = Date.parse(ig.followersAt || 0) || 0
      const tried = ig.attemptAt
      if (Date.now() - at < 3600_000 || Date.now() - tried < 15 * 60_000) return
      const out = await refreshInstagram(db)
      if (!out.ok) log.warn('[instagram]', out.error)
    } catch (e) { log.error('[instagram]', e.message) }
  }
  const t = setInterval(tick, 60_000); t.unref()
  setTimeout(tick, 8000).unref()
  return t
}
