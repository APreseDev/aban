import { HttpError, limiter } from '../http.js'
import { v } from '../validate.js'
import { tx } from '../db.js'
import { getSettings } from '../settings.js'
import { notify, fire } from '../notify.js'
import { can, maskPhone } from '../permissions.js'

// مرجوعی آنلاین: فقط برای سفارش «تحویل‌شده» و در مهلت returnDays (تنظیمات). مشتری با ورود یا «کد سفارش + موبایل» شناسایی می‌شود.
// مجموع تعداد مرجوعیِ هر قلم هیچ‌وقت از تعداد خریدشده بیشتر نمی‌شود (درخواست‌های ردشده حساب نمی‌شوند).
export const REASONS = { defective: 'کالا معیوب است', wrong_item: 'کالای اشتباه ارسال شده', damaged: 'کالا در حمل آسیب دیده', not_needed: 'نیاز ندارم / انصراف', other: 'سایر' }
const STATUSES = ['requested', 'approved', 'rejected', 'received', 'refunded']
const NEXT = { requested: ['approved', 'rejected'], approved: ['received', 'rejected'], received: ['refunded'], rejected: [], refunded: [] }
const STATUS_FA = { requested: 'ثبت شد', approved: 'تأیید شد', rejected: 'رد شد', received: 'کالا دریافت شد', refunded: 'مبلغ بازگشت داده شد' }

