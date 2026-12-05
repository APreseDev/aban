// پیش‌فرض libuv فقط ۴ رشته دارد؛ هش رمز (scrypt) و فایل‌ها از آن استفاده می‌کنند. با ورود/ثبت‌نام هم‌زمان زیاد نباید صف بسته شود.
// باید پیش از اولین استفاده از threadpool تنظیم شود.
process.env.UV_THREADPOOL_SIZE ||= '16'

import { loadConfig } from './config.js'
import { openDb } from './db.js'
import { createApp } from './app.js'
import { startAlertScheduler } from './alerts.js'
import { loadProviders } from './providers/index.js'
import { startRateScheduler } from './rate.js'
import { startInstagramScheduler } from './instagram.js'
import { syncWarehouseLedger } from './warehouses.js'
import { logError } from './errors.js'

try { process.loadEnvFile?.('.env') } catch { /* فایل .env اختیاری است */ }
const config = loadConfig()
const db = await openDb(config.databaseUrl, { poolMax: config.dbPoolMax, ssl: config.dbSsl, ca: config.dbSslCa })
const providers = await loadProviders(config)
const { server } = createApp({ db, config, providers })
// کارت ۴.۹ — دفتر انبارها یک‌بار با موجودی مرجع هم‌تراز می‌شود (مثلاً پس از seed/import قدیمی)؛
// خطا مانع بالا آمدن سرور نمی‌شود و در فراخوانی‌های بعدی دوباره تلاش می‌شود.
try {
  const r = await syncWarehouseLedger(db)
  if (r.changed) console.log(`[warehouse] ledger synced: ${r.products} products, ${r.variants} variants`)
} catch (e) { console.error('[warehouse] ledger sync failed:', e.message) }
startAlertScheduler({ db, config, providers })
// کارت ۷.۳ — worker صف کارها (فقط با JOBS_QUEUE=1؛ تست‌ها runDue را دستی صدا می‌زنند)
if (config.jobsQueue) {
  const { startJobsWorker, handlers } = await import('./jobs.js')
  startJobsWorker({ db, config, providers }, handlers, { pollMs: config.jobsPollMs })
  console.log('[jobs] queue worker started')
}
server.listen(config.port, () => console.log(`API → http://localhost:${config.port}/api/health  (PostgreSQL)`))

startRateScheduler(db)
startInstagramScheduler(db)

// خاموش‌شدن تمیز: درخواست‌های در حال انجام تمام می‌شوند، اتصال‌های بیکار بسته می‌شوند و بعد از ۱۰ ثانیه اجباری خارج می‌شود.
let stopping = false
const stop = () => {
  if (stopping) return
  stopping = true
  setTimeout(() => process.exit(1), 10_000).unref()
  server.close(async () => { try { await db.close() } catch { /* */ } process.exit(0) })
  server.closeIdleConnections?.()
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
// خطای ناخواستهٔ یک درخواست نباید کل فروشگاه را از کار بیندازد؛ ثبت می‌شود و سرور ادامه می‌دهد.
// خطای ناخواستهٔ یک درخواست نباید کل فروشگاه را بیندازد؛ ثبت می‌شود و سرور ادامه می‌دهد.
process.on('unhandledRejection', (e) => {
  console.error('[unhandledRejection]', e)
  // کارت ۷.۴ — خطای خارج از چرخهٔ درخواست هم قابل پیگیری باشد (بهترین تلاش؛ اگر DB مشکل دارد فقط کنسول)
  logError(db, { scope: 'process', message: `unhandledRejection: ${e?.message || e}`, detail: { name: e?.name, stack: String(e?.stack || '').split('\n').slice(0, 4).join('\n') } }).catch(() => {})
})
