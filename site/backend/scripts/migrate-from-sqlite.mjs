// انتقال داده‌های نسخهٔ قدیمی (فایل SQLite) به PostgreSQL.
//
// استفاده:
//   DATABASE_URL=postgres://user:pass@host:5432/aban node scripts/migrate-from-sqlite.mjs ./data/aban.db
//
// - دیتابیس مقصد باید خالی باشد (فقط مهاجرت‌ها اجرا شده‌اند)؛ اگر داده دارد، اسکریپت متوقف می‌شود.
// - همه‌چیز در یک تراکنش منتقل می‌شود: یا کامل، یا هیچ.
// - شناسه‌ها (id) عیناً حفظ می‌شوند و شمارنده‌ها بعد از انتقال تنظیم می‌شوند.
// - زمان‌های SQLite (UTC بدون ‌Z) به TIMESTAMPTZ تبدیل می‌شوند.
// - فایل SQLite فقط خوانده می‌شود و تغییری نمی‌کند.
import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { loadConfig } from '../src/config.js'
import { openDb, tx } from '../src/db.js'

const file = process.argv[2]
if (!file || !fs.existsSync(file)) { console.error('استفاده: node scripts/migrate-from-sqlite.mjs <مسیر فایل aban.db>'); process.exit(1) }

const config = loadConfig()
const src = new DatabaseSync(file, { readOnly: true })
const db = await openDb(config.databaseUrl, { poolMax: 3, ssl: config.dbSsl })

// ترتیب مهم است (والد قبل از فرزند)
const TABLES = ['categories', 'brands', 'users', 'products', 'product_variants', 'coupons', 'banners', 'slides', 'orders', 'order_items', 'contact_messages', 'reviews', 'settings']
const TIME_COLS = new Set(['created_at', 'expires_at', 'countdown_end'])
const hasId = (t) => t !== 'settings'

const toIso = (x) => {
  if (x == null || x === '') return null
  const s = String(x)
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s.replace(' ', 'T') + 'Z')
  if (Number.isNaN(d.getTime())) throw new Error(`زمان نامعتبر: ${s}`)
  return d.toISOString()
}

try {
  for (const t of ['users', 'products', 'orders']) {
    const n = (await db.prepare(`SELECT COUNT(*) n FROM ${t}`).get()).n
    if (n > 0) throw new Error(`دیتابیس مقصد خالی نیست (جدول ${t} دارای ${n} ردیف است). یک دیتابیس تازه بسازید.`)
  }
  const report = {}
  await tx(db, async () => {
    for (const t of TABLES) {
      const exists = src.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?").get(t)
      if (!exists) { report[t] = 'ندارد'; continue }
      const rows = src.prepare(`SELECT * FROM ${t}${hasId(t) ? ' ORDER BY id' : ''}`).all()
      const pgCols = new Set((await db.prepare('SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ?').all(t)).map((r) => r.column_name))
      let n = 0
      for (const row of rows) {
        const cols = Object.keys(row).filter((c) => pgCols.has(c))
        const vals = cols.map((c) => (TIME_COLS.has(c) ? toIso(row[c]) : row[c]))
        await db.prepare(`INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...vals)
        n++
      }
      report[t] = n
    }
    // شمارندهٔ شناسه‌ها را بعد از آخرین id تنظیم می‌کنیم
    for (const t of TABLES.filter(hasId)) {
      await db.prepare(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), GREATEST((SELECT COALESCE(MAX(id), 0) FROM ${t}), 1), (SELECT COUNT(*) > 0 FROM ${t}))`).get()
    }
  })
  console.table(report)
  console.log('انتقال با موفقیت انجام شد.')
} catch (e) {
  console.error('انتقال ناموفق بود (چیزی در دیتابیس مقصد ثبت نشد):', e.message)
  process.exitCode = 1
} finally {
  src.close()
  await db.close()
}
