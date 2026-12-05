// کارت ۶.۴ — پیامک/ایمیل تبلیغاتی: ارتباط فقط با رضایت صریح کاربر و فقط وقتی سوییچ کل سایت روشن است.
// ارائه‌دهنده همان سامانهٔ قابل تعویضِ اعلان‌هاست (providers.sms / providers.email؛ در آزمایش = fake).
// نتیجهٔ تک‌تک گیرنده‌ها در notifications (kind = marketing-<sendId>) و خلاصه در marketing_sends ثبت می‌شود.
// «{{unsubscribe}}» پیوند یک‌بارمصرفِ لغو عضویت است؛ بدون رضایت کاربر هرگز گیرنده‌ای انتخاب نمی‌شود.
import { getSettings } from './settings.js'
import { HttpError } from './http.js'
import { v } from './validate.js'

export const AUDIENCES = ['all', 'buyers', 'newcomers']
export const CHANNELS = ['sms', 'email', 'both']
const MAX_RECIPIENTS = 500 // سقف هر ارسال؛ ارسال انبوه واقعی مسئولیت ارائه‌دهندهٔ پیامک است

// متغیرهای قالب: {{name}} نام کاربر، {{site}} نام فروشگاه، {{unsubscribe}} پیوند لغو عضویت
export function renderTemplate(tpl, vars) {
  return String(tpl || '').replace(/\{\{(\w+)\}\}/g, (m, k) => (vars[k] == null ? '' : String(vars[k])))
}

// گروه‌بندی گیرنده‌ها: همهٔ رضایت‌دارها / خریدارانِ رضایت‌دار / تازه‌ها (رضایت‌دارِ بدون سفارش غیرلغوشده)
async function audienceUsers(db, audience) {
  const base = 'FROM users u WHERE u.marketing_consent = 1'
  const ordered = `AND EXISTS (SELECT 1 FROM orders o WHERE o.user_id = u.id AND o.status <> 'cancelled')`
  if (audience === 'buyers') return db.prepare(`SELECT u.* ${base} ${ordered}`).all()
  if (audience === 'newcomers') return db.prepare(`SELECT u.* ${base} AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.user_id = u.id AND o.status <> 'cancelled')`).all()
  return db.prepare(`SELECT u.* ${base}`).all()
}

export const logSend = (db, kind, channel, recipient, subject, body, status, error = '') =>
  db.prepare('INSERT INTO notifications (kind, channel, recipient, subject, body, status, error) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(kind, channel, recipient, subject, body, status, String(error).slice(0, 300))

export async function sendCampaign(deps, { subject, body, channels, audience, createdBy }) {
  const { db, providers, config } = deps
  const st = await getSettings(db)
  if (!st.marketingEnabled) throw new HttpError(409, 'ارسال تبلیغاتی در تنظیمات خاموش است.', { marketing: 'ارسال تبلیغاتی در تنظیمات خاموش است.' })
  // توکن لغو عضویت یکتا برای هر رضایت‌دار (تنبل؛ یک کوئری برای همه)
  await db.prepare(`UPDATE users SET unsubscribe_token = md5(random()::text || clock_timestamp()::text) WHERE marketing_consent = 1 AND unsubscribe_token IS NULL`).run()
  let users = await audienceUsers(db, audience)
  if (users.length > MAX_RECIPIENTS) users = users.slice(0, MAX_RECIPIENTS)
  const wantSms = channels !== 'email'
  const wantEmail = channels !== 'sms'
  users = users.filter((u) => (wantSms && u.phone) || (wantEmail && u.email)) // فقط کسانی که راه تماس دارند
  const sendId = Number((await db.prepare('INSERT INTO marketing_sends (subject, body, channels, audience, total, created_by) VALUES (?, ?, ?, ?, ?, ?)').run(subject, body, channels, audience, users.length, createdBy ?? null)).lastInsertRowid)
  const kind = `marketing-${sendId}`
  const siteUrl = String(config.siteUrl || '').replace(/\/$/, '')
  // کارت ۷.۳ — حالت صف (JOBS_QUEUE=1): به‌جای ارسال حضوری در همین درخواست، یک کار به‌ازای هر گیرنده ثبت می‌شود؛
  // درخواست مدیریتی بلافاصله برمی‌گردد و worker با retry/backoff می‌فرستد. پیش‌فرض (تست/توسعه) همان ارسال حضوری است.
  if (config.jobsQueue) {
    const { enqueue } = await import('./jobs.js')
    let queued = 0
    for (const u of users) {
      const vars = { name: u.name || '', site: st.name || '', unsubscribe: `${siteUrl}/unsubscribe/?token=${u.unsubscribe_token}` }
      const text = renderTemplate(body, vars)
      const subj = renderTemplate(subject, vars)
      if (wantSms && u.phone) { if (await enqueue(db, 'marketing.send', { sendId, channel: 'sms', recipient: u.phone, text, subject: subj }, { dedupeKey: `${sendId}:sms:${u.phone}` }) !== null) queued++ }
      if (wantEmail && u.email) { if (await enqueue(db, 'marketing.send', { sendId, channel: 'email', recipient: u.email, text, subject: subj }, { dedupeKey: `${sendId}:email:${u.email}` }) !== null) queued++ }
    }
    return { id: sendId, total: users.length, queued, sent: 0, failed: 0 }
  }
  let sent = 0, failed = 0
  for (const u of users) {
    const vars = { name: u.name || '', site: st.name || '', unsubscribe: `${siteUrl}/unsubscribe/?token=${u.unsubscribe_token}` }
    const text = renderTemplate(body, vars)
    const subj = renderTemplate(subject, vars)
    if (wantSms && u.phone) {
      try { await providers.sms.sendSms({ to: u.phone, text }); await logSend(db, kind, 'sms', u.phone, '', text, 'sent'); sent++ }
      catch (e) { await logSend(db, kind, 'sms', u.phone, '', text, 'failed', e?.message || e); failed++ }
    }
    if (wantEmail && u.email) {
      try { await providers.email.sendEmail({ to: u.email, subject: subj, text }); await logSend(db, kind, 'email', u.email, subj, text, 'sent'); sent++ }
      catch (e) { await logSend(db, kind, 'email', u.email, subj, text, 'failed', e?.message || e); failed++ }
    }
  }
  await db.prepare('UPDATE marketing_sends SET sent = ?, failed = ? WHERE id = ?').run(sent, failed, sendId)
  return { id: sendId, total: users.length, sent, failed }
}

export async function parseSendBody(db, b) {
  const body = v.obj(b)
  const channels = v.str(body.channels, 'channels', { max: 10 })
  const audience = v.str(body.audience, 'audience', { max: 12 })
  if (!CHANNELS.includes(channels)) throw new HttpError(400, 'کانال ارسال نامعتبر است.', { channels: 'کانال ارسال نامعتبر است.' })
  if (!AUDIENCES.includes(audience)) throw new HttpError(400, 'گروه گیرندگان نامعتبر است.', { audience: 'گروه گیرندگان نامعتبر است.' })
  return {
    subject: v.str(body.subject, 'subject', { min: 2, max: 120, label: 'عنوان' }),
    body: v.str(body.body, 'body', { min: 2, max: 1000, label: 'متن پیام' }),
    channels,
    audience,
  }
}
