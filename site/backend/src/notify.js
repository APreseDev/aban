import { getSettings } from './settings.js'

// اعلان‌ها (پیامک + ایمیل) از طریق ارائه‌دهنده‌های فعال (فیک در حالت آزمایشی). هر ارسال در جدول notifications ثبت می‌شود
// تا مدیر ببیند چه چیزی برای چه کسی رفته. خطای ارسال هرگز کار اصلی (سفارش، پرداخت…) را خراب نمی‌کند.
const inflight = new Set()
// ارسال در پس‌زمینه (پاسخ مشتری منتظر سرویس پیامک نمی‌ماند)؛ تست‌ها با flushNotifications() منتظر می‌مانند
export function fire(promise) {
  const t = Promise.resolve(promise).catch((e) => console.error('[notify]', e)).finally(() => inflight.delete(t))
  inflight.add(t)
}
export const flushNotifications = () => Promise.all([...inflight])

const log = (db, kind, channel, recipient, subject, body, status, error = '') =>
  db.prepare('INSERT INTO notifications (kind, channel, recipient, subject, body, status, error) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(kind, channel, recipient, subject, body, status, String(error).slice(0, 300))

export async function notify({ db, providers }, { kind, phone, email, subject, text }) {
  const st = await getSettings(db)
  const subj = subject || st.name
  if (phone && st.notifySms) {
    try { await providers.sms.sendSms({ to: phone, text }); await log(db, kind, 'sms', phone, '', text, 'sent') } catch (e) { await log(db, kind, 'sms', phone, '', text, 'failed', e?.message || e) }
  }
  if (email && st.notifyEmail) {
    try { await providers.email.sendEmail({ to: email, subject: subj, text }); await log(db, kind, 'email', email, subj, text, 'sent') } catch (e) { await log(db, kind, 'email', email, subj, text, 'failed', e?.message || e) }
  }
}

const ORDER_FA = { pending: 'ثبت شد', confirmed: 'تأیید شد', shipped: 'ارسال شد', delivered: 'تحویل داده شد', cancelled: 'لغو شد' }
export async function notifyOrderStatus(deps, order, status) {
  const st = await getSettings(deps.db)
  const link = deps.config.siteUrl ? `\n${deps.config.siteUrl}/track-order/` : ''
  return notify(deps, { kind: `order-${status}`, phone: order.phone, email: order.email, subject: `سفارش ${order.code} ${ORDER_FA[status] || ''}`, text: `${st.name}: سفارش ${order.code} ${ORDER_FA[status] || status}.${link}` })
}
export async function notifyOrderPaid(deps, order) {
  const st = await getSettings(deps.db)
  return notify(deps, { kind: 'order-paid', phone: order.phone, email: order.email, subject: `پرداخت سفارش ${order.code}`, text: `${st.name}: پرداخت سفارش ${order.code} با موفقیت ثبت شد.` })
}
