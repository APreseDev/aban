// کارت ۴.۶ — تیکت و چت پشتیبانی: تیکتِ متصل به حسابِ مشتری، وضعیت سه‌حالته، رشتهٔ پاسخ‌ها
// و کنترل دسترسی سمت سرور. «چت آنلاین» به‌صورت پالینگ چندثانیه‌ای در رابط پیاده می‌شود
// (بدون WebSocket) — پیام‌ها همیشه از سرور خوانده می‌شوند و مالکیت تیکت همین‌جا بررسی می‌شود.
import { HttpError, limiter } from '../http.js'
import { v } from '../validate.js'
import { can, maskContact } from '../permissions.js'
import { fire, notify } from '../notify.js'

const STATUSES = ['open', 'answered', 'closed']
const STATUS_FA = { open: 'نیازمند پاسخ', answered: 'پاسخ داده شده', closed: 'بسته' }

const ticketOut = (t) => ({
  id: Number(t.id), code: t.code, subject: t.subject, status: t.status, statusFa: STATUS_FA[t.status],
  orderId: t.order_id == null ? null : Number(t.order_id),
  createdAt: t.created_at, updatedAt: t.updated_at,
  ...(t.customer !== undefined ? { customer: t.customer, phone: t.phone, userId: t.user_id == null ? null : Number(t.user_id) } : {}),
})

const SEL = `SELECT t.id, t.code, t.subject, t.status, t.order_id, t.user_id, t.created_at, t.updated_at, u.name AS customer, u.phone
  FROM tickets t LEFT JOIN users u ON u.id = t.user_id`

