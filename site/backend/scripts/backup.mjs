// کارت ۷.۲ — پشتیبان‌گیری PostgreSQL با pg_dump (فرمت custom فشرده) + نگهداری محدود + گزارش موفق/ناموفق.
//
// استفاده:
//   node scripts/backup.mjs [DATABASE_URL]              # یک پشتیبان می‌گیرد
//   node scripts/restore.mjs <dump-file> [DATABASE_URL] # بازیابی در یک دیتابیس «خالی»
//
// تنظیم‌ها (env):
//   BACKUP_DIR        مقصد فایل‌ها (پیش‌فرض site/backups — خارج از git)
//   BACKUP_KEEP       حداکثر تعداد پشتیبان نگهداری‌شده (پیش‌فرض ۱۴؛ قدیمی‌ترها حذف می‌شوند)
//   BACKUP_PG_DUMP    مسیر کامل pg_dump/pg_restore (پیش‌فرض: جست‌وجو در PATH و مسیرهای شناخته‌شده و Docker)
//
// زمان‌بندی روی هاست واقعی انجام می‌شود (cron یا Windows Task Scheduler) — نمونه در site/docs/PHASE-7-STATUS.md.
// خروجی هر اجرا هم در کنسول است و هم یک خط در BACKUP_DIR/backup.log (موافق/ناموفق با دلیل) تا قابل پایش باشد.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const run = promisify(execFile)
const here = path.dirname(fileURLToPath(import.meta.url))
const BACKEND = path.resolve(here, '..')

const env = process.env
const url = process.argv[2] || env.BACKUP_DATABASE_URL || env.DATABASE_URL
if (!url) { console.error('DATABASE_URL / BACKUP_DATABASE_URL یا آرگومان اول لازم است.'); process.exit(2) }

const dir = path.resolve(BACKEND, env.BACKUP_DIR || '../backups')
const keep = Math.max(1, Number(env.BACKUP_KEEP) || 14)
fs.mkdirSync(dir, { recursive: true })
const logFile = path.join(dir, 'backup.log')
const log = (line) => { fs.appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`); console.log(line) }

/** pg_dump/pg_restore را پیدا می‌کند: PATH → مسیرهای شناخته‌شدهٔ ویندوز → Docker Compose سرویس db */
async function findTool(tool) {
  const tryRun = async (cmd, args) => { try { await run(cmd, ['--version'], { timeout: 20_000 }); return { cmd } } catch { return null } }
  if (await tryRun(tool)) return { cmd: tool }
  const guesses = [
    `C:/Program Files/PostgreSQL/16/bin/${tool}.exe`,
    `C:/Program Files/PostgreSQL/15/bin/${tool}.exe`,
    `C:/Program Files/PostgreSQL/17/bin/${tool}.exe`,
  ]
  for (const g of guesses) {
    if (!fs.existsSync(g)) continue
    try { await run(g, ['--version'], { timeout: 20_000 }); return { cmd: g } } catch { /* خراب؛ ادامه */ }
  }
  // Docker: سرویس db با docker compose (فقط اگر پروژه با db:up بالا آمده باشد)
  try { await run('docker', ['compose', '-f', path.join(BACKEND, 'docker-compose.yml'), 'exec', '-T', 'db', tool, '--version'], { timeout: 30_000 }) } catch { /* بدون Docker هم ادامه */ }
  return { cmd: 'docker', docker: true }
}

const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19)
const out = path.join(dir, `aban-${stamp}.dump`)

const parsed = new URL(url)
const dbArgs = ['-h', parsed.hostname, '-p', parsed.port || '5432', '-U', parsed.username, '-Fc', '-f', out, parsed.pathname.slice(1)]
const tool = await findTool('pg_dump')
try {
  if (tool.docker) {
    await run('docker', ['compose', '-f', path.join(BACKEND, 'docker-compose.yml'), 'exec', '-T', 'db', 'pg_dump', '-U', parsed.username, '-Fc'], { timeout: 10 * 60_000, maxBuffer: 1 << 28 })
      .then(({ stdout }) => fs.writeFileSync(out, stdout))
  } else {
    await run(tool.cmd, dbArgs, { timeout: 10 * 60_000, env: { ...process.env, PGPASSWORD: decodeURIComponent(parsed.password || '') } })
  }
  const size = fs.statSync(out).size
  if (size < 1000) throw new Error(`فایل پشتیبان غیرعادی کوچک است (${size} بایت)`)
  // نگهداری محدود: قدیمی‌ترین‌ها حذف می‌شوند
  const dumps = fs.readdirSync(dir).filter((f) => /^aban-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}\.dump$/.test(f)).sort()
  for (const old of dumps.slice(0, Math.max(0, dumps.length - keep))) { fs.unlinkSync(path.join(dir, old)); log(`retention: حذف ${old}`) }
  log(`OK pg_dump → ${out} (${(size / 1024).toFixed(1)} kB)`)
  process.exit(0)
} catch (e) {
  const why = e.stderr ? String(e.stderr).split('\n').filter(Boolean).slice(-2).join(' | ') : e.message
  fs.existsSync(out) && fs.statSync(out).size === 0 && fs.unlinkSync(out)
  log(`FAIL pg_dump: ${why}`)
  console.error(why)
  process.exit(1)
}
