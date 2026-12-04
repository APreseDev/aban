import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { tx } from './db.js'
import { hashPassword } from './auth.js'

const SEED = path.resolve(import.meta.dirname, '../seed/seed.json')

// داده نمایشی (Mock) را وارد دیتابیس می‌کند؛ محصولات با is_mock=1 علامت می‌خورند.
export async function seedCatalog(db, data = JSON.parse(fs.readFileSync(SEED, 'utf8'))) {
  await tx(db, async () => {
    const cat = db.prepare('INSERT INTO categories (slug, name, parent_id, confirmed, sort) VALUES (?, ?, ?, ?, ?) ON CONFLICT (slug) DO NOTHING')
    for (const c of data.categories) {
      await cat.run(c.slug, c.name, null, c.confirmed ? 1 : 0, c.sort)
      const pid = (await db.prepare('SELECT id FROM categories WHERE slug = ?').get(c.slug)).id
      for (const [i, x] of c.children.entries()) await cat.run(x.slug, x.name, pid, x.confirmed ? 1 : 0, i)
    }
    const br = db.prepare('INSERT INTO brands (name) VALUES (?) ON CONFLICT (name) DO NOTHING')
    for (const b of data.brands) await br.run(b)
    const insP = db.prepare('INSERT INTO products (slug, name, category_id, brand_id, price, old_price, in_stock, short, specs, is_mock) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1) ON CONFLICT (slug) DO NOTHING')
    const insV = db.prepare('INSERT INTO product_variants (product_id, name, price, in_stock, sort) VALUES (?, ?, ?, ?, ?)')
    for (const p of data.products) {
      const c = await db.prepare('SELECT id FROM categories WHERE slug = ?').get(p.category)
      const b = await db.prepare('SELECT id FROM brands WHERE name = ?').get(p.brand)
      const r = await insP.run(p.slug, p.name, c.id, b?.id ?? null, p.price, p.oldPrice, p.inStock ? 1 : 0, p.short, JSON.stringify(p.specs))
      if (r.changes) for (const [i, x] of p.variants.entries()) await insV.run(Number(r.lastInsertRowid), x.name, x.price, x.inStock ? 1 : 0, i)
    }
    if (data.settings && !(await db.prepare('SELECT 1 AS x FROM settings LIMIT 1').get())) {
      const insT = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)')
      for (const [k, val] of Object.entries(data.settings)) await insT.run(k, typeof val === 'boolean' ? (val ? '1' : '0') : String(val))
    }
    if (!(await db.prepare('SELECT 1 AS x FROM banners LIMIT 1').get())) {
      const insB = db.prepare('INSERT INTO banners (title, text, cta, link, tone, sort) VALUES (?, ?, ?, ?, ?, ?)')
      for (const b of data.banners || []) await insB.run(b.title, b.text, b.cta, b.link, b.tone, b.sort)
    }
    if (!(await db.prepare('SELECT 1 AS x FROM slides LIMIT 1').get())) {
      const insS = db.prepare('INSERT INTO slides (image, alt, title, text, cta, link, countdown_end, is_mock, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      for (const s of data.slides) await insS.run(s.image, s.alt, s.title, s.text, s.cta, s.link, s.countdown ? new Date(Date.now() + 4 * 86400_000).toISOString() : null, s.mock ? 1 : 0, s.sort)
    }
  })
}

export async function ensureAdmin(db, { phone, password, production }) {
  if (await db.prepare("SELECT 1 AS x FROM users WHERE role = 'admin' LIMIT 1").get()) return null
  if (!phone) throw new Error('ADMIN_PHONE تنظیم نشده است.')
  let pw = password
  let generated = false
  if (!pw) {
    if (production) throw new Error('در production باید ADMIN_PASSWORD تنظیم شود.')
    pw = crypto.randomBytes(9).toString('base64url'); generated = true
  }
  if (pw.length < 8) throw new Error('ADMIN_PASSWORD باید حداقل ۸ نویسه باشد.')
  await db.prepare("INSERT INTO users (phone, name, password_hash, role, staff_role) VALUES (?, 'مدیر', ?, 'admin', 'super_admin')").run(phone, await hashPassword(pw))
  return generated ? pw : null
}