export function registerTickets(r, { db, config, needUser, needAdmin, providers }) {
  const createLimit = limiter(config.limits.ticket, 'ticket')
  const msgLimit = limiter(config.limits.ticketMsg, 'ticket-msg')

  /* ---------- مشتری ---------- */
  // ایجاد تیکت فقط برای کاربرِ واردشده تا تیکت همیشه «به مشتری درست متصل» باشد (مهمانِ بدون حساب پذیرفته نمی‌شود).
  r.post('/api/tickets', needUser, createLimit, async (ctx) => {
    const b = v.obj(ctx.body)
    const subject = v.str(b.subject, 'subject', { max: 200, label: 'عنوان' }).trim()
    const body = v.str(b.body, 'body', { max: 4000, label: 'متن پیام' }).trim()
    if (subject.length < 3) throw new HttpError(400, 'عنوان تیکت باید حداقل ۳ نویسه باشد.', { subject: 'کوتاه' })
    if (!body) throw new HttpError(400, 'متن پیام را بنویسید.', { body: 'الزامی' })
    let orderId = null
    if (b.orderId != null && b.orderId !== '') {
      orderId = v.int(b.orderId, 'orderId', { min: 1 })
      const own = await db.prepare('SELECT id FROM orders WHERE id = ? AND user_id = ?').get(orderId, ctx.user.id)
      if (!own) throw new HttpError(400, 'سفارش موردنظر برای شما پیدا نشد.', { orderId: 'نامعتبر' })
    }
    const { lastInsertRowid: id } = await db.prepare('INSERT INTO tickets (user_id, order_id, subject) VALUES (?, ?, ?)').run(ctx.user.id, orderId, subject)
    const code = `TK${100000 + id}`
    await db.prepare('UPDATE tickets SET code = ? WHERE id = ?').run(code, id)
    await db.prepare('INSERT INTO ticket_messages (ticket_id, user_id, author, body) VALUES (?, ?, ?, ?)').run(id, ctx.user.id, 'customer', body)
    const t = await db.prepare(`${SEL} WHERE t.id = ?`).get(id)
    ctx.status = 201
    return { ...ticketOut(t), messages: await messages(db, id) }
  })

  // فهرست تیکت‌های خودِ کاربر (فقط همین کاربر؛ تیکت دیگران اصلاً دیده نمی‌شود)
  r.get('/api/tickets/mine', needUser, async (ctx) => {
    const rows = await db.prepare(`SELECT t.id, t.code, t.subject, t.status, t.order_id, t.created_at, t.updated_at,
      (SELECT COUNT(*) FROM ticket_messages m WHERE m.ticket_id = t.id) AS messages,
      (SELECT body FROM ticket_messages m WHERE m.ticket_id = t.id ORDER BY m.id DESC LIMIT 1) AS last
      FROM tickets t WHERE t.user_id = ? ORDER BY t.id DESC LIMIT 100`).all(ctx.user.id)
    return rows.map((t) => ({ ...ticketOut(t), messages: Number(t.messages), last: t.last }))
  })

  // جزئیات + رشتهٔ گفتگو؛ مالکیت اینجا بررسی می‌شود (تیکت دیگری → 404، نه 403، تا وجودش فاش نشود)
  const mine = async (ctx) => {
    const t = await db.prepare(`${SEL} WHERE t.id = ?`).get(v.int(ctx.params.id, 'id', { min: 1 }))
    if (!t || Number(t.user_id) !== Number(ctx.user.id)) throw new HttpError(404, 'تیکت پیدا نشد.')
    return t
  }
  r.get('/api/tickets/:id', needUser, async (ctx) => {
    const t = await mine(ctx)
    return { ...ticketOut(t), messages: await messages(db, t.id) }
  })
  // پاسخ مشتری → وضعیت «نیازمند پاسخ»؛ تیکتِ بسته پذیرفته نمی‌شود (۴۰۹)
  r.post('/api/tickets/:id/messages', needUser, msgLimit, async (ctx) => {
    const t = await mine(ctx)
    if (t.status === 'closed') throw new HttpError(409, 'این تیکت بسته شده است؛ برای ادامه، تیکت جدیدی ثبت کنید.')
    const body = v.str(v.obj(ctx.body).body, 'body', { max: 4000, label: 'پیام' }).trim()
    if (!body) throw new HttpError(400, 'متن پیام را بنویسید.', { body: 'الزامی' })
    await db.prepare("UPDATE tickets SET status = 'open', updated_at = now() WHERE id = ?").run(t.id)
    await db.prepare('INSERT INTO ticket_messages (ticket_id, user_id, author, body) VALUES (?, ?, ?, ?)').run(t.id, ctx.user.id, 'customer', body)
    ctx.status = 201
    return { ...ticketOut(await db.prepare(`${SEL} WHERE t.id = ?`).get(t.id)), messages: await messages(db, t.id) }
  })

  /* ---------- پشتیبانی / مدیر ---------- */
  r.get('/api/admin/tickets', needAdmin, async (ctx) => {
    const { query } = ctx
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 200, 1), 500)
    const where = [], args = []
    if (STATUSES.includes(query.status)) { where.push('t.status = ?'); args.push(query.status) }
    const q = String(query.q || '').trim().slice(0, 80)
    if (q) { const like = `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`; where.push(`(t.code ILIKE ? ESCAPE '\\' OR t.subject ILIKE ? ESCAPE '\\' OR u.name ILIKE ? ESCAPE '\\' OR u.phone ILIKE ? ESCAPE '\\')`); args.push(like, like, like, like) }
    const rows = await db.prepare(`${SEL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY t.id DESC LIMIT ?`).all(...args, limit)
    const full = can(ctx.user, 'pii.customer')
    return rows.map((t) => ticketOut({ ...t, phone: full ? t.phone : maskContact(t.phone) }))
  })
  r.get('/api/admin/tickets/:id', needAdmin, async (ctx) => {
    const t = await db.prepare(`${SEL} WHERE t.id = ?`).get(v.int(ctx.params.id, 'id', { min: 1 }))
    if (!t) throw new HttpError(404, 'تیکت پیدا نشد.')
    const full = can(ctx.user, 'pii.customer')
    return { ...ticketOut({ ...t, phone: full ? t.phone : maskContact(t.phone) }), messages: await messages(db, t.id) }
  })
  r.patch('/api/admin/tickets/:id', needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const status = v.str(v.obj(ctx.body).status, 'status', { max: 20, label: 'وضعیت' })
    if (!STATUSES.includes(status)) throw new HttpError(400, 'وضعیت نامعتبر است.', { status: `یکی از: ${STATUSES.join(', ')}` })
    if (!(await db.prepare('UPDATE tickets SET status = ?, updated_at = now() WHERE id = ?').run(status, id)).changes) throw new HttpError(404, 'تیکت پیدا نشد.')
    ctx.audit = { entity: 'ticket', entityId: id, summary: `وضعیت تیکت #${id}: → ${STATUS_FA[status]}` }
    return ticketOut(await db.prepare(`${SEL} WHERE t.id = ?`).get(id))
  })
  // پاسخ پشتیبانی → وضعیت «پاسخ داده شده» + اعلان پیامکی به مشتری (در پس‌زمینه؛ خطای پیامک کار را خراب نمی‌کند)
  r.post('/api/admin/tickets/:id/messages', needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const t = await db.prepare(`${SEL} WHERE t.id = ?`).get(id)
    if (!t) throw new HttpError(404, 'تیکت پیدا نشد.')
    const body = v.str(v.obj(ctx.body).body, 'body', { max: 4000, label: 'پاسخ' }).trim()
    if (!body) throw new HttpError(400, 'متن پاسخ را بنویسید.', { body: 'الزامی' })
    await db.prepare("UPDATE tickets SET status = 'answered', updated_at = now() WHERE id = ?").run(id)
    await db.prepare('INSERT INTO ticket_messages (ticket_id, user_id, author, body) VALUES (?, ?, ?, ?)').run(id, ctx.user.id, 'staff', body)
    ctx.audit = { entity: 'ticket', entityId: id, summary: `پاسخ پشتیبانی به تیکت ${t.code}` }
    if (t.phone) fire(notify({ db, providers }, { kind: 'ticket-reply', phone: t.phone, subject: `پاسخ تیکت ${t.code}`, text: `پاسخی برای تیکت پشتیبانی ${t.code} ثبت شد؛ از حساب کاربری خود ببینید.` }))
    ctx.status = 201
    return { ...ticketOut(await db.prepare(`${SEL} WHERE t.id = ?`).get(id)), messages: await messages(db, id) }
  })
}

async function messages(db, ticketId) {
  const rows = await db.prepare(`SELECT m.id, m.author, m.body, m.created_at AS "createdAt", m.user_id AS "userId"
    FROM ticket_messages m WHERE m.ticket_id = ? ORDER BY m.id`).all(ticketId)
  return rows.map((m) => ({ ...m, id: Number(m.id), userId: m.userId == null ? null : Number(m.userId) }))
}
