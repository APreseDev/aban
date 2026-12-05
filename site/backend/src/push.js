// کارت ۶.۵ — اعلان وب (Push): مدیریت اشتراک مرورگر و ارسال گروهی.
// اصل: بدون اجازهٔ صریح کاربر (Notification.requestPermission در مرورگر + حسابِ واردشده) هیچ اشتراکی ساخته نمی‌شود.
// ارسال واقعی از ارائه‌دهندهٔ قابل تعویض push می‌گذرد (در آزمایش = fake) و نتیجهٔ تک‌تک اعلان‌ها در notifications ثبت می‌شود.
import { HttpError } from './http.js'
import { v } from './validate.js'

const logPush = (db, channel, recipient, subject, body, status, error = '') =>
  db.prepare('INSERT INTO notifications (kind, channel, recipient, subject, body, status, error) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('push', channel, recipient, subject, body, status, String(error).slice(0, 300))

// اعتبارسنجی بدنهٔ اشتراک: endpoint باید https باشد؛ keys هر دو عضو را دارد
export function parseSubscription(b) {
  const body = v.obj(b)
  const endpoint = v.str(body.endpoint, 'endpoint', { min: 20, max: 1000, label: 'نشانی اشتراک' })
  if (!/^https:\/\//.test(endpoint)) throw new HttpError(400, 'نشانی اشتراک باید https باشد.', { endpoint: 'نشانی اشتراک باید https باشد.' })
  const keys = v.obj(body.keys ?? {})
  const p256dh = v.str(keys.p256dh, 'keys.p256dh', { min: 20, max: 400, label: 'کلید عمومی' })
  const auth = v.str(keys.auth, 'keys.auth', { min: 8, max: 400, label: 'کلید احراز' })
  return { endpoint, p256dh, auth }
}

export async function subscribe(db, userId, sub) {
  await db.prepare(`
    INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)
    ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth
  `).run(userId, sub.endpoint, sub.p256dh, sub.auth)
  return { ok: true }
}

export const unsubscribe = (db, userId, endpoint) =>
  db.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').run(userId, String(endpoint || '').slice(0, 1000))

// ارسال گروهی به همهٔ اشتراک‌ها؛ خروجی: خلاصهٔ موفق/ناموفق (هر اعلان در notifications ثبت می‌شود)
export async function broadcast(deps, { title, body }) {
  const { db, providers } = deps
  const subs = await db.prepare('SELECT s.id, s.endpoint, s.p256dh, s.auth, u.name FROM push_subscriptions s JOIN users u ON u.id = s.user_id ORDER BY s.id').all()
  let sent = 0, failed = 0
  for (const s of subs) {
    try { await providers.push.sendWebPush({ subscription: { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, title, body }); await logPush(db, 'push', s.name || s.endpoint.slice(0, 60), title, body, 'sent'); sent++ }
    catch (e) { await logPush(db, 'push', s.name || s.endpoint.slice(0, 60), title, body, 'failed', e?.message || e); failed++ }
  }
  return { total: subs.length, sent, failed }
}

export function parseBroadcast(b) {
  const body = v.obj(b)
  return {
    title: v.str(body.title, 'title', { min: 2, max: 80, label: 'عنوان' }),
    body: v.str(body.body, 'body', { min: 2, max: 300, label: 'متن' }),
  }
}