export function registerReturns(r, { db, config, providers, needUser, needAdmin }) {
  const limit = limiter(config.limits.returns, 'returns')
  const trackLimit = limiter(config.limits.track, 'track')
  const deps = { db, config, providers }

  async function findOrder(ctx, code, phone) {
    const o = await db.prepare('SELECT * FROM orders WHERE code = ?').get(String(code ?? '').toUpperCase())
    const ok = o && ((ctx.user && o.user_id === ctx.user.id) || (phone != null && phone !== '' && o.phone === v.phone(phone)))
    if (!ok) throw new HttpError(404, 'سفارشی با این مشخصات پیدا نشد.')
    return o
  }

  async function eligibility(o, st, lock = false) {
    const items = await db.prepare(`SELECT oi.id, oi.name, oi.qty, COALESCE((SELECT SUM(ri.qty) FROM return_items ri JOIN returns rt ON rt.id = ri.return_id WHERE ri.order_item_id = oi.id AND rt.status <> 'rejected'), 0) AS returned FROM order_items oi WHERE oi.order_id = ? ORDER BY oi.id${lock ? '' : ''}`).all(o.id)
    let reason = ''
    let deadline = null
    if (!st.returnDays) reason = 'مرجوعی در حال حاضر فعال نیست.'
    else if (o.status !== 'delivered') reason = 'مرجوعی فقط برای سفارش «تحویل داده شده» ممکن است.'
    else {
      deadline = new Date(new Date(o.delivered_at || o.created_at).getTime() + st.returnDays * 86400_000)
      if (deadline < new Date()) reason = `مهلت مرجوعی (${st.returnDays} روز از تحویل) تمام شده است.`
    }
    const rows = items.map((i) => ({ orderItemId: i.id, name: i.name, qty: i.qty, returned: Number(i.returned), remaining: i.qty - Number(i.returned) }))
    if (!reason && !rows.some((i) => i.remaining > 0)) reason = 'برای همهٔ اقلام این سفارش قبلاً درخواست مرجوعی ثبت شده است.'
    return { eligible: !reason, reason: reason || undefined, deadline, days: st.returnDays, items: rows, reasons: REASONS }
  }

  const out = async (row) => {
    const items = await db.prepare('SELECT oi.name, ri.qty FROM return_items ri JOIN order_items oi ON oi.id = ri.order_item_id WHERE ri.return_id = ? ORDER BY ri.id').all(row.id)
    return { id: row.id, code: row.code, orderCode: row.order_code, status: row.status, reason: row.reason, reasonText: REASONS[row.reason] || row.reason, note: row.note, adminNote: row.admin_note, createdAt: row.created_at, updatedAt: row.updated_at, items }
  }
  const SEL = 'SELECT r.*, o.code AS order_code FROM returns r JOIN orders o ON o.id = r.order_id'

  r.get('/api/returns/eligibility', trackLimit, async (ctx) => eligibility(await findOrder(ctx, ctx.query.code, ctx.query.phone), await getSettings(db)))

  r.post('/api/returns', limit, async (ctx) => {
    const b = v.obj(ctx.body)
    const o = await findOrder(ctx, b.code, b.phone)
    const reason = b.reason
    if (!REASONS[reason]) throw new HttpError(400, 'دلیل مرجوعی را انتخاب کنید.', { reason: 'دلیل مرجوعی را انتخاب کنید.' })
    const note = v.optStr(b.note, 'note', { max: 500, label: 'توضیحات' })
    if (!Array.isArray(b.items) || b.items.length < 1 || b.items.length > 20) throw new HttpError(400, 'حداقل یک کالا را انتخاب کنید.', { items: 'حداقل یک کالا را انتخاب کنید.' })
    const st = await getSettings(db)
    const created = await tx(db, async () => {
      await db.prepare('SELECT id FROM orders WHERE id = ? FOR UPDATE').get(o.id) // درخواست‌های هم‌زمان یک سفارش پشت‌سرهم بررسی شوند
      const fresh = await db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id)
      const el = await eligibility(fresh, st)
      if (!el.eligible) throw new HttpError(409, el.reason)
      const want = new Map()
      for (const [i, it] of b.items.entries()) {
        const x = v.obj(it)
        const oiId = v.int(x.orderItemId, `items.${i}.orderItemId`, { min: 1 })
        const qty = v.int(x.qty, `items.${i}.qty`, { min: 1, max: 999, label: 'تعداد' })
        want.set(oiId, (want.get(oiId) || 0) + qty)
      }
      for (const [oiId, qty] of want) {
        const row = el.items.find((i) => i.orderItemId === oiId)
        if (!row) throw new HttpError(400, 'یکی از اقلام متعلق به این سفارش نیست.')
        if (qty > row.remaining) throw new HttpError(409, `برای «${row.name}» حداکثر ${row.remaining.toLocaleString('fa-IR')} عدد قابل مرجوعی است.`)
      }
      const id = Number((await db.prepare('INSERT INTO returns (order_id, user_id, reason, note) VALUES (?, ?, ?, ?)').run(o.id, ctx.user?.id ?? o.user_id ?? null, reason, note)).lastInsertRowid)
      await db.prepare('UPDATE returns SET code = ? WHERE id = ?').run(`RT${100000 + id}`, id)
      const ins = db.prepare('INSERT INTO return_items (return_id, order_item_id, qty) VALUES (?, ?, ?)')
      for (const [oiId, qty] of want) await ins.run(id, oiId, qty)
      return id
    })
    fire(notify(deps, { kind: 'return-requested', phone: o.phone, email: o.email, text: `${st.name}: درخواست مرجوعی سفارش ${o.code} ثبت شد (کد پیگیری RT${100000 + created}).` }))
    ctx.status = 201
    return out(await db.prepare(`${SEL} WHERE r.id = ?`).get(created))
  })

  r.get('/api/returns/mine', needUser, async ({ user }) => Promise.all((await db.prepare(`${SEL} WHERE r.user_id = ? OR o.user_id = ? ORDER BY r.id DESC LIMIT 100`).all(user.id, user.id)).map(out)))
  r.get('/api/returns/track', trackLimit, async ({ query }) => {
    const row = await db.prepare(`${SEL} WHERE r.code = ? AND o.phone = ?`).get(String(query.code ?? '').toUpperCase(), v.phone(query.phone))
    if (!row) throw new HttpError(404, 'درخواست مرجوعی پیدا نشد.')
    return out(row)
  })

  /* ---------- مدیر ---------- */
  // نام/تلفن مشتری فقط برای دارندگان «pii.customer» کامل برمی‌گردد؛ بقیه تلفنِ ماسک‌شده می‌بینند.
  r.get('/api/admin/returns', needAdmin, async (ctx) => {
    const st = STATUSES.includes(ctx.query.status) ? ctx.query.status : null
    const rows = await db.prepare(`${SEL} ${st ? 'WHERE r.status = ?' : ''} ORDER BY r.id DESC LIMIT 300`).all(...(st ? [st] : []))
    const full = can(ctx.user, 'pii.customer')
    return Promise.all(rows.map(async (x) => {
      const c = await db.prepare('SELECT name, phone FROM orders WHERE id = ?').get(x.order_id)
      return { ...(await out(x)), customer: { name: c.name, phone: full ? c.phone : maskPhone(c.phone) } }
    }))
  })
  r.patch('/api/admin/returns/:id', needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const b = v.obj(ctx.body)
    const cur = await db.prepare('SELECT * FROM returns WHERE id = ?').get(id)
    if (!cur) throw new HttpError(404, 'درخواست پیدا نشد.')
    const adminNote = b.adminNote === undefined ? cur.admin_note : v.optStr(b.adminNote, 'adminNote', { max: 500, label: 'یادداشت' })
    let status = cur.status
    if (b.status !== undefined && b.status !== cur.status) {
      if (!STATUSES.includes(b.status) || !NEXT[cur.status].includes(b.status)) throw new HttpError(409, 'این تغییر وضعیت مجاز نیست.', { status: `از «${cur.status}» فقط به ${NEXT[cur.status].join('، ') || 'هیچ وضعیتی'} می‌توان رفت.` })
      status = b.status
    }
    const n = (await db.prepare('UPDATE returns SET status = ?, admin_note = ?, updated_at = now() WHERE id = ? AND status = ?').run(status, adminNote, id, cur.status)).changes
    if (!n) throw new HttpError(409, 'وضعیت هم‌زمان تغییر کرد؛ صفحه را تازه کنید.')
    if (status !== cur.status) {
      const o = await db.prepare('SELECT phone, email FROM orders WHERE id = ?').get(cur.order_id)
      const st = await getSettings(db)
      fire(notify(deps, { kind: `return-${status}`, phone: o.phone, email: o.email, text: `${st.name}: درخواست مرجوعی ${cur.code} ${STATUS_FA[status]}.${adminNote && status === 'rejected' ? ` ${adminNote}` : ''}` }))
    }
    return out(await db.prepare(`${SEL} WHERE r.id = ?`).get(id))
  })
}
