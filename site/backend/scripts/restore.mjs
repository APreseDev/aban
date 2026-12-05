// کارت ۷.۲ — بازیابی پشتیبان pg_dump (فرمت custom) در یک دیتابیس «خالی».
//
// استفاده:
//   node scripts/restore.mjs <مسیر فایل dump> [DATABASE_URL]
//
// ایمنی: اگر دیتابیس مقصد از قبل جدولی داشته باشد، کار متوقف می‌شود (پیش‌فرض هرگز روی دیتای موجود نمی‌نویسد)؛
// فقط با متغیر RESTORE_FORCE=1 و --clean بازیابی روی دیتای موجود انجام می‌شود (برای بازگردانی واقعی به همان دیتابیس).
// توصیهٔ کارت: «بازیابی واقعی باید آزمایش شود» — پیش از اتکا، یک‌بار در دیتابیس آزمایشی بازیابی و چک کنید.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const run = promisify(execFile)
const here = path.dirname(fileURLToPath(import.meta.url))
const BACKEND = path.resolve(here, '..')

const dump = process.argv[2]
const url = process.argv[3] || process.env.RESTORE_DATABASE_URL || process.env.DATABASE_URL
if (!dump || !fs.existsSync(dump)) { console.error('فایل dump نامعتبر است.'); process.exit(2) }
if (!url) { console.error('DATABASE_URL / RESTORE_DATABASE_URL یا آرگومان دوم لازم است.'); process.exit(2) }

async function findTool(tool) {
  try { await run(tool, ['--version'], { timeout: 20_000 }); return tool } catch { /* ادامه */ }
  for (const v of ['16', '15', '17']) {
    const g = `C:/Program Files/PostgreSQL/${v}/bin/${tool}.exe`
    if (fs.existsSync(g)) { try { await run(g, ['--version'], { timeout: 20_000 }); return g } catch { /* */ } }
  }
  return null
}

const parsed = new URL(url)
const tool = await findTool('pg_restore')
if (!tool) { console.error('pg_restore پیدا نشد (PATH یا C:/Program Files/PostgreSQL/*/bin).'); process.exit(1) }

// چک خالی‌بودن مقصد
const psqlTool = tool.replace(/pg_restore(\.exe)?$/, 'psql$1')
const env = { ...process.env, PGPASSWORD: decodeURIComponent(parsed.password || '') }
const dbName = parsed.pathname.slice(1)
const { stdout } = await run(psqlTool, ['-h', parsed.hostname, '-p', parsed.port || '5432', '-U', parsed.username, '-d', dbName, '-tAc', "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'"], { timeout: 30_000, env })
if (Number(stdout.trim()) > 0 && !process.env.RESTORE_FORCE) {
  console.error(`دیتابیس «${dbName}» خالی نیست (${stdout.trim()} جدول). برای بازگردانی روی دیتای موجود RESTORE_FORCE=1 بگذارید.`)
  process.exit(1)
}

const args = ['-h', parsed.hostname, '-p', parsed.port || '5432', '-U', parsed.username, '-d', dbName, '--no-owner', '--no-privileges']
if (process.env.RESTORE_FORCE) args.push('--clean', '--if-exists')
args.push(dump)
try {
  await run(tool, args, { timeout: 15 * 60_000, env })
  console.log(`OK بازیابی ${path.basename(dump)} → ${dbName}`)
  process.exit(0)
} catch (e) {
  // pg_restore با وجود موفقیت هم ممکن است خطاهای جزئی (مثل extension) برگرداند؛ خروجی را نشان می‌دهیم
  console.error(String(e.stderr || e.message).split('\n').slice(-15).join('\n'))
  process.exit(1)
}
