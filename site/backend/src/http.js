export class HttpError extends Error {
  constructor(status, message, details) { super(message); this.status = status; this.details = details }
}

export function createRouter() {
  const routes = []
  const add = (method, path, ...handlers) => {
    const keys = []
    const re = new RegExp('^' + path.replace(/:([a-zA-Z]+)/g, (_, k) => { keys.push(k); return '([^/]+)' }) + '/?$')
    routes.push({ method, path, re, keys, handlers })
  }
  return {
    routes, add,
    get: (p, ...h) => add('GET', p, ...h), post: (p, ...h) => add('POST', p, ...h),
    put: (p, ...h) => add('PUT', p, ...h), patch: (p, ...h) => add('PATCH', p, ...h), del: (p, ...h) => add('DELETE', p, ...h),
  }
}

export function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const len = Number(req.headers['content-length'] || 0)
    if (len > limit) return reject(new HttpError(413, 'حجم درخواست زیاد است.'))
    const chunks = []
    let size = 0
    let dead = false
    req.on('data', (c) => {
      if (dead) return
      size += c.length
      if (size > limit) { dead = true; reject(new HttpError(413, 'حجم درخواست زیاد است.')); return }
      chunks.push(c)
    })
    req.on('end', () => {
      if (dead) return
      if (!size) return resolve({})
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))) }
      catch { reject(new HttpError(400, 'بدنه درخواست JSON معتبر نیست.')) }
    })
    req.on('error', () => reject(new HttpError(400, 'خواندن درخواست ناموفق بود.')))
  })
}

export function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length'] || 0) > limit) return reject(new HttpError(413, 'حجم فایل بیش از حد مجاز است.'))
    const chunks = []
    let size = 0
    let dead = false
    req.on('data', (c) => {
      if (dead) return
      size += c.length
      if (size > limit) { dead = true; reject(new HttpError(413, 'حجم فایل بیش از حد مجاز است.')); return }
      chunks.push(c)
    })
    req.on('end', () => { if (!dead) resolve(Buffer.concat(chunks)) })
    req.on('error', () => reject(new HttpError(400, 'خواندن فایل ناموفق بود.')))
  })
}

export function limiter({ windowMs, max }, name) {
  const hits = new Map()
  const t = setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.reset <= now) hits.delete(k) }, 60_000)
  t.unref()
  // pre: در app.js پیش از خواندن بدنهٔ درخواست اجرا می‌شود تا درخواست‌های ردشده بدنه را نخوانند
  const limit = (ctx, who) => {
    const key = `${name}:${who ?? ctx.ip}`
    const now = Date.now()
    let h = hits.get(key)
    if (!h || h.reset <= now) { h = { n: 0, reset: now + windowMs }; hits.set(key, h) }
    if (++h.n > max) {
      ctx.headers['Retry-After'] = String(Math.ceil((h.reset - now) / 1000))
      throw new HttpError(429, 'تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید.')
    }
  }
  limit.pre = true
  return limit
}
