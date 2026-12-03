// ساخت sitemap.xml و robots.txt از دیتابیس. مثال (پس از build فرانت):
//   SITE_URL=https://example.ir node scripts/sitemap.mjs ../project/dist
// خروجی داخل پوشهٔ داده‌شده (پیش‌فرض: همین پوشه) نوشته می‌شود؛ با cron روزانه هم می‌توان اجرا کرد.
import fs from 'node:fs'
import path from 'node:path'
import { loadConfig } from '../src/config.js'
import { openDb } from '../src/db.js'
import { buildSitemap, buildRobots } from '../src/sitemap.js'

try { process.loadEnvFile?.('.env') } catch { /* ignore */ }
const config = loadConfig()
if (!config.siteUrl) { console.error('SITE_URL را در .env یا محیط تنظیم کنید (مثلاً https://example.ir).'); process.exit(1) }
const out = path.resolve(process.argv[2] || '.')
fs.mkdirSync(out, { recursive: true })
const db = await openDb(config.databaseUrl, { poolMax: 2, ssl: config.dbSsl })
fs.writeFileSync(path.join(out, 'sitemap.xml'), await buildSitemap(db, config.siteUrl))
fs.writeFileSync(path.join(out, 'robots.txt'), buildRobots(config.siteUrl))
console.log(`sitemap.xml و robots.txt در ${out} نوشته شد.`)
await db.close()
