import { HttpError, limiter } from '../http.js'
import { v } from '../validate.js'
import { tx, isUnique } from '../db.js'
import { getSettings } from '../settings.js'
import { notify, fire } from '../notify.js'
import { normFa, likeEsc } from '../search.js'
import { discountFor, partnerPrice } from '../pricing.js'
import { parseSpreadsheet, extractMaterialRows, SheetError } from '../spreadsheet.js'

// B2B و تاسیسات: همکاری (نصاب/پیمانکار/همکار) با قیمت ویژه، لیست متریال، درخواست قیمت، ثبت گارانتی و درخواست خدمات.
const SEGMENTS = { partner: 'همکار', installer: 'نصاب', contractor: 'پیمانکار' }
const RFQ_STATUS = ['new', 'quoted', 'closed', 'cancelled']
const SERVICE_KINDS = { install: 'نصب', repair: 'تعمیر', maintenance: 'سرویس دوره‌ای' }
const SERVICE_STATUS = ['new', 'scheduled', 'done', 'cancelled']
const WARRANTY_STATUS = ['pending', 'approved', 'rejected', 'void']
const ISO = /^\d{4}-\d{2}-\d{2}$/

const parse = (s, d) => { try { return JSON.parse(s) } catch { return d } }
const dateOnly = (d) => d.toISOString().slice(0, 10)
export function addMonths(iso, months) {
  const [y, m, d] = iso.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1 + months, 1))
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate()
  t.setUTCDate(Math.min(d, last))
  return dateOnly(t)
}
function isoDate(x, field, label) {
  const s = v.str(typeof x === 'string' ? x : '', field, { max: 10, label })
  const t = new Date(`${s}T00:00:00Z`)
  if (!ISO.test(s) || Number.isNaN(t.getTime()) || dateOnly(t) !== s) throw new HttpError(400, `${label} نامعتبر است.`, { [field]: `${label} نامعتبر است.` })
  return s
}

