// بررسی مسیر ارتقا: دیتابیسی با مهاجرت‌های قدیمی می‌سازیم، داده می‌گذاریم،
// بعد با کد جدید باز می‌کنیم تا مطمئن شویم فقط مهاجرت جدید اضافه می‌شود و داده دست نمی‌خورد.
import pg from 'pg'
import { migrations } from '../src/schema.js'
import { openDb } from '../src/db.js'

const url = process.env.TEST_DATABASE_URL
const schema = 'upgrade_check'
const admin = new pg.Client({ connectionString: url })
await admin.connect()
await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`)
await admin.query(`CREATE SCHEMA ${schema}`)
await admin.query(`SET search_path TO ${schema}`)
// همان‌طور که db.js می‌سازد
await admin.query(`CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`)

// فقط مهاجرت‌های قدیمی (همه به‌جز آخری)
for (const m of migrations.slice(0, -1)) {
  await admin.query(m.sql)
  await admin.query('INSERT INTO schema_migrations (id) VALUES ($1) ON CONFLICT DO NOTHING', [m.id])
}
// دادهٔ موجود قبل از ارتقا
await admin.query(`INSERT INTO categories (slug, name) VALUES ('c1', 'دسته')`)
await admin.query(`INSERT INTO products (slug, name, category_id, price, stock)
                   VALUES ('p1', 'کالای قدیمی', (SELECT id FROM categories WHERE slug='c1'), 1000, 7)`)
const before = (await admin.query('SELECT COUNT(*)::int AS n FROM products')).rows[0].n
const oldMigrations = (await admin.query('SELECT COUNT(*)::int AS n FROM schema_migrations')).rows[0].n
await admin.end()

// ارتقا با کد جدید
const db = await openDb(url, { schema })
const table = (await db.query(`SELECT to_regclass('stock_movements') AS t`)).rows[0].t
const after = (await db.query('SELECT COUNT(*)::int AS n FROM products')).rows[0].n
const stock = (await db.query(`SELECT stock FROM products WHERE slug = 'p1'`)).rows[0].stock
const applied = (await db.query('SELECT id FROM schema_migrations ORDER BY id')).rows.map((r) => r.id)

// مهاجرت جدید باید فقط یکی اضافه کرده باشد و جدول قدیمی‌ها را از بین برده باشد
const newOnes = applied.filter((id) => !migrations.slice(0, -1).some((m) => m.id === id))
console.log(JSON.stringify({
  stockMovementsTable: table,
  productsBefore: before, productsAfter: after, keptStock: stock,
  migrationsBefore: oldMigrations, migrationsAfter: applied.length, newlyApplied: newOnes,
}, null, 2))

await db.pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`)
await db.close()
