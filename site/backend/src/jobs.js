// کارت ۷.۳ — صف کارها: کارهای زمان‌بر (پیامک/ایمیل) به‌جای اجرای حضوری، در جدول jobs ثبت و با worker پردازش می‌شوند.
//
// بررسی نیاز: اپ تک‌پروسه‌ای است و Redis نداریم؛ صف روی PostgreSQL با «FOR UPDATE SKIP LOCKED» همان تضمین‌ها را می‌دهد:
//   - دو worker هرگز یک کار را هم‌زمان برنمی‌دارند (قفل سطری)؛
//   - کار ثبت‌شده در همان تراکنشِ کار اصلی می‌ماند → شکست/کرش باعث گم‌شدن کار نمی‌شود؛
//   - retry با backoff نمایی و سقف تلاش؛ بعد از آن status = failed (قابل مشاهده، کار نمی‌سوزد)؛
//   - dedupe_key یکتا (فقط روی کارهای زنده) → ارسال تکراریِ یک‌ساخت ثبت نمی‌شود؛
//   - handlerهای ارسال پیش از ارسالِ دوباره، لاگ «sent» قبلی را چک می‌کنند (حداقل یک‌بار، بدون تکرار مؤثر).
// Redis بعداً اگر لازم شد پشت همین ماژول عوض می‌شود؛ API (enqueue/runDue) ثابت می‌ماند.
import { logSend } from './marketing.js'
import { getSettings } from './settings.js'
import { logError } from './errors.js'

const BACKOFF_BASE_MS = 5_000
const BACKOFF_CAP_MS = 10 * 60_000

/** ثبت کار در صف. اگر داخل تراکنش صدا زده شود، کار فقط با همان تراکنش ثبت می‌شود (همه‌یاهیچ با کار اصلی). */
export async function enqueue(db, kind, payload, { dedupeKey = null, maxAttempts = 5, runAt = null } = {}) {
  const r = await db.prepare(`
    INSERT INTO jobs (kind, payload, dedupe_key, max_attempts, run_at)
    VALUES (?, ?::jsonb, ?, ?, COALESCE(?::timestamptz, now()))
    ON CONFLICT (kind, dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ('pending','processing') DO NOTHING
    RETURNING id`).get(kind, JSON.stringify(payload ?? {}), dedupeKey, maxAttempts, runAt ? runAt.toISOString() : null)
  return r ? Number(r.id) : null // null = کارِ زندهٔ یکسانی از قبل هست (dedupe)
}

/** برداشتن یک کار با SKIP LOCKED: هیچ دو پردازشی همان ردیف را نمی‌گیرند */
async function claim(db, workerId) {
  const j = await db.prepare(`
    UPDATE jobs SET status = 'processing', locked_at = now(), locked_by = ?, attempts = attempts + 1, updated_at = now()
    WHERE id = (SELECT id FROM jobs WHERE status = 'pending' AND run_at <= now() ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING id, kind, payload, attempts, max_attempts`).get(workerId)
  return j ? { ...j, payload: typeof j.payload === 'string' ? JSON.parse(j.payload) : j.payload, id: Number(j.id), attempts: Number(j.attempts), max_attempts: Number(j.max_attempts) } : null
}

/**
 * پردازش کارهای سررسیده. handlers: { [kind]: async (deps, payload) => void }
 * خروجی: { processed, failed } — برای پایش.
 */
