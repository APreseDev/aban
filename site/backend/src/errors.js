// کارت ۷.۴ — پایش خطا: خطاهای مهم در error_log ثبت می‌شوند تا «قابل مشاهده و پیگیری» باشند.
// قواعد حفظ حریم خصوصی:
//   - خودِ بدنهٔ درخواست هرگز ذخیره نمی‌شود؛ فقط پیام خطا، متد/مسیر (بدون query)، IP و شناسهٔ کاربر؛
//   - هر detail قبل از ذخیره با scrub پاک می‌شود: کلیدهای حساس حذف و رشته‌ها کوتاه می‌شوند؛
//   - logError هرگز خطا پرتاب نمی‌کند — ثبت خطا نباید مسیر اصلی را بشکند.
const SENSITIVE = /pass|secret|token|authorization|auth|otp|pin|cvv|card|cookie|apikey|api_key|password/i
const MAX_STR = 500
const MAX_DEPTH = 4

export function scrub(value, depth = 0, seen = new WeakSet()) {
  if (value == null) return null
  if (typeof value === 'string') return value.slice(0, MAX_STR)
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (typeof value !== 'object' && typeof value !== 'function') return String(value).slice(0, MAX_STR)
  if (depth >= MAX_DEPTH) return '[عمق زیاد]'
  if (seen.has(value)) return '[چرخه]'
  if (value instanceof Error) return { name: value.name, message: String(value.message).slice(0, MAX_STR) }
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => scrub(v, depth + 1, seen))
  try { seen.add(value) } catch { /* */ }
  const out = {}
  for (const [k, v] of Object.entries(value).slice(0, 40)) {
    if (SENSITIVE.test(k)) continue // کلید حساس: کلاً حذف، حتی مقدار
    out[k] = scrub(v, depth + 1, seen)
  }
  return out
}

export async function logError(db, { level = 'error', scope = '', message, method = '', path = '', ip = '', userId = null, detail = null }) {
  try {
    await db.prepare(`INSERT INTO error_log (level, scope, message, method, path, ip, user_id, detail)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?::jsonb)`)
      .run(level, String(scope).slice(0, 60), String(message ?? '').slice(0, MAX_STR) || 'خطای بدون پیام',
        String(method).slice(0, 10), String(path).split('?')[0].slice(0, 200), String(ip).slice(0, 60),
        userId ?? null, JSON.stringify(scrub(detail) ?? {}))
  } catch (e) {
    console.error('[error-log] ثبت خطا ناموفق بود:', e?.message || e)
  }
}

/** خلاصه برای /api/health و پنل: چند خطای باز و چند کارِ مردهٔ صف */
export async function errorSummary(db) {
  const open = Number((await db.prepare('SELECT count(*) AS n FROM error_log WHERE resolved = 0').get()).n)
  const failed24 = Number((await db.prepare("SELECT count(*) AS n FROM error_log WHERE level = 'error' AND created_at > now() - interval '24 hours'").get()).n)
  return { open, last24h: failed24 }
}
