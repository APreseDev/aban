import { loadConfig } from '../src/config.js'
import { openDb, resetDb } from '../src/db.js'
import { seedCatalog, ensureAdmin } from '../src/seed.js'
import { seedDemo } from '../src/seed-demo.js'

try { process.loadEnvFile?.('.env') } catch { /* ignore */ }
const config = loadConfig()
if (process.argv.includes('--reset') && config.production) { console.error('seed:reset در production مجاز نیست.'); process.exit(1) }
const db = await openDb(config.databaseUrl, { poolMax: 3, ssl: config.dbSsl })
if (process.argv.includes('--reset')) {
  await resetDb(db)
  console.log('جدول‌های قبلی پاک و ساخته شدند.')
}
await seedCatalog(db)
const pw = await ensureAdmin(db, { phone: process.env.ADMIN_PHONE || (config.production ? undefined : '09120000000'), password: process.env.ADMIN_PASSWORD, production: config.production })
const demo = !config.production && !process.argv.includes('--no-demo') ? await seedDemo(db) : false
const n = async (t) => (await db.prepare(`SELECT COUNT(*) n FROM ${t}`).get()).n
console.log(`دسته‌ها: ${await n('categories')} | برندها: ${await n('brands')} | محصولات: ${await n('products')} | اسلایدها: ${await n('slides')} | بنرها: ${await n('banners')} | سفارش‌ها: ${await n('orders')} | نظرها: ${await n('reviews')} | پیام‌ها: ${await n('contact_messages')}`)
if (demo) console.log('داده فیک نمایشی ساخته شد (کاربران نمونه با رمز Demo12345). برای نساختن آن: npm run seed -- --no-demo')
if (pw) console.log(`حساب مدیر ساخته شد → موبایل: ${process.env.ADMIN_PHONE || '09120000000'}  رمز (فقط همین یک‌بار نمایش داده می‌شود): ${pw}`)
await db.close()
