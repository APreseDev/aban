import fs from 'node:fs'
import { AsyncLocalStorage } from 'node:async_hooks'
import pg from 'pg'
import { migrations, NO_ID_TABLES, ALL_TABLES } from './schema.js'

// ---- نوع‌ها: COUNT/SUM (bigint)، numeric و timestamptz را به Number و رشتهٔ ISO تبدیل می‌کنیم ----
pg.types.setTypeParser(20, (s) => Number(s)) // int8
pg.types.setTypeParser(1700, (s) => Number(s)) // numeric
pg.types.setTypeParser(1184, (s) => new Date(s).toISOString()) // timestamptz

// تبدیل «?» به «$1، $2، ...» (بیرون از رشته‌های داخل کوتیشن)
const cache = new Map()
export function toPg(sql) {
  let out = cache.get(sql)
  if (out) return out
  out = ''
  let n = 0
  let q = false
  for (const ch of sql) {
    if (ch === "'") q = !q
    out += ch === '?' && !q ? `$${++n}` : ch
  }
  if (cache.size > 2000) cache.clear()
  cache.set(sql, out)
  return out
}

// اگر در یک تراکنش (tx) باشیم، همهٔ پرسش‌ها از همان اتصال می‌روند (AsyncLocalStorage)؛
// پس کدی که `db` بیرونی را صدا می‌زند هم خودکار داخل تراکنش اجرا می‌شود.
const als = new AsyncLocalStorage()

export class Db {
  constructor(pool, { schema } = {}) { this.pool = pool; this.schema = schema }

  /** اجرای مستقیم SQL با پارامترهای `$1` یا `?`؛ نتیجهٔ خام pg را برمی‌گرداند. */
  async query(sql, params = []) {
    const store = als.getStore()
    const text = toPg(sql)
    return store && store.db === this ? store.client.query(text, params) : this.pool.query(text, params)
  }

  /** هم‌ریخت با API قدیمی: prepare(sql).get/all/run(...params) — همه async هستند. */
  prepare(sql) {
    const ins = /^\s*INSERT\s+INTO\s+(\w+)/i.exec(sql)
    const withId = ins && !NO_ID_TABLES.has(ins[1].toLowerCase()) && !/\bRETURNING\b/i.test(sql)
    return {
      get: async (...p) => (await this.query(sql, p)).rows[0],
      all: async (...p) => (await this.query(sql, p)).rows,
      run: async (...p) => {
        const r = await this.query(withId ? `${sql} RETURNING id` : sql, p)
        return { changes: r.rowCount, lastInsertRowid: r.rows?.[0]?.id }
      },
    }
  }

  /** اجرای یک یا چند دستور بدون پارامتر */
  async exec(sql) {
    const store = als.getStore()
    return store && store.db === this ? store.client.query(sql) : this.pool.query(sql)
  }

  async close() { await this.pool.end() }
}

const DEADLOCK = new Set(['40P01', '40001']) // deadlock یا serialization failure: امن است که دوباره تلاش شود

/** اجرای چند دستور به‌صورت تراکنش؛ در خطا برگشت می‌خورد. تراکنش تودرتو به تراکنش بیرونی می‌پیوندد. */
export async function tx(db, fn, { retries = 2 } = {}) {
  if (als.getStore()?.db === db) return fn()
  for (let attempt = 0; ; attempt++) {
    const client = await db.pool.connect()
    try {
      await client.query('BEGIN')
      const r = await als.run({ db, client }, fn)
      await client.query('COMMIT')
      return r
    } catch (e) {
      try { await client.query('ROLLBACK') } catch { /* اتصال خراب است */ }
      if (DEADLOCK.has(e?.code) && attempt < retries) { await new Promise((r) => setTimeout(r, 20 + Math.random() * 60)); continue }
      throw e
    } finally {
      client.release()
    }
  }
}

/** خطای «مقدار تکراری» (unique) در PostgreSQL */
export const isUnique = (e) => e?.code === '23505'

async function migrate(db) {
  // قفل مشورتی: اگر چند نمونه سرور هم‌زمان بالا بیایند، فقط یکی مهاجرت را اجرا می‌کند.
  const client = await db.pool.connect()
  try {
    await client.query('SELECT pg_advisory_lock(727274)')
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())')
    const done = new Set((await client.query('SELECT id FROM schema_migrations')).rows.map((r) => r.id))
    for (const m of migrations) {
      if (done.has(m.id)) continue
      try {
        await client.query('BEGIN')
        await client.query(m.sql)
        await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [m.id])
        await client.query('COMMIT')
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {})
        throw new Error(`مهاجرت ${m.id} ناموفق بود: ${e.message}`)
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(727274)').catch(() => {})
    client.release()
  }
}

/**
 * اتصال به PostgreSQL و اجرای مهاجرت‌ها.
 * @param {string} url مثال: postgres://user:pass@localhost:5432/aban
 * @param {{schema?: string, poolMax?: number, ssl?: boolean, ca?: string}} opts  schema برای ایزوله‌کردن تست‌ها؛
 *   ssl با rejectUnauthorized:true و (در صورت تنظیم) ca — مسیر فایل PEM یا خودِ PEM.
 */
export async function openDb(url, { schema, poolMax = 10, ssl = false, ca } = {}) {
  if (!url) throw new Error('DATABASE_URL تنظیم نشده است (مثال: postgres://user:pass@localhost:5432/aban).')
  if (schema && !/^[a-z_][a-z0-9_]{0,40}$/.test(schema)) throw new Error('نام schema نامعتبر است.')
  const opts = ['-c timezone=UTC']
  if (schema) opts.push(`-c search_path=${schema},public`)
  let sslOpts
  if (ssl) {
    // گواهی سرور اعتبارسنجی می‌شود (MITM ممکن نیست)؛ CA از DB_SSL_CA (مسیر فایل یا خود PEM)
    let caPem
    if (ca) {
      try { caPem = ca.includes('BEGIN CERTIFICATE') ? ca : (await fs.promises.readFile(ca, 'utf8')) } catch { throw new Error('DB_SSL_CA خوانده نشد (مسیر فایل PEM یا خود PEM بدهید).') }
    }
    sslOpts = { rejectUnauthorized: true, ...(caPem ? { ca: caPem } : {}) }
  }
  const pool = new pg.Pool({
    connectionString: url, max: poolMax, options: opts.join(' '),
    ssl: sslOpts,
    connectionTimeoutMillis: 10_000, idleTimeoutMillis: 30_000, statement_timeout: 20_000, application_name: 'aban-api',
  })
  // خطای اتصال بیکار (مثلاً ری‌استارت دیتابیس) نباید برنامه را از کار بیندازد
  pool.on('error', (e) => console.error('[pg] خطای اتصال بیکار:', e.message))
  const db = new Db(pool, { schema })
  try {
    if (schema) await pool.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`)
    await migrate(db)
  } catch (e) { await pool.end().catch(() => {}); throw e }
  return db
}

/** فقط برای تست/توسعه: حذف همهٔ جدول‌ها و ساخت دوباره */
export async function resetDb(db) {
  for (const t of ALL_TABLES) await db.exec(`DROP TABLE IF EXISTS ${t} CASCADE`)
  await migrate(db)
}

/** فقط برای تست: حذف schema ایزوله و بستن اتصال‌ها */
export async function dropSchemaAndClose(db) {
  if (db.schema) await db.pool.query(`DROP SCHEMA IF EXISTS ${db.schema} CASCADE`)
  await db.close()
}