export async function runDue(db, handlers, deps, { max = 50, workerId = 'manual' } = {}) {
  let processed = 0
  let failed = 0
  for (let i = 0; i < max; i++) {
    const job = await claim(db, workerId)
    if (!job) break
    const handler = handlers[job.kind]
    try {
      if (!handler) throw new Error(`هندلری برای کار «${job.kind}» ثبت نشده است`)
      await handler(deps, job.payload)
      await db.prepare(`UPDATE jobs SET status = 'done', updated_at = now(), last_error = NULL WHERE id = ?`).run(job.id)
      processed++
    } catch (e) {
      const dead = job.attempts >= job.max_attempts
      const delay = Math.min(BACKOFF_BASE_MS * job.attempts * job.attempts, BACKOFF_CAP_MS)
      await db.prepare(dead
        ? `UPDATE jobs SET status = 'failed', last_error = ?, updated_at = now() WHERE id = ?`
        : `UPDATE jobs SET status = 'pending', last_error = ?, run_at = now() + make_interval(secs => ?), updated_at = now() WHERE id = ?`)
        .run(String(e?.message || e).slice(0, 500), ...(dead ? [job.id] : [delay / 1000, job.id]))
      // کارت ۷.۴ — مرگ یک کار (سقف تلاش) خطای قابل پیگیری است؛ در error_log هم می‌رود تا از پنل دیده شود
      if (dead) await logError(db, { scope: 'jobs', message: `کار «${job.kind}» پس از ${job.max_attempts} تلاش ناموفق ماند`, detail: { kind: job.kind, attempts: job.attempts, error: e?.message || String(e) } })
      failed++
    }
  }
  return { processed, failed }
}

/** worker دوره‌ای؛ فقط در server.js (نه تست‌ها) با config.jobsQueue روشن می‌شود */
export function startJobsWorker(deps, handlers, { pollMs = 5_000 } = {}) {
  let running = false
  const tick = async () => {
    if (running) return
    running = true
    try { const r = await runDue(deps.db, handlers, deps, { workerId: `worker-${process.pid}` }); if (r.processed || r.failed) console.log(`[jobs] processed=${r.processed} failed=${r.failed}`) } catch (e) { console.error('[jobs]', e?.message || e) } finally { running = false }
  }
  const t = setInterval(tick, pollMs)
  t.unref()
  return { stop: () => clearInterval(t), tick }
}

/* ---------- هندلرهای همین پروژه ---------- */

/**
 * ارسال یک گیرندهٔ کمپین تبلیغاتی (payload از sendCampaign). قبل از ارسال، لاگ «sent» قبلی برای
 * همان (کمپین، کانال، گیرنده) چک می‌شود تا retry بعد از کرش، پیام تکراری نفرستد.
 */
export async function handleMarketingSend(deps, p) {
  const { db, providers } = deps
  const st = await getSettings(db)
  if (!st.marketingEnabled) throw new Error('ارسال تبلیغاتی در تنظیمات خاموش است')
  const kind = `marketing-${p.sendId}`
  const already = await db.prepare("SELECT 1 AS x FROM notifications WHERE kind = ? AND channel = ? AND recipient = ? AND status = 'sent' LIMIT 1").get(kind, p.channel, p.recipient)
  if (already) return // تکراری مؤثر: قبلاً رفته
  if (p.channel === 'sms') {
    try { await providers.sms.sendSms({ to: p.recipient, text: p.text }); await logSend(db, kind, 'sms', p.recipient, '', p.text, 'sent'); await bump(db, p.sendId, 'sent') } catch (e) { await logSend(db, kind, 'sms', p.recipient, '', p.text, 'failed', e?.message || e); await bump(db, p.sendId, 'failed'); throw e }
  } else {
    try { await providers.email.sendEmail({ to: p.recipient, subject: p.subject, text: p.text }); await logSend(db, kind, 'email', p.recipient, p.subject, p.text, 'sent'); await bump(db, p.sendId, 'sent') } catch (e) { await logSend(db, kind, 'email', p.recipient, p.subject, p.text, 'failed', e?.message || e); await bump(db, p.sendId, 'failed'); throw e }
  }
}

const bump = (db, sendId, col) => db.prepare(`UPDATE marketing_sends SET ${col === 'sent' ? 'sent' : 'failed'} = ${col === 'sent' ? 'sent' : 'failed'} + 1 WHERE id = ?`).run(sendId)

// کارت ۷.۶ — صورتحساب الکترونیکی سامانهٔ مؤدیان از صف می‌رود (تنها وقتی ارائه‌دهنده فعال باشد ارسال می‌شود)
import { handleTaxInvoice } from './tax.js'

/** همهٔ هندلرهای پروژه؛ در worker و تست‌ها استفاده می‌شود */
export const handlers = {
  'marketing.send': handleMarketingSend,
  'tax.invoice': handleTaxInvoice,
}
