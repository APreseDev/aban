import { HttpError, limiter } from '../http.js'
import { v } from '../validate.js'

// پرسش و پاسخ محصول + کاتالوگ/دیتاشیت قابل دانلود.
// پرسش مشتری تا وقتی مدیر پاسخ ندهد نمایش داده نمی‌شود (پاسخ‌دادن = تأیید).
const KINDS = ['datasheet', 'catalog', 'manual']

export function registerQa(r, { db, config, needUser, needAdmin }) {
  const qLimit = limiter(config.limits.questions, 'questions')
  const productBySlug = async (slug) => {
    const p = await db.prepare('SELECT id FROM products WHERE slug = ?').get(slug)
    if (!p) throw new HttpError(404, 'محصول پیدا نشد.')
    return p
  }

  r.get('/api/products/:slug/questions', async ({ params }) => {
    const p = await productBySlug(params.slug)
    return db.prepare('SELECT id, name, question, answer, answered_at AS "answeredAt", created_at AS "createdAt" FROM product_questions WHERE product_id = ? AND approved = 1 ORDER BY id DESC LIMIT 50').all(p.id)
  })
  r.post('/api/products/:slug/questions', needUser, qLimit, async (ctx) => {
    const p = await productBySlug(ctx.params.slug)
    const question = v.str(v.obj(ctx.body).question, 'question', { min: 5, max: 500, label: 'پرسش' })
    await db.prepare('INSERT INTO product_questions (product_id, user_id, name, question) VALUES (?, ?, ?, ?)').run(p.id, ctx.user.id, ctx.user.name, question)
    ctx.status = 201
    return { ok: true, message: 'پرسش شما ثبت شد و پس از پاسخ فروشگاه نمایش داده می‌شود.' }
  })

  // کاتالوگ‌های عمومی (بدون محصول مشخص)؛ فایل‌های هر محصول داخل پاسخ خود محصول هستند
  r.get('/api/downloads', async () => db.prepare('SELECT id, title, url, kind FROM product_files WHERE product_id IS NULL ORDER BY sort, id').all())

  /* ---------- مدیر ---------- */
  r.get('/api/admin/questions', needAdmin, async ({ query }) => db.prepare(`SELECT q.id, q.question, q.answer, q.approved, q.created_at AS "createdAt", q.answered_at AS "answeredAt", q.name, p.name AS product, p.slug FROM product_questions q JOIN products p ON p.id = q.product_id ${query.pending === '1' ? "WHERE q.answer = ''" : ''} ORDER BY q.id DESC LIMIT 200`).all())
  r.patch('/api/admin/questions/:id', needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const b = v.obj(ctx.body)
    const answer = v.optStr(b.answer, 'answer', { max: 1500, label: 'پاسخ' })
    const approved = answer ? 1 : (b.approved === undefined ? 0 : v.bool(b.approved) ? 1 : 0) // پاسخ‌دادن = تأیید
    const n = (await db.prepare('UPDATE product_questions SET answer = ?, approved = ?, answered_at = CASE WHEN ? <> \'\' THEN now() ELSE NULL END WHERE id = ?').run(answer, approved, answer, id)).changes
    if (!n) throw new HttpError(404, 'پرسش پیدا نشد.')
    return { ok: true }
  })
  r.del('/api/admin/questions/:id', needAdmin, async (ctx) => {
    const n = (await db.prepare('DELETE FROM product_questions WHERE id = ?').run(v.int(ctx.params.id, 'id', { min: 1 }))).changes
    if (!n) throw new HttpError(404, 'پرسش پیدا نشد.')
  })

  r.get('/api/admin/files', needAdmin, async ({ query }) => {
    if (query.productId) return db.prepare('SELECT id, product_id AS "productId", title, url, kind, sort FROM product_files WHERE product_id = ? ORDER BY sort, id').all(v.int(query.productId, 'productId', { min: 1 }))
    return db.prepare('SELECT f.id, f.product_id AS "productId", p.name AS product, f.title, f.url, f.kind, f.sort FROM product_files f LEFT JOIN products p ON p.id = f.product_id ORDER BY f.id DESC LIMIT 300').all()
  })
  r.post('/api/admin/files', needAdmin, async (ctx) => {
    const b = v.obj(ctx.body)
    const productId = b.productId == null || b.productId === '' ? null : v.int(b.productId, 'productId', { min: 1 })
    if (productId && !(await db.prepare('SELECT 1 AS x FROM products WHERE id = ?').get(productId))) throw new HttpError(400, 'محصول وجود ندارد.', { productId: 'محصول وجود ندارد.' })
    const kind = KINDS.includes(b.kind) ? b.kind : 'datasheet'
    const id = Number((await db.prepare('INSERT INTO product_files (product_id, title, url, kind, sort) VALUES (?, ?, ?, ?, ?)').run(productId, v.str(b.title, 'title', { max: 120, label: 'عنوان' }), v.url(b.url, 'url'), kind, v.int(b.sort ?? 0, 'sort', { min: 0, max: 1000 }))).lastInsertRowid)
    ctx.status = 201
    return { id }
  })
  r.del('/api/admin/files/:id', needAdmin, async (ctx) => {
    const n = (await db.prepare('DELETE FROM product_files WHERE id = ?').run(v.int(ctx.params.id, 'id', { min: 1 }))).changes
    if (!n) throw new HttpError(404, 'فایل پیدا نشد.')
  })
}