export function registerB2b(r, { db, config, providers, needUser, needAdmin }) {
  const deps = { db, config, providers }
  const lim = config.limits
  const partnerLimit = limiter(lim.partner, 'partner')
  const materialsLimit = limiter(lim.materials, 'materials')
  const rfqLimit = limiter(lim.rfq, 'rfq')
  const warrantyLimit = limiter(lim.warranty, 'warranty')
  const serviceLimit = limiter(lim.service, 'service')
  const trackLimit = limiter(lim.track, 'track')
  const sms = async (kind, phone, text) => { const st = await getSettings(db); fire(notify(deps, { kind, phone, text: `${st.name}: ${text}` })) }
  const nextCode = async (table, prefix, id) => { await db.prepare(`UPDATE ${table} SET code = ? WHERE id = ?`).run(`${prefix}${100000 + id}`, id); return `${prefix}${100000 + id}` }
  const contact = (ctx, b) => ({
    name: v.str(b.name || ctx.user?.name, 'name', { max: 80, label: 'نام' }),
    phone: v.phone(b.phone || ctx.user?.phone),
  })

  /* ---------- همکاری و قیمت ویژه ---------- */
  const appOut = (a) => a && ({ id: a.id, segment: a.segment, segmentText: SEGMENTS[a.segment], company: a.company, economicCode: a.economic_code, city: a.city, note: a.note, status: a.status, adminNote: a.admin_note, createdAt: a.created_at, decidedAt: a.decided_at })

  r.get('/api/partner/me', needUser, async ({ user }) => {
    const st = await getSettings(db)
    const app = await db.prepare('SELECT * FROM partner_applications WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(user.id)
    return {
      segment: user.segment, segmentText: SEGMENTS[user.segment] || null, status: user.partner_status,
      discountPercent: await discountFor(db, user),
      offers: { partner: st.discountPartner, installer: st.discountInstaller, contractor: st.discountContractor },
      application: appOut(app),
    }
  })

  r.post('/api/partner/apply', needUser, partnerLimit, async (ctx) => {
    const b = v.obj(ctx.body)
    if (!SEGMENTS[b.segment]) throw new HttpError(400, 'نوع همکاری را انتخاب کنید.', { segment: 'نوع همکاری را انتخاب کنید.' })
    if (ctx.user.partner_status === 'approved') throw new HttpError(409, 'حساب شما قبلاً به‌عنوان همکار تأیید شده است.')
    const company = v.str(b.company, 'company', { max: 120, label: 'نام شرکت / کسب‌وکار' })
    const economicCode = v.optStr(b.economicCode, 'economicCode', { max: 20, label: 'کد اقتصادی / شناسهٔ ملی' })
    const city = v.str(b.city, 'city', { max: 60, label: 'شهر' })
    const note = v.optStr(b.note, 'note', { max: 500, label: 'توضیحات' })
    try {
      await tx(db, async () => {
        await db.prepare('INSERT INTO partner_applications (user_id, segment, company, economic_code, city, note) VALUES (?, ?, ?, ?, ?, ?)').run(ctx.user.id, b.segment, company, economicCode, city, note)
        await db.prepare("UPDATE users SET partner_status = 'pending' WHERE id = ?").run(ctx.user.id)
      })
    } catch (e) { if (isUnique(e)) throw new HttpError(409, 'درخواست قبلی شما هنوز در حال بررسی است.'); throw e }
    ctx.status = 201
    return appOut(await db.prepare('SELECT * FROM partner_applications WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(ctx.user.id))
  })

  r.get('/api/admin/partners', needAdmin, async ({ query }) => {
    const st = ['pending', 'approved', 'rejected'].includes(query.status) ? query.status : null
    const rows = await db.prepare(`SELECT a.*, u.name AS user_name, u.phone AS user_phone FROM partner_applications a JOIN users u ON u.id = a.user_id ${st ? 'WHERE a.status = ?' : ''} ORDER BY a.id DESC LIMIT 300`).all(...(st ? [st] : []))
    return rows.map((a) => ({ ...appOut(a), userId: a.user_id, userName: a.user_name, userPhone: a.user_phone }))
  })
  r.patch('/api/admin/partners/:id', needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const b = v.obj(ctx.body)
    if (!['approved', 'rejected'].includes(b.status)) throw new HttpError(400, 'وضعیت نامعتبر است.', { status: 'approved یا rejected' })
    const adminNote = v.optStr(b.adminNote, 'adminNote', { max: 500, label: 'یادداشت' })
    const a = await tx(db, async () => {
      const cur = await db.prepare("UPDATE partner_applications SET status = ?, admin_note = ?, decided_at = now() WHERE id = ? AND status = 'pending' RETURNING *").get(b.status, adminNote, id)
      if (!cur) throw new HttpError(409, 'این درخواست پیدا نشد یا قبلاً بررسی شده است.')
      if (b.status === 'approved') await db.prepare("UPDATE users SET segment = ?, partner_status = 'approved' WHERE id = ?").run(cur.segment, cur.user_id)
      else await db.prepare("UPDATE users SET partner_status = 'rejected' WHERE id = ? AND partner_status = 'pending'").run(cur.user_id)
      return cur
    })
    const u = await db.prepare('SELECT phone FROM users WHERE id = ?').get(a.user_id)
    await sms(`partner-${b.status}`, u.phone, b.status === 'approved' ? `درخواست همکاری شما (${SEGMENTS[a.segment]}) تأیید شد؛ قیمت ویژه بعد از ورود فعال است.` : `درخواست همکاری شما تأیید نشد.${adminNote ? ` ${adminNote}` : ''}`)
    return appOut(a)
  })
  // لغو همکاری یک کاربر (برگشت به مشتری عادی)
  r.post('/api/admin/partners/user/:userId/revoke', needAdmin, async (ctx) => {
    const id = v.int(ctx.params.userId, 'userId', { min: 1 })
    const n = (await db.prepare("UPDATE users SET segment = 'retail', partner_status = 'none' WHERE id = ? AND role <> 'admin'").run(id)).changes
    if (!n) throw new HttpError(404, 'کاربر پیدا نشد.')
    return { ok: true }
  })

  /* ---------- لیست متریال (اکسل/CSV) → سبد ---------- */
  const MATCH_COLS = 'id, name, sku, price, in_stock, slug, image'
  async function matchRow(row, pct) {
    const sku = row.sku && row.sku.trim()
    let cands = []
    let how = 'none'
    if (sku) { cands = await db.prepare(`SELECT ${MATCH_COLS} FROM products WHERE lower(sku) = lower(?) LIMIT 3`).all(sku); if (cands.length) how = 'exact' }
    const n = normFa(row.name)
    if (!cands.length && n) {
      cands = await db.prepare(`SELECT ${MATCH_COLS} FROM products WHERE norm_fa(name) = ? LIMIT 3`).all(n)
      if (cands.length) how = 'exact'
    }
    if (!cands.length && n) {
      const toks = [...new Set(n.split(' ').filter((t) => t.length >= 2))].slice(0, 6)
      if (toks.length) {
        cands = await db.prepare(`SELECT ${MATCH_COLS} FROM products WHERE ${toks.map(() => "search_text LIKE ? ESCAPE '\\'").join(' AND ')} ORDER BY length(name) LIMIT 4`).all(...toks.map((t) => `%${likeEsc(t)}%`))
        if (cands.length) how = 'likely'
      }
    }
    const out = []
    for (const p of cands) {
      const variants = await db.prepare('SELECT id, name, price, in_stock FROM product_variants WHERE product_id = ? ORDER BY id').all(p.id)
      out.push({
        productId: p.id, name: p.name, sku: p.sku, slug: p.slug, image: p.image, inStock: !!p.in_stock,
        price: p.price, partnerPrice: partnerPrice(p.price, pct),
        variants: variants.map((x) => ({ id: x.id, name: x.name, price: x.price, partnerPrice: partnerPrice(x.price, pct), inStock: !!x.in_stock })),
      })
    }
    return { row: row.row, name: row.name, sku: row.sku, qty: row.qty, unit: row.unit, qtyValid: row.qtyValid, match: how, candidates: out }
  }

  // بدنهٔ خام فایل (xlsx یا csv) با ?filename=…؛ بدون نیاز به ورود (قیمت ویژه فقط برای کاربر تأییدشده می‌آید)
  r.post('/api/materials/parse', materialsLimit, async (ctx) => {
    let rows
    try { rows = extractMaterialRows(parseSpreadsheet(ctx.rawBody)) } catch (e) { if (e instanceof SheetError) throw new HttpError(400, e.message); throw e }
    if (!rows.length) throw new HttpError(400, 'در فایل هیچ ردیف کالایی پیدا نشد. ستون‌های «نام کالا» و «تعداد» را بررسی کنید.')
    const pct = await discountFor(db, ctx.user)
    const items = []
    for (const row of rows) items.push(await matchRow(row, pct))
    return { discountPercent: pct, total: items.length, matched: items.filter((i) => i.match !== 'none').length, items }
  })
  r.routes[r.routes.length - 1].raw = 'material'

  /* ---------- درخواست قیمت (RFQ) ---------- */
  const rfqOut = (x) => ({ id: x.id, code: x.code, name: x.name, phone: x.phone, company: x.company, project: x.project, city: x.city, details: x.details, items: parse(x.items, []), status: x.status, quoteTotal: x.quote_total == null ? null : Number(x.quote_total), quoteNote: x.quote_note, quoteValidUntil: x.quote_valid_until, createdAt: x.created_at, updatedAt: x.updated_at })

  r.post('/api/rfq', rfqLimit, async (ctx) => {
    const b = v.obj(ctx.body)
    const { name, phone } = contact(ctx, b)
    const project = v.str(b.project, 'project', { max: 120, label: 'عنوان پروژه' })
    const company = v.optStr(b.company, 'company', { max: 120, label: 'شرکت' })
    const city = v.optStr(b.city, 'city', { max: 60, label: 'شهر' })
    const details = v.optStr(b.details, 'details', { max: 2000, label: 'توضیحات' })
    if (!Array.isArray(b.items) || b.items.length < 1 || b.items.length > 300) throw new HttpError(400, 'حداقل یک قلم و حداکثر ۳۰۰ قلم وارد کنید.', { items: 'حداقل یک قلم و حداکثر ۳۰۰ قلم وارد کنید.' })
    const items = []
    for (const [i, it] of b.items.entries()) {
      const x = v.obj(it)
      const item = { name: v.str(x.name, `items.${i}.name`, { max: 200, label: 'نام کالا' }), qty: v.int(x.qty, `items.${i}.qty`, { min: 1, max: 1_000_000, label: 'تعداد' }), unit: v.optStr(x.unit, `items.${i}.unit`, { max: 20 }) }
      if (x.productId != null && x.productId !== '') {
        const pid = v.int(x.productId, `items.${i}.productId`, { min: 1 })
        const p = await db.prepare('SELECT id, sku FROM products WHERE id = ?').get(pid)
        if (p) { item.productId = p.id; item.sku = p.sku }
      }
      items.push(item)
    }
    const id = Number((await db.prepare('INSERT INTO rfqs (code, user_id, name, phone, company, project, city, details, items) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(`TMP${Date.now()}${Math.floor(Math.random() * 1e6)}`, ctx.user?.id ?? null, name, phone, company, project, city, details, JSON.stringify(items))).lastInsertRowid)
    const code = await nextCode('rfqs', 'RQ', id)
    await sms('rfq-created', phone, `درخواست قیمت پروژه «${project}» ثبت شد (کد پیگیری ${code}).`)
    ctx.status = 201
    return rfqOut(await db.prepare('SELECT * FROM rfqs WHERE id = ?').get(id))
  })
  r.get('/api/rfq/mine', needUser, async ({ user }) => (await db.prepare('SELECT * FROM rfqs WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(user.id)).map(rfqOut))
  r.get('/api/rfq/track', trackLimit, async ({ query }) => {
    const x = await db.prepare('SELECT * FROM rfqs WHERE code = ? AND phone = ?').get(String(query.code ?? '').toUpperCase(), v.phone(query.phone))
    if (!x) throw new HttpError(404, 'درخواستی با این مشخصات پیدا نشد.')
    return rfqOut(x)
  })
  r.get('/api/admin/rfqs', needAdmin, async ({ query }) => {
    const st = RFQ_STATUS.includes(query.status) ? query.status : null
    return (await db.prepare(`SELECT * FROM rfqs ${st ? 'WHERE status = ?' : ''} ORDER BY id DESC LIMIT 300`).all(...(st ? [st] : []))).map(rfqOut)
  })
  r.patch('/api/admin/rfqs/:id', needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const b = v.obj(ctx.body)
    const cur = await db.prepare('SELECT * FROM rfqs WHERE id = ?').get(id)
    if (!cur) throw new HttpError(404, 'درخواست پیدا نشد.')
    const status = b.status === undefined ? cur.status : b.status
    if (!RFQ_STATUS.includes(status)) throw new HttpError(400, 'وضعیت نامعتبر است.', { status: RFQ_STATUS.join(', ') })
    const total = b.quoteTotal === undefined ? cur.quote_total : (b.quoteTotal === null || b.quoteTotal === '' ? null : v.int(b.quoteTotal, 'quoteTotal', { min: 0, max: 100_000_000_000, label: 'مبلغ' }))
    if (status === 'quoted' && total == null) throw new HttpError(400, 'برای وضعیت «قیمت داده شد» مبلغ را وارد کنید.', { quoteTotal: 'مبلغ را وارد کنید.' })
    const note = b.quoteNote === undefined ? cur.quote_note : v.optStr(b.quoteNote, 'quoteNote', { max: 1000, label: 'توضیح' })
    const until = b.quoteValidUntil === undefined ? cur.quote_valid_until : (b.quoteValidUntil ? isoDate(b.quoteValidUntil, 'quoteValidUntil', 'تاریخ اعتبار') : null)
    await db.prepare('UPDATE rfqs SET status = ?, quote_total = ?, quote_note = ?, quote_valid_until = ?, updated_at = now() WHERE id = ?').run(status, total, note, until, id)
    if (status === 'quoted' && cur.status !== 'quoted') await sms('rfq-quoted', cur.phone, `قیمت درخواست ${cur.code} آماده شد: ${Number(total).toLocaleString('fa-IR')} تومان. جزئیات در پیگیری درخواست.`)
    return rfqOut(await db.prepare('SELECT * FROM rfqs WHERE id = ?').get(id))
  })

  /* ---------- ثبت گارانتی با شمارهٔ سریال ---------- */
  const warrOut = (w) => ({ id: w.id, code: w.code, productName: w.product_name, serial: w.serial, purchaseDate: w.purchase_date, months: w.months, expiresOn: w.expires_on, status: w.status, expired: !!w.expires_on && w.expires_on < dateOnly(new Date()) && w.status === 'approved', adminNote: w.admin_note, createdAt: w.created_at })

  r.post('/api/warranty', warrantyLimit, async (ctx) => {
    const b = v.obj(ctx.body)
    const { name, phone } = contact(ctx, b)
    const serial = v.str(String(b.serial ?? '').toUpperCase().replace(/\s+/g, ''), 'serial', { min: 4, max: 40, label: 'شمارهٔ سریال' })
    if (!/^[A-Z0-9\-_/.]+$/.test(serial)) throw new HttpError(400, 'شمارهٔ سریال فقط شامل حروف لاتین، عدد و - باشد.', { serial: 'شمارهٔ سریال نامعتبر است.' })
    const st = await getSettings(db)
    let productId = null, productName = v.optStr(b.productName, 'productName', { max: 200, label: 'نام دستگاه' })
    if (b.productId != null && b.productId !== '') {
      const p = await db.prepare('SELECT id, name FROM products WHERE id = ?').get(v.int(b.productId, 'productId', { min: 1 }))
      if (!p) throw new HttpError(400, 'محصول پیدا نشد.', { productId: 'محصول پیدا نشد.' })
      productId = p.id; productName = p.name
    }
    if (!productName) throw new HttpError(400, 'نام یا مدل دستگاه را وارد کنید.', { productName: 'نام دستگاه را وارد کنید.' })
    const productKey = productId ? `p${productId}` : normFa(productName)
    let purchaseDate = b.purchaseDate ? isoDate(b.purchaseDate, 'purchaseDate', 'تاریخ خرید') : null
    let orderId = null, status = 'pending'
    // اگر سفارش «تحویل‌شده»ی همین مشتری شامل همین کالا باشد، گارانتی خودکار تأیید می‌شود و تاریخ شروع از تحویل می‌آید
    if (b.orderCode) {
      const o = await db.prepare('SELECT * FROM orders WHERE code = ?').get(String(b.orderCode).toUpperCase())
      const mine = o && ((ctx.user && o.user_id === ctx.user.id) || o.phone === phone)
      if (!mine) throw new HttpError(404, 'سفارشی با این مشخصات پیدا نشد.', { orderCode: 'سفارش پیدا نشد.' })
      if (productId && !(await db.prepare('SELECT 1 AS x FROM order_items WHERE order_id = ? AND product_id = ?').get(o.id, productId))) throw new HttpError(400, 'این کالا در آن سفارش نیست.', { orderCode: 'این کالا در آن سفارش نیست.' })
      orderId = o.id
      if (o.status === 'delivered' && productId) { status = 'approved'; purchaseDate = dateOnly(new Date(o.delivered_at || o.created_at)) }
    }
    if (!purchaseDate) throw new HttpError(400, 'تاریخ خرید را وارد کنید.', { purchaseDate: 'تاریخ خرید را وارد کنید.' })
    const today = dateOnly(new Date())
    if (purchaseDate > today) throw new HttpError(400, 'تاریخ خرید نمی‌تواند در آینده باشد.', { purchaseDate: 'تاریخ خرید نمی‌تواند در آینده باشد.' })
    if (purchaseDate < addMonths(today, -120)) throw new HttpError(400, 'تاریخ خرید خیلی قدیمی است.', { purchaseDate: 'تاریخ خرید نامعتبر است.' })
    const months = st.warrantyMonths
    let id
    try {
      id = Number((await db.prepare('INSERT INTO warranties (code, user_id, order_id, product_id, product_name, product_key, serial, purchase_date, months, expires_on, name, phone, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(`TMP${Date.now()}${Math.floor(Math.random() * 1e6)}`, ctx.user?.id ?? null, orderId, productId, productName, productKey, serial, purchaseDate, months, addMonths(purchaseDate, months), name, phone, status)).lastInsertRowid)
    } catch (e) { if (isUnique(e)) throw new HttpError(409, 'این شمارهٔ سریال قبلاً برای همین دستگاه ثبت شده است.', { serial: 'این سریال قبلاً ثبت شده است.' }); throw e }
    const code = await nextCode('warranties', 'WR', id)
    await sms('warranty-created', phone, `گارانتی دستگاه ${productName} ثبت شد (کد ${code})${status === 'approved' ? ' و تا ' + addMonths(purchaseDate, months) + ' معتبر است' : '؛ پس از بررسی تأیید می‌شود'}.`)
    ctx.status = 201
    return warrOut(await db.prepare('SELECT * FROM warranties WHERE id = ?').get(id))
  })
  // استعلام گارانتی: فقط وضعیت و تاریخ‌ها، بدون نام و تلفن دارنده
  r.get('/api/warranty/check', trackLimit, async ({ query }) => {
    const serial = String(query.serial ?? '').toUpperCase().replace(/\s+/g, '')
    if (serial.length < 4 || serial.length > 40) throw new HttpError(400, 'شمارهٔ سریال را وارد کنید.', { serial: 'شمارهٔ سریال را وارد کنید.' })
    const rows = await db.prepare("SELECT * FROM warranties WHERE serial = ? AND status <> 'rejected' ORDER BY id DESC LIMIT 5").all(serial)
    if (!rows.length) throw new HttpError(404, 'گارانتی‌ای با این سریال ثبت نشده است.')
    return rows.map((w) => { const o = warrOut(w); return { productName: o.productName, status: o.status, purchaseDate: o.purchaseDate, expiresOn: o.expiresOn, expired: o.expired } })
  })
  r.get('/api/warranty/mine', needUser, async ({ user }) => (await db.prepare('SELECT * FROM warranties WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(user.id)).map(warrOut))
  r.get('/api/admin/warranties', needAdmin, async ({ query }) => {
    const st = WARRANTY_STATUS.includes(query.status) ? query.status : null
    return (await db.prepare(`SELECT * FROM warranties ${st ? 'WHERE status = ?' : ''} ORDER BY id DESC LIMIT 300`).all(...(st ? [st] : []))).map((w) => ({ ...warrOut(w), name: w.name, phone: w.phone }))
  })
  r.patch('/api/admin/warranties/:id', needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const b = v.obj(ctx.body)
    const cur = await db.prepare('SELECT * FROM warranties WHERE id = ?').get(id)
    if (!cur) throw new HttpError(404, 'گارانتی پیدا نشد.')
    const status = b.status === undefined ? cur.status : b.status
    if (!WARRANTY_STATUS.includes(status)) throw new HttpError(400, 'وضعیت نامعتبر است.', { status: WARRANTY_STATUS.join(', ') })
    const note = b.adminNote === undefined ? cur.admin_note : v.optStr(b.adminNote, 'adminNote', { max: 500, label: 'یادداشت' })
    try { await db.prepare('UPDATE warranties SET status = ?, admin_note = ?, updated_at = now() WHERE id = ?').run(status, note, id) } catch (e) { if (isUnique(e)) throw new HttpError(409, 'گارانتی دیگری با همین سریال فعال است.'); throw e }
    if (status !== cur.status && ['approved', 'rejected'].includes(status)) await sms(`warranty-${status}`, cur.phone, `گارانتی ${cur.code} ${status === 'approved' ? 'تأیید شد' : 'تأیید نشد'}.${status === 'rejected' && note ? ` ${note}` : ''}`)
    return warrOut(await db.prepare('SELECT * FROM warranties WHERE id = ?').get(id))
  })

  /* ---------- درخواست خدمات نصب و تعمیر ---------- */
  const svcOut = (x) => ({ id: x.id, code: x.code, kind: x.kind, kindText: SERVICE_KINDS[x.kind], name: x.name, phone: x.phone, city: x.city, address: x.address, device: x.device, description: x.description, warrantyCode: x.warranty_code, preferredDate: x.preferred_date, status: x.status, scheduledAt: x.scheduled_at, adminNote: x.admin_note, createdAt: x.created_at })

  r.post('/api/service', serviceLimit, async (ctx) => {
    const b = v.obj(ctx.body)
    const { name, phone } = contact(ctx, b)
    if (!SERVICE_KINDS[b.kind]) throw new HttpError(400, 'نوع خدمت را انتخاب کنید.', { kind: 'نوع خدمت را انتخاب کنید.' })
    const city = v.str(b.city, 'city', { max: 60, label: 'شهر' })
    const address = v.str(b.address, 'address', { max: 300, label: 'آدرس' })
    const device = v.str(b.device, 'device', { max: 200, label: 'دستگاه / مدل' })
    const description = v.optStr(b.description, 'description', { max: 1000, label: 'توضیحات' })
    const preferred = b.preferredDate ? isoDate(b.preferredDate, 'preferredDate', 'تاریخ مناسب') : ''
    let wcode = ''
    if (b.warrantyCode) {
      wcode = String(b.warrantyCode).toUpperCase().slice(0, 20)
      if (!(await db.prepare("SELECT 1 AS x FROM warranties WHERE code = ? AND status = 'approved'").get(wcode))) wcode = ''
    }
    const id = Number((await db.prepare('INSERT INTO service_requests (code, user_id, kind, name, phone, city, address, device, description, warranty_code, preferred_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(`TMP${Date.now()}${Math.floor(Math.random() * 1e6)}`, ctx.user?.id ?? null, b.kind, name, phone, city, address, device, description, wcode, preferred)).lastInsertRowid)
    const code = await nextCode('service_requests', 'SV', id)
    await sms('service-created', phone, `درخواست ${SERVICE_KINDS[b.kind]} ثبت شد (کد پیگیری ${code}). همکاران ما تماس می‌گیرند.`)
    ctx.status = 201
    return svcOut(await db.prepare('SELECT * FROM service_requests WHERE id = ?').get(id))
  })
  r.get('/api/service/mine', needUser, async ({ user }) => (await db.prepare('SELECT * FROM service_requests WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(user.id)).map(svcOut))
  r.get('/api/service/track', trackLimit, async ({ query }) => {
    const x = await db.prepare('SELECT * FROM service_requests WHERE code = ? AND phone = ?').get(String(query.code ?? '').toUpperCase(), v.phone(query.phone))
    if (!x) throw new HttpError(404, 'درخواستی با این مشخصات پیدا نشد.')
    return svcOut(x)
  })
  r.get('/api/admin/services', needAdmin, async ({ query }) => {
    const st = SERVICE_STATUS.includes(query.status) ? query.status : null
    return (await db.prepare(`SELECT * FROM service_requests ${st ? 'WHERE status = ?' : ''} ORDER BY id DESC LIMIT 300`).all(...(st ? [st] : []))).map(svcOut)
  })
  r.patch('/api/admin/services/:id', needAdmin, async (ctx) => {
    const id = v.int(ctx.params.id, 'id', { min: 1 })
    const b = v.obj(ctx.body)
    const cur = await db.prepare('SELECT * FROM service_requests WHERE id = ?').get(id)
    if (!cur) throw new HttpError(404, 'درخواست پیدا نشد.')
    const status = b.status === undefined ? cur.status : b.status
    if (!SERVICE_STATUS.includes(status)) throw new HttpError(400, 'وضعیت نامعتبر است.', { status: SERVICE_STATUS.join(', ') })
    const sched = b.scheduledAt === undefined ? cur.scheduled_at : (b.scheduledAt ? isoDate(b.scheduledAt, 'scheduledAt', 'تاریخ مراجعه') : '')
    if (status === 'scheduled' && !sched) throw new HttpError(400, 'برای «زمان‌بندی شد» تاریخ مراجعه را وارد کنید.', { scheduledAt: 'تاریخ مراجعه را وارد کنید.' })
    const note = b.adminNote === undefined ? cur.admin_note : v.optStr(b.adminNote, 'adminNote', { max: 500, label: 'یادداشت' })
    await db.prepare('UPDATE service_requests SET status = ?, scheduled_at = ?, admin_note = ?, updated_at = now() WHERE id = ?').run(status, sched, note, id)
    if (status !== cur.status && ['scheduled', 'done'].includes(status)) await sms(`service-${status}`, cur.phone, status === 'scheduled' ? `درخواست ${cur.code}: مراجعهٔ همکار ما ${sched} زمان‌بندی شد.` : `درخواست ${cur.code} انجام شد. از اعتمادتان سپاسگزاریم.`)
    return svcOut(await db.prepare('SELECT * FROM service_requests WHERE id = ?').get(id))
  })
}
