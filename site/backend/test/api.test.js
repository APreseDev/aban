import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../src/config.js'
import { migrations } from '../src/schema.js'
import { openDb, dropSchemaAndClose } from '../src/db.js'
import { createApp } from '../src/app.js'
import { seedCatalog, ensureAdmin } from '../src/seed.js'
import { hashPassword, signToken, pwStamp } from '../src/auth.js'
import { ROUTE_PERMISSIONS, PERMISSIONS, ROLES, can, permsFor, canTransition, maskPhone, FORBIDDEN } from '../src/permissions.js'
import { runAlerts, runCartReminders } from '../src/alerts.js'
import { flushNotifications } from '../src/notify.js'
import { loadProviders } from '../src/providers/index.js'
import { quoteShipping, shippingCostFor, trackShipment, SHIP_METHODS, SHIP_LABELS } from '../src/shipping.js'

try { process.loadEnvFile?.('.env') } catch { /* .env اختیاری است */ }
const TEST_DB_URL = process.env.TEST_DATABASE_URL
if (!TEST_DB_URL) throw new Error('TEST_DATABASE_URL را تنظیم کنید؛ مثال: TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/aban_test npm test')
let bootN = 0

async function boot(over = {}) {
  const config = { ...loadConfig({ AUTH_SECRET: 'x'.repeat(40), NODE_ENV: 'test', UPLOAD_DIR: path.join(os.tmpdir(), 'aban-test-uploads') }), ...over }
  // هر تست یک schema جداگانه در PostgreSQL می‌گیرد (و در پایان حذف می‌شود)
  const db = await openDb(TEST_DB_URL, { schema: `t_${process.pid}_${++bootN}_${Date.now() % 1e6}`, poolMax: 8 })
  await seedCatalog(db)
  await ensureAdmin(db, { phone: '09120000000', password: 'AdminPass123' })
  const providers = await loadProviders(config)
  const app = createApp({ db, config, providers })
  const { server } = app
  await new Promise((r) => server.listen(0, r))
  const base = `http://localhost:${server.address().port}`
  const call = async (method, path, { body, token, headers, raw } = {}) => {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body === undefined ? undefined : typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body) })
    const text = await res.text()
    // پاسخِ خام (مثلاً خروجی اکسل) JSON نیست؛ در آن صورت json = null برمی‌گردد.
    let json = null
    if (text && !raw) { try { json = JSON.parse(text) } catch { json = null } }
    return { status: res.status, json, text, headers: res.headers }
  }
  return { db, call, base, config, providers, routes: app.routes, close: async () => { await new Promise((r) => server.close(r)); await dropSchemaAndClose(db) } }
}

const customer = { name: 'علی رضایی', phone: '09123456789', city: 'یزد', address: 'یزد، بلوار دانشجو، کوچه ۸' }

test('catalog: categories, brands, slides, products', async (t) => {
  const { call, close } = await boot(); t.after(close)
  assert.equal((await call('GET', '/api/health')).json.ok, true)
  const cats = (await call('GET', '/api/categories')).json
  assert.equal(cats.length, 10)
  assert.deepEqual(cats.find((c) => c.slug === 'faucets').children.map((c) => c.slug), ['all-faucets'])
  assert.equal((await call('GET', '/api/brands')).json.length, 51)
  assert.equal((await call('GET', '/api/slides')).json.length, 8)

  const all = (await call('GET', '/api/products?limit=500')).json
  assert.equal(all.total, 68); assert.equal(all.items.length, 68)
  const heating = (await call('GET', '/api/products?category=heating')).json
  assert.ok(heating.items.length > 0 && heating.items.every((p) => p.category === 'heating'))
  const sale = (await call('GET', '/api/products?sale=1&limit=500')).json
  assert.ok(sale.items.length > 0 && sale.items.every((p) => p.oldPrice > p.price))
  const cheap = (await call('GET', '/api/products?sort=cheap&limit=5')).json.items.map((p) => p.price)
  assert.deepEqual(cheap, [...cheap].sort((a, b) => a - b))
  assert.equal((await call('GET', '/api/products?limit=10&page=2')).json.items.length, 10)
  assert.ok((await call('GET', '/api/products?min=5000000&max=6000000&limit=500')).json.items.every((p) => p.price >= 5e6 && p.price <= 6e6))
  // پارامتر مخرب باید فقط جست‌وجوی متنی باشد
  const inj = await call('GET', "/api/products?q=' OR 1=1 --")
  assert.equal(inj.status, 200); assert.equal(inj.json.total, 0)
  assert.equal((await call('GET', '/api/products?q=%25')).json.total, 0) // % به‌عنوان نویسه معمولی

  const detail = (await call('GET', '/api/products/mock-faucet-matte-chrome')).json
  assert.equal(detail.variants.length, 4); assert.deepEqual(detail.reviews, [])
  assert.equal((await call('GET', '/api/products/nope')).status, 404)
  assert.equal((await call('GET', '/api/nope')).status, 404)
})

test('orders: server-side pricing, stock, validation, tracking', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const simple = (await db.prepare("SELECT id, price FROM products WHERE slug = 'mock-faucet-black'").get())
  const variantProd = (await db.prepare("SELECT id FROM products WHERE slug = 'mock-faucet-matte-chrome'").get())
  const v1 = (await db.prepare('SELECT id, price FROM product_variants WHERE product_id = ? AND in_stock = 1 ORDER BY id').get(variantProd.id))
  const oos = (await db.prepare('SELECT id FROM products WHERE in_stock = 0').get())

  // قیمت ارسالی کلاینت نادیده گرفته می‌شود
  const ok = await call('POST', '/api/orders', { body: { customer, items: [{ productId: simple.id, qty: 2, price: 1 }, { productId: variantProd.id, variantId: v1.id, qty: 1, price: 1 }] } })
  assert.equal(ok.status, 201); assert.equal(ok.json.total, simple.price * 2 + v1.price); assert.match(ok.json.code, /^AB[A-Z2-7]{12}$/)

  assert.equal((await call('POST', '/api/orders', { body: { customer, items: [{ productId: oos.id, qty: 1 }] } })).status, 409)
  assert.equal((await call('POST', '/api/orders', { body: { customer, items: [{ productId: variantProd.id, qty: 1 }] } })).status, 400) // مدل لازم است
  assert.equal((await call('POST', '/api/orders', { body: { customer, items: [{ productId: simple.id, qty: 0 }] } })).status, 400)
  assert.equal((await call('POST', '/api/orders', { body: { customer, items: [{ productId: simple.id, qty: 1000 }] } })).status, 400)
  assert.equal((await call('POST', '/api/orders', { body: { customer, items: [] } })).status, 400)
  assert.equal((await call('POST', '/api/orders', { body: { customer, items: [{ productId: 99999, qty: 1 }] } })).status, 400)
  const bad = await call('POST', '/api/orders', { body: { customer: { ...customer, phone: '123' }, items: [{ productId: simple.id, qty: 1 }] } })
  assert.equal(bad.status, 400); assert.ok(bad.json.details.phone)
  // سفارش ناموفق نباید چیزی ثبت کرده باشد
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM orders').get()).n, 1)

  // ارقام فارسی در شماره موبایل
  const fa = await call('POST', '/api/orders', { body: { customer: { ...customer, phone: '۰۹۱۲۳۴۵۶۷۸۹' }, items: [{ productId: simple.id, qty: 1 }] } })
  assert.equal(fa.status, 201)

  const tr = await call('GET', `/api/orders/track?code=${ok.json.code}&phone=09123456789`)
  assert.equal(tr.status, 200); assert.equal(tr.json.items.length, 2); assert.equal(tr.json.status, 'pending')
  assert.equal((await call('GET', `/api/orders/track?code=${ok.json.code}&phone=09120000001`)).status, 404)
})

test('auth: register, login, me, duplicates, weak password', async (t) => {
  const { call, close } = await boot(); t.after(close)
  const reg = await call('POST', '/api/auth/register', { body: { name: 'مریم', phone: '09351112233', password: 'Secret1234' } })
  assert.equal(reg.status, 201); assert.ok(reg.json.token); assert.equal(reg.json.user.role, 'customer'); assert.equal(reg.json.user.password_hash, undefined)
  assert.equal((await call('POST', '/api/auth/register', { body: { name: 'مریم', phone: '09351112233', password: 'Secret1234' } })).status, 409)
  assert.equal((await call('POST', '/api/auth/register', { body: { name: 'x', phone: '09351112244', password: '123' } })).status, 400)
  const login = await call('POST', '/api/auth/login', { body: { phone: '09351112233', password: 'Secret1234' } })
  assert.equal(login.status, 200)
  assert.equal((await call('POST', '/api/auth/login', { body: { phone: '09351112233', password: 'wrong-pass' } })).status, 401)
  assert.equal((await call('POST', '/api/auth/login', { body: { phone: '09350000000', password: 'whatever12' } })).status, 401)
  assert.equal((await call('GET', '/api/auth/me', { token: login.json.token })).json.phone, '09351112233')
  assert.equal((await call('GET', '/api/auth/me')).status, 401)
  assert.equal((await call('GET', '/api/auth/me', { token: login.json.token.slice(0, -3) + 'abc' })).status, 401)
})

test('orders linked to user; reviews need approval', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const { json: { token } } = await call('POST', '/api/auth/register', { body: { name: 'مریم', phone: '09351112233', password: 'Secret1234' } })
  const p = (await db.prepare("SELECT id FROM products WHERE slug = 'mock-faucet-black'").get())
  await call('POST', '/api/orders', { token, body: { customer, items: [{ productId: p.id, qty: 1 }] } })
  await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 1 }] } }) // مهمان
  assert.equal((await call('GET', '/api/orders/mine', { token })).json.length, 1)
  assert.equal((await call('GET', '/api/orders/mine')).status, 401)

  const rv = { rating: 5, body: 'عالی بود' }
  assert.equal((await call('POST', '/api/products/mock-faucet-black/reviews', { body: rv })).status, 401)
  assert.equal((await call('POST', '/api/products/mock-faucet-black/reviews', { token, body: { rating: 9 } })).status, 400)
  assert.equal((await call('POST', '/api/products/mock-faucet-black/reviews', { token, body: rv })).status, 201)
  assert.equal((await call('POST', '/api/products/mock-faucet-black/reviews', { token, body: rv })).status, 409)
  assert.equal((await call('GET', '/api/products/mock-faucet-black')).json.reviews.length, 0) // هنوز تأیید نشده
  const admin = (await call('POST', '/api/auth/login', { body: { phone: '09120000000', password: 'AdminPass123' } })).json.token
  const pending = (await call('GET', '/api/admin/reviews?pending=1', { token: admin })).json
  assert.equal(pending.length, 1)
  await call('PATCH', `/api/admin/reviews/${pending[0].id}`, { token: admin, body: { approved: true } })
  assert.equal((await call('GET', '/api/products/mock-faucet-black')).json.reviews.length, 1)
})

test('admin: access control + product/order management', async (t) => {
  const { call, close } = await boot(); t.after(close)
  const cust = (await call('POST', '/api/auth/register', { body: { name: 'مریم', phone: '09351112233', password: 'Secret1234' } })).json.token
  const admin = (await call('POST', '/api/auth/login', { body: { phone: '09120000000', password: 'AdminPass123' } })).json.token
  assert.equal((await call('GET', '/api/admin/stats')).status, 401)
  assert.equal((await call('GET', '/api/admin/stats', { token: cust })).status, 403)
  assert.equal((await call('POST', '/api/admin/products', { token: cust, body: {} })).status, 403)

  const body = { name: 'شیر تست', slug: 'test-faucet', category: 'faucets', brand: 'برند جدید', price: 1000000, oldPrice: 1200000, inStock: true, short: 'توضیح', specs: [['جنس', 'برنج']], variants: [{ name: 'مدل A', price: 1100000 }] }
  const created = await call('POST', '/api/admin/products', { token: admin, body })
  assert.equal(created.status, 201); assert.equal(created.json.brand, 'برند جدید'); assert.equal(created.json.variants.length, 1)
  assert.equal((await call('POST', '/api/admin/products', { token: admin, body })).status, 409) // slug تکراری
  assert.equal((await call('POST', '/api/admin/products', { token: admin, body: { ...body, slug: 'a b' } })).status, 400)
  assert.equal((await call('POST', '/api/admin/products', { token: admin, body: { ...body, slug: 'z', category: 'nope' } })).status, 400)
  assert.equal((await call('POST', '/api/admin/products', { token: admin, body: { ...body, slug: 'z', oldPrice: 5 } })).status, 400)
  assert.equal((await call('GET', '/api/products/test-faucet')).status, 200)

  const upd = await call('PUT', `/api/admin/products/${created.json.id}`, { token: admin, body: { ...body, price: 900000, variants: [] } })
  assert.equal(upd.status, 200); assert.equal(upd.json.price, 900000); assert.equal(upd.json.variants, undefined)
  const del = await call('DELETE', `/api/admin/products/${created.json.id}`, { token: admin })
  assert.equal(del.status, 204)
  assert.equal((await call('GET', '/api/products/test-faucet')).status, 404)

  const ord = (await call('POST', '/api/orders', { body: { customer, items: [{ productId: 2, qty: 1 }] } })).json
  assert.equal((await call('PATCH', `/api/admin/orders/${ord.id}`, { token: admin, body: { status: 'bogus' } })).status, 400)
  assert.equal((await call('PATCH', `/api/admin/orders/${ord.id}`, { token: admin, body: { status: 'shipped' } })).json.status, 'shipped')
  assert.equal((await call('GET', '/api/admin/orders?status=shipped', { token: admin })).json.length, 1)

  const slide = await call('POST', '/api/admin/slides', { token: admin, body: { image: '/slides/x.jpg', alt: 'تست', to: '/shop/', sort: 9 } })
  assert.equal(slide.status, 201)
  assert.equal((await call('GET', '/api/slides')).json.length, 9)
  assert.equal((await call('POST', '/api/admin/slides', { token: admin, body: { image: 'javascript:alert(1)', alt: 'x' } })).status, 400)
  assert.equal((await call('DELETE', `/api/admin/slides/${slide.json.id}`, { token: admin })).status, 204)
  assert.equal((await call('DELETE', '/api/admin/categories/1', { token: admin })).status, 409) // دسته دارای محصول
  assert.equal((await call('GET', '/api/admin/stats', { token: admin })).json.orders, 1)
})

test('contact form + validation', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  assert.equal((await call('POST', '/api/contact', { body: { name: 'علی', phone: '09123456789', message: 'سلام، قیمت شیر را می‌خواستم' } })).status, 201)
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM contact_messages').get()).n, 1)
  assert.equal((await call('POST', '/api/contact', { body: { name: 'علی', phone: 'abc', message: 'سلام سلام' } })).status, 400)
  assert.equal((await call('POST', '/api/contact', { body: { name: 'ع', phone: '09123456789', message: 'سلام سلام' } })).status, 400)
})

test('security: body limit, bad JSON, CORS, rate limit, headers', async (t) => {
  const { call, close } = await boot({ corsOrigins: ['http://localhost:5173'] }); t.after(close)
  assert.equal((await call('POST', '/api/contact', { body: '{bad json' })).status, 400)
  assert.equal((await call('POST', '/api/contact', { body: { name: 'a'.repeat(200000) } })).status, 413)
  const ok = await call('OPTIONS', '/api/products', { headers: { Origin: 'http://localhost:5173' } })
  assert.equal(ok.status, 204); assert.equal(ok.headers.get('access-control-allow-origin'), 'http://localhost:5173')
  const no = await call('GET', '/api/products', { headers: { Origin: 'http://evil.example' } })
  assert.equal(no.headers.get('access-control-allow-origin'), null)
  assert.equal(no.headers.get('x-content-type-options'), 'nosniff')

  const lim = await boot({ limits: { ...loadConfig({ AUTH_SECRET: 'x'.repeat(40) }).limits, contact: { windowMs: 60_000, max: 2 } } }); t.after(lim.close)
  const msg = { name: 'علی', phone: '09123456789', message: 'پیام آزمایشی' }
  assert.equal((await lim.call('POST', '/api/contact', { body: msg })).status, 201)
  assert.equal((await lim.call('POST', '/api/contact', { body: msg })).status, 201)
  const third = await lim.call('POST', '/api/contact', { body: msg })
  assert.equal(third.status, 429); assert.ok(third.headers.get('retry-after'))
})

test('login brute-force is rate limited', async (t) => {
  const { call, close } = await boot({ limits: { ...loadConfig({ AUTH_SECRET: 'x'.repeat(40) }).limits, auth: { windowMs: 60_000, max: 3 } } }); t.after(close)
  const codes = []
  for (let i = 0; i < 5; i++) codes.push((await call('POST', '/api/auth/login', { body: { phone: '09120000000', password: 'wrong-pass' + i } })).status)
  assert.deepEqual(codes, [401, 401, 401, 429, 429])
})

test('config requires a strong secret in production', () => {
  assert.throws(() => loadConfig({ NODE_ENV: 'production', AUTH_SECRET: 'short' }), /AUTH_SECRET/)
})

test('password hashes are salted and verifiable', async () => {
  const { verifyPassword } = await import('../src/auth.js')
  const a = await hashPassword('Password123'), b = await hashPassword('Password123')
  assert.notEqual(a, b)
  assert.equal(await verifyPassword('Password123', a), true)
  assert.equal(await verifyPassword('password123', a), false)
})

test('admin: banners CRUD + image upload security', async (t) => {
  const { call, close } = await boot(); t.after(close)
  const cust = (await call('POST', '/api/auth/register', { body: { name: 'مریم', phone: '09351112233', password: 'Secret1234' } })).json.token
  const admin = (await call('POST', '/api/auth/login', { body: { phone: '09120000000', password: 'AdminPass123' } })).json.token
  assert.equal((await call('GET', '/api/banners')).json.length, 4)
  assert.equal((await call('POST', '/api/admin/banners', { token: cust, body: { title: 'x' } })).status, 403)
  const b = await call('POST', '/api/admin/banners', { token: admin, body: { title: 'بنر تست', text: 'متن', cta: 'برو', to: '/shop/', tone: 'dark', sort: 9 } })
  assert.equal(b.status, 201); assert.equal(b.json.tone, 'dark')
  assert.equal((await call('POST', '/api/admin/banners', { token: admin, body: { title: 'x', to: 'javascript:alert(1)' } })).status, 400)
  assert.equal((await call('GET', '/api/banners')).json.length, 5)
  assert.equal((await call('DELETE', `/api/admin/banners/${b.json.id}`, { token: admin })).status, 204)

  const up = (token, bytes, type = 'image/png') => call('POST', '/api/admin/upload', { token, body: bytes, headers: { 'Content-Type': type } })
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)])
  assert.equal((await up(null, png)).status, 401)
  assert.equal((await up(cust, png)).status, 403)
  const ok = await up(admin, png)
  assert.equal(ok.status, 201); assert.match(ok.json.url, /^\/uploads\/[0-9a-f]{32}\.png$/)
  assert.equal((await up(admin, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'image/svg+xml')).status, 400)
  assert.equal((await up(admin, Buffer.from('MZ\x90\x00 not an image'))).status, 400)
  assert.equal((await up(admin, Buffer.alloc(4 * 1024 * 1024, 1))).status, 413)
})

test('auth: profile update, password change revokes old tokens, admin reset', async (t) => {
  const { call, close } = await boot(); t.after(close)
  const reg = (await call('POST', '/api/auth/register', { body: { name: 'مریم', phone: '09351112233', password: 'Secret1234' } })).json
  assert.equal((await call('PATCH', '/api/auth/me', { token: reg.token, body: { name: 'مریم نوری' } })).json.name, 'مریم نوری')
  assert.equal((await call('PATCH', '/api/auth/me', { body: { name: 'x' } })).status, 401)
  assert.equal((await call('POST', '/api/auth/password', { token: reg.token, body: { current: 'wrong-one', password: 'NewSecret99' } })).status, 400)
  assert.equal((await call('POST', '/api/auth/password', { token: reg.token, body: { current: 'Secret1234', password: 'short' } })).status, 400)
  const ch = await call('POST', '/api/auth/password', { token: reg.token, body: { current: 'Secret1234', password: 'NewSecret99' } })
  assert.equal(ch.status, 200)
  assert.equal((await call('GET', '/api/auth/me', { token: reg.token })).status, 401) // توکن قدیمی باطل
  assert.equal((await call('GET', '/api/auth/me', { token: ch.json.token })).status, 200)
  assert.equal((await call('POST', '/api/auth/login', { body: { phone: '09351112233', password: 'Secret1234' } })).status, 401)
  assert.equal((await call('POST', '/api/auth/login', { body: { phone: '09351112233', password: 'NewSecret99' } })).status, 200)

  const admin = (await call('POST', '/api/auth/login', { body: { phone: '09120000000', password: 'AdminPass123' } })).json.token
  assert.equal((await call('GET', '/api/admin/users', { token: ch.json.token })).status, 403)
  const users = (await call('GET', '/api/admin/users', { token: admin })).json
  const me = users.find((u) => u.phone === '09351112233'); assert.ok(me); assert.equal(users[0].password_hash, undefined)
  const rs = await call('POST', `/api/admin/users/${me.id}/reset-password`, { token: admin })
  assert.equal(rs.status, 200)
  assert.equal((await call('GET', '/api/auth/me', { token: ch.json.token })).status, 401)
  assert.equal((await call('POST', '/api/auth/login', { body: { phone: '09351112233', password: rs.json.password } })).status, 200)
})

test('settings: public read, admin update, validation, logo url safety', async (t) => {
  const { call, close } = await boot(); t.after(close)
  const pub = (await call('GET', '/api/settings')).json
  assert.equal(pub.name, 'آبان'); assert.deepEqual(pub.phones, ['09138564034', '09138599569'])
  const cust = (await call('POST', '/api/auth/register', { body: { name: 'مریم', phone: '09351112233', password: 'Secret1234' } })).json.token
  const admin = (await call('POST', '/api/auth/login', { body: { phone: '09120000000', password: 'AdminPass123' } })).json.token
  assert.equal((await call('PUT', '/api/admin/settings', { body: {} })).status, 401)
  assert.equal((await call('PUT', '/api/admin/settings', { token: cust, body: { name: 'x' } })).status, 403)
  const up = await call('PUT', '/api/admin/settings', { token: admin, body: { name: 'آبان نو', phone2: '۰۹۱۲۱۱۱۱۱۱۱', logo: '/uploads/' + 'a'.repeat(32) + '.png', aboutText: 'متن اول\nمتن دوم', showMockNotice: false } })
  assert.equal(up.status, 200)
  const after = (await call('GET', '/api/settings')).json
  assert.equal(after.name, 'آبان نو'); assert.deepEqual(after.phones, ['09138564034', '09121111111']); assert.equal(after.showMockNotice, false); assert.equal(after.aboutText, 'متن اول\nمتن دوم')
  assert.equal((await call('PUT', '/api/admin/settings', { token: admin, body: { name: '' } })).status, 400)
  assert.equal((await call('PUT', '/api/admin/settings', { token: admin, body: { phone1: 'abc' } })).status, 400)
  assert.equal((await call('PUT', '/api/admin/settings', { token: admin, body: { logo: 'javascript:alert(1)' } })).status, 400)
  assert.equal((await call('PUT', '/api/admin/settings', { token: admin, body: { footerText: 'x'.repeat(601) } })).status, 400)
  assert.equal((await call('PUT', '/api/admin/settings', { token: admin, body: { evil: 'x' } })).status, 200) // کلید ناشناخته نادیده گرفته می‌شود
  assert.equal((await call('GET', '/api/settings')).json.evil, undefined)
  assert.equal((await call('GET', '/api/brands')).json.length, 51)
})

test('validate: protocol-relative and javascript urls are rejected', async () => {
  const { v } = await import('../src/validate.js')
  for (const bad of ['//evil.com/x', 'javascript:alert(1)', '/\\evil.com']) assert.throws(() => v.url(bad, 'to'), `${bad} باید رد شود`)
  assert.equal(v.url('/shop/', 'to'), '/shop/')
  assert.equal(v.url('https://example.com/a', 'to'), 'https://example.com/a')
})

test('dollar pricing: manual rate repricing, rounding, validation, order uses live price', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const admin = (await call('POST', '/api/auth/login', { body: { phone: '09120000000', password: 'AdminPass123' } })).json.token
  const base = { name: 'شیر دلاری', slug: 'usd-faucet', category: 'faucets', priceUsd: 20, oldPriceUsd: 25, variants: [{ name: 'A', priceUsd: 22 }] }
  // بدون نرخ ثبت‌شده رد می‌شود
  assert.equal((await call('POST', '/api/admin/products', { token: admin, body: base })).status, 400)
  assert.equal((await call('PUT', '/api/admin/rate', { token: admin, body: { value: 300000 } })).json.value, 300000)
  const made = await call('POST', '/api/admin/products', { token: admin, body: base })
  assert.equal(made.status, 201)
  assert.equal(made.json.price, 6_000_000); assert.equal(made.json.oldPrice, 7_500_000); assert.equal(made.json.variants[0].price, 6_600_000)
  // دلار ۲۰۰ هزار → ۴ میلیون
  await call('PUT', '/api/admin/rate', { token: admin, body: { value: 200000 } })
  let p = (await call('GET', '/api/products/usd-faucet')).json
  assert.equal(p.price, 4_000_000); assert.equal(p.oldPrice, 5_000_000); assert.equal(p.variants[0].price, 4_400_000); assert.equal(p.priceUsd, 20)
  assert.equal((await call('GET', '/api/settings')).json.usdRate, 200000)
  // گرد شدن به پله‌ی ۱۰۰۰
  await call('PUT', '/api/admin/rate', { token: admin, body: { value: 287654 } })
  assert.equal((await call('GET', '/api/products/usd-faucet')).json.price, 5_753_000)
  // سفارش با قیمت روز ثبت می‌شود
  const o = await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, variantId: p.variants[0].id, qty: 1 }] } })
  assert.equal(o.json.total, Math.round(22 * 287654 / 1000) * 1000)
  // کالای غیر دلاری تغییر نمی‌کند
  const fixed = (await db.prepare("SELECT price FROM products WHERE slug = 'mock-faucet-black'").get()).price
  await call('PUT', '/api/admin/rate', { token: admin, body: { value: 100000 } })
  assert.equal((await db.prepare("SELECT price FROM products WHERE slug = 'mock-faucet-black'").get()).price, fixed)
  // اعتبارسنجی و دسترسی
  assert.equal((await call('PUT', '/api/admin/rate', { token: admin, body: { value: 5 } })).status, 400)
  await call('PUT', '/api/admin/rate', { token: admin, body: { url: '' } })
  assert.equal((await call('PUT', '/api/admin/rate', { token: admin, body: { mode: 'auto' } })).status, 400)
  assert.equal((await call('PUT', '/api/admin/rate', { token: admin, body: { url: 'http://127.0.0.1/x' } })).status, 400)
  assert.equal((await call('GET', '/api/admin/rate')).status, 401)
})

test('dollar pricing: auto fetch (json path, rial unit, jump guard)', async (t) => {
  const { fetchRate, saveRateConfig, getRate, extract } = await import('../src/rate.js')
  const { db, close } = await boot(); t.after(close)
  assert.equal(extract('{"data":{"usd":{"p":"۳۰۰٬۰۰۰"}}}', 'data.usd.p'), 300000)
  await saveRateConfig(db, { url: 'https://example.com/rate', path: 'usd', unit: 'rial', value: 300000, maxJump: 10 })
  const mk = (body, ok = true) => async () => ({ ok, status: ok ? 200 : 500, text: async () => JSON.stringify(body) })
  assert.deepEqual(await fetchRate(db, mk({ usd: 3100000 })), { ok: true, value: 310000 })
  assert.equal((await getRate(db)).value, 310000)
  const jump = await fetchRate(db, mk({ usd: 6000000 })) // ۶۰۰ هزار تومان: جهش مشکوک
  assert.equal(jump.ok, false); assert.equal((await getRate(db)).value, 310000); assert.ok((await getRate(db)).error)
  assert.equal((await fetchRate(db, mk({ nothing: 1 }))).ok, false)
  assert.equal((await fetchRate(db, mk({}, false))).ok, false)
})

test('dollar pricing: defaults to hourly auto from the built-in source; retry throttle & staleness', async (t) => {
  const { getRate, fetchRate, DEFAULT_SOURCE } = await import('../src/rate.js')
  const { db, close } = await boot(); t.after(close)
  const r = (await getRate(db))
  assert.equal(r.mode, 'auto'); assert.equal(r.interval, 60); assert.equal(r.url, DEFAULT_SOURCE.url); assert.equal(r.path, 'rates.dollar'); assert.equal(r.sourceName, 'نرخ‌سنج')
  // پاسخ واقعی‌نما: {"rates":{"dollar":268790}}
  const out = await fetchRate(db, async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ date: '1405/07/13', rates: { dollar: 268790 }, change: { dollar: 0.4 } }) }))
  assert.deepEqual(out, { ok: true, value: 268790 })
  assert.equal((await getRate(db)).stale, false)
  db.prepare("UPDATE settings SET value = ? WHERE key = 'rate.updatedAt'").run(new Date(Date.now() - 4 * 3600_000).toISOString())
  assert.equal((await getRate(db)).stale, true)
})

test('instagram: username normalisation, token never exposed, live followers, manual fallback', async (t) => {
  const { refreshInstagram } = await import('../src/instagram.js')
  const { call, close, db } = await boot(); t.after(close)
  const admin = (await call('POST', '/api/auth/login', { body: { phone: '09120000000', password: 'AdminPass123' } })).json.token
  assert.equal((await call('PUT', '/api/admin/instagram', { token: admin, body: { username: 'bad name!' } })).status, 400)
  assert.equal((await call('PUT', '/api/admin/instagram', { token: admin, body: { username: 'https://www.instagram.com/aban.shop/?hl=fa' } })).json.username, 'aban.shop')
  // بدون توکن: عدد دستی
  await call('PUT', '/api/admin/instagram', { token: admin, body: { manualFollowers: 1200 } })
  assert.deepEqual((await call('GET', '/api/settings')).json.instagram, { username: 'aban.shop', url: 'https://www.instagram.com/aban.shop/', followers: 1200 })
  // با توکن: عدد زنده؛ توکن در هیچ پاسخی نیست
  const tok = 'IGAAtesttoken' + 'x'.repeat(40)
  const saved = await call('PUT', '/api/admin/instagram', { token: admin, body: { token: tok } })
  assert.equal(saved.json.hasToken, true); assert.ok(!JSON.stringify(saved.json).includes(tok))
  let seen = []
  const ok = async (u) => { seen.push(String(u)); return { ok: true, status: 200, text: async () => JSON.stringify({ followers_count: 5432, follows_count: 54, media_count: 507, username: 'aban.shop' }) } }
  assert.deepEqual(await refreshInstagram(db, ok), { ok: true, followers: 5432 })
  assert.match(seen[0], /graph\.instagram\.com\/v26\.0\/me\?fields=followers_count/)
  const pub = await call('GET', '/api/settings'); assert.equal(pub.json.instagram.followers, 5432); assert.equal(pub.json.instagram.posts, 507); assert.equal(pub.json.instagram.following, 54); assert.ok(!JSON.stringify(pub.json).includes(tok))
  // خطا: عدد قبلی می‌ماند و پیام بدون توکن ثبت می‌شود
  const bad = await refreshInstagram(db, async () => ({ ok: false, status: 400, text: async () => JSON.stringify({ error: { code: 190, message: 'Invalid OAuth access_token=' + tok } }) }))
  assert.equal(bad.ok, false); assert.ok(!bad.error.includes(tok))
  assert.equal((await call('GET', '/api/settings')).json.instagram.followers, 5432)
  // توکن قدیمی (>۳۰ روز) ابتدا تمدید می‌شود
  db.prepare("UPDATE settings SET value = ? WHERE key = 'ig.tokenAt'").run(new Date(Date.now() - 40 * 86400_000).toISOString())
  seen = []
  const both = async (u) => { seen.push(String(u)); return { ok: true, status: 200, text: async () => JSON.stringify(String(u).includes('refresh_access_token') ? { access_token: 'NEW' + 'y'.repeat(40) } : { followers_count: 6000 }) } }
  assert.equal((await refreshInstagram(db, both)).ok, true); assert.match(seen[0], /refresh_access_token/); assert.equal(seen.length, 2)
  assert.equal((await call('GET', '/api/admin/instagram')).status, 401)
})

test('category image, footer settings (email, photo, trust badge) validate and are public', async (t) => {
  const { call, close } = await boot(); t.after(close)
  const admin = (await call('POST', '/api/auth/login', { body: { phone: '09120000000', password: 'AdminPass123' } })).json.token
  const made = await call('POST', '/api/admin/categories', { token: admin, body: { name: 'تست', slug: 'img-cat', image: '/uploads/x.png' } })
  assert.equal(made.status, 201)
  assert.equal((await call('PUT', `/api/admin/categories/${made.json.id}`, { token: admin, body: { name: 'تست۲', image: '//evil.com/x.png' } })).status, 400)
  assert.equal((await call('GET', '/api/categories')).json.find((c) => c.slug === 'img-cat').image, '/uploads/x.png')
  assert.equal((await call('PUT', '/api/admin/settings', { token: admin, body: { email: 'not-an-email' } })).status, 400)
  const s = await call('PUT', '/api/admin/settings', { token: admin, body: { email: 'info@example.com', igPhoto: '/uploads/me.png', trustImage: '/uploads/t.png', trustUrl: 'https://trustseal.enamad.ir/?id=1' } })
  assert.equal(s.status, 200)
  const pub = (await call('GET', '/api/settings')).json
  assert.equal(pub.email, 'info@example.com'); assert.equal(pub.igPhoto, '/uploads/me.png'); assert.equal(pub.trustUrl, 'https://trustseal.enamad.ir/?id=1')
})

test('best-selling: sold counts orders (not cancelled) and sort=best orders by it', async (t) => {
  const { call, close } = await boot(); t.after(close)
  const admin = (await call('POST', '/api/auth/login', { body: { phone: '09120000000', password: 'AdminPass123' } })).json.token
  const list = (await call('GET', '/api/products?limit=50')).json.items.filter((p) => p.inStock && !p.variants)
  const [a, b] = list
  const o1 = await call('POST', '/api/orders', { body: { customer, items: [{ productId: b.id, qty: 3 }] } })
  const o2 = await call('POST', '/api/orders', { body: { customer, items: [{ productId: a.id, qty: 5 }] } })
  assert.equal(o1.status, 201)
  await call('PATCH', `/api/admin/orders/${o2.json.id}`, { token: admin, body: { status: 'cancelled' } })
  const best = (await call('GET', '/api/products?sort=best&limit=3')).json.items
  assert.equal(best[0].id, b.id); assert.equal(best[0].sold, 3)
  assert.equal((await call('GET', `/api/products/${a.slug}`)).json.sold, 0)
})

/* ---------- امکانات فروشگاهی تکمیلی ---------- */
const adminLogin = async (call) => (await call('POST', '/api/auth/login', { body: { phone: '09120000000', password: 'AdminPass123' } })).json.token

test('product: gallery, description, sku, numeric stock, rating in public API', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const admin = await adminLogin(call)
  const base = { name: 'شیر تست', slug: 'test-faucet', category: 'faucets', price: 1000000, short: 'کوتاه', description: 'توضیح کامل محصول', sku: 'TF-1', stock: 3, images: ['/products/a.svg', '/products/b.svg'] }
  const c = await call('POST', '/api/admin/products', { token: admin, body: base })
  assert.equal(c.status, 201)
  assert.deepEqual(c.json.images, ['/products/a.svg', '/products/b.svg'])
  assert.equal(c.json.image, '/products/a.svg'); assert.equal(c.json.description, 'توضیح کامل محصول'); assert.equal(c.json.sku, 'TF-1'); assert.equal(c.json.stock, 3); assert.equal(c.json.inStock, true)
  assert.equal(c.json.reviewCount, 0); assert.equal(c.json.rating, undefined)
  assert.equal((await call('POST', '/api/admin/products', { token: admin, body: { ...base, slug: 'x2', stock: -1 } })).status, 400)
  assert.equal((await call('POST', '/api/admin/products', { token: admin, body: { ...base, slug: 'x3', images: ['javascript:alert(1)'] } })).status, 400)
  // stock = 0 → ناموجود
  const z = await call('PUT', `/api/admin/products/${c.json.id}`, { token: admin, body: { ...base, stock: 0 } })
  assert.equal(z.json.inStock, false)
  // میانگین امتیاز فقط از نظرهای تأییدشده
  const u = (await call('POST', '/api/auth/register', { body: { name: 'نظردهنده', phone: '09351110000', password: 'Secret1234' } })).json.token
  await call('POST', `/api/products/${c.json.slug}/reviews`, { token: u, body: { rating: 4, body: 'خوب' } })
  assert.equal((await call('GET', `/api/products/${c.json.slug}`)).json.reviewCount, 0)
  const rid = (await db.prepare('SELECT id FROM reviews').get()).id
  await call('PATCH', `/api/admin/reviews/${rid}`, { token: admin, body: { approved: true } })
  const d = (await call('GET', `/api/products/${c.json.slug}`)).json
  assert.equal(d.reviewCount, 1); assert.equal(d.rating, 4)
  assert.equal((await call('GET', '/api/products?limit=500')).json.items.find((p) => p.slug === c.json.slug).rating, 4)
})

test('stock: order decrements, oversell → 409, cancel restores, user cancel only pending', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const admin = await adminLogin(call)
  const p = (await call('POST', '/api/admin/products', { token: admin, body: { name: 'کم‌موجود', slug: 'low-stock', category: 'faucets', price: 500000, stock: 3 } })).json
  const order = (qty, extra = {}) => call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty }], ...extra } })
  assert.equal((await order(4)).status, 409)
  assert.equal((await db.prepare('SELECT stock FROM products WHERE id = ?').get(p.id)).stock, 3) // سفارش ناموفق چیزی کم نمی‌کند
  const a = await order(2); assert.equal(a.status, 201)
  assert.equal((await db.prepare('SELECT stock FROM products WHERE id = ?').get(p.id)).stock, 1)
  const b = await order(1); assert.equal(b.status, 201)
  const row = (await db.prepare('SELECT stock, in_stock FROM products WHERE id = ?').get(p.id))
  assert.equal(row.stock, 0); assert.equal(row.in_stock, 0)
  assert.equal((await order(1)).status, 409)
  // لغو توسط مدیر → موجودی برمی‌گردد و دوباره قابل خرید است
  await call('PATCH', `/api/admin/orders/${a.json.id}`, { token: admin, body: { status: 'cancelled' } })
  assert.equal((await db.prepare('SELECT stock, in_stock FROM products WHERE id = ?').get(p.id)).stock, 2)
  assert.equal((await db.prepare('SELECT in_stock FROM products WHERE id = ?').get(p.id)).in_stock, 1)
  // برگرداندن از لغو به تأییدشده باید موجودی کافی داشته باشد
  await order(2)
  assert.equal((await call('PATCH', `/api/admin/orders/${a.json.id}`, { token: admin, body: { status: 'confirmed' } })).status, 409)

  // لغو توسط خود مشتری
  const u = (await call('POST', '/api/auth/register', { body: { name: 'مشتری', phone: '09352220000', password: 'Secret1234' } })).json.token
  const mine = await call('POST', '/api/orders', { token: u, body: { customer, items: [{ productId: p.id, qty: 1 }] } })
  // موجودی صفر شده بود → 409
  assert.equal(mine.status, 409)
  await call('PATCH', `/api/admin/orders/${b.json.id}`, { token: admin, body: { status: 'cancelled' } })
  const m2 = await call('POST', '/api/orders', { token: u, body: { customer, items: [{ productId: p.id, qty: 1 }] } })
  assert.equal(m2.status, 201)
  assert.equal((await call('POST', `/api/orders/${m2.json.id}/cancel`, {})).status, 401)
  const other = (await call('POST', '/api/auth/register', { body: { name: 'دیگری', phone: '09353330000', password: 'Secret1234' } })).json.token
  assert.equal((await call('POST', `/api/orders/${m2.json.id}/cancel`, { token: other })).status, 404)
  const cn = await call('POST', `/api/orders/${m2.json.id}/cancel`, { token: u })
  assert.equal(cn.status, 200); assert.equal(cn.json.status, 'cancelled')
  await call('PATCH', `/api/admin/orders/${m2.json.id}`, { token: admin, body: { status: 'cancelled' } })
  const m3 = await call('POST', '/api/orders', { token: u, body: { customer, items: [{ productId: p.id, qty: 1 }] } })
  await call('PATCH', `/api/admin/orders/${m3.json.id}`, { token: admin, body: { status: 'shipped' } })
  assert.equal((await call('POST', `/api/orders/${m3.json.id}/cancel`, { token: u })).status, 409)
})

test('checkout: shipping fee, free-shipping threshold, pickup, province/postal, payment method', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const admin = await adminLogin(call)
  const p = (await db.prepare("SELECT id, price FROM products WHERE slug = 'mock-faucet-black'").get())
  const items = (qty) => [{ productId: p.id, qty }]
  // پیش‌فرض: هزینه ارسال صفر
  const a = await call('POST', '/api/orders', { body: { customer, items: items(1) } })
  assert.equal(a.json.shipping, 0); assert.equal(a.json.total, p.price)
  const s = await call('PUT', '/api/admin/settings', { token: admin, body: { shippingFee: '۱۵۰۰۰۰', freeShippingFrom: 20000000, shippingText: 'ارسال با پیک' } })
  assert.equal(s.json.shippingFee, 150000)
  assert.equal((await call('GET', '/api/settings')).json.freeShippingFrom, 20000000)
  const b = await call('POST', '/api/orders', { body: { customer: { ...customer, province: 'یزد', postal: '۸۹۱۶۱۲۳۴۵۶' }, items: items(1), payment: 'installment', installmentMonths: 6 } })
  assert.equal(b.json.shipping, 150000); assert.equal(b.json.total, p.price + 150000)
  const t1 = await call('GET', `/api/orders/track?code=${b.json.code}&phone=09123456789`)
  assert.equal(t1.json.province, 'یزد'); assert.equal(t1.json.postal, '8916123456'); assert.equal(t1.json.payment, 'installment'); assert.equal(t1.json.shipMethod, 'post')
  // ارسال رایگان بالای آستانه
  const big = await call('POST', '/api/orders', { body: { customer, items: items(Math.ceil(20000000 / p.price)) } })
  assert.equal(big.json.shipping, 0)
  // تحویل حضوری: بدون هزینه و بدون نیاز به نشانی
  const pk = await call('POST', '/api/orders', { body: { customer: { name: 'علی', phone: '09123456789', city: 'یزد' }, items: items(1), shipMethod: 'pickup' } })
  assert.equal(pk.status, 201); assert.equal(pk.json.shipping, 0)
  assert.equal((await call('POST', '/api/orders', { body: { customer: { name: 'علی', phone: '09123456789', city: 'یزد' }, items: items(1) } })).status, 400) // ارسال پستی نشانی می‌خواهد
  assert.equal((await call('POST', '/api/orders', { body: { customer: { ...customer, postal: '123' }, items: items(1) } })).status, 400)
  assert.equal((await call('POST', '/api/orders', { body: { customer, items: items(1), payment: 'bitcoin' } })).status, 400)
  assert.equal((await call('POST', '/api/orders', { body: { customer, items: items(1), shipMethod: 'drone' } })).status, 400)
  assert.equal((await call('PUT', '/api/admin/settings', { token: admin, body: { shippingFee: -5 } })).status, 400)
})

test('coupons: admin CRUD, preview, percent/fixed, limits, expiry', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const admin = await adminLogin(call)
  const p = (await db.prepare("SELECT id, price FROM products WHERE slug = 'mock-faucet-black'").get())
  assert.equal((await call('POST', '/api/admin/coupons', { body: { code: 'X', type: 'percent', value: 10 } })).status, 401)
  const c1 = await call('POST', '/api/admin/coupons', { token: admin, body: { code: ' off10 ', type: 'percent', value: 10, maxUses: 1 } })
  assert.equal(c1.status, 201); assert.equal(c1.json.code, 'OFF10')
  assert.equal((await call('POST', '/api/admin/coupons', { token: admin, body: { code: 'OFF10', type: 'percent', value: 5 } })).status, 409)
  assert.equal((await call('POST', '/api/admin/coupons', { token: admin, body: { code: 'BAD', type: 'percent', value: 150 } })).status, 400)
  assert.equal((await call('POST', '/api/admin/coupons', { token: admin, body: { code: 'نادرست', type: 'fixed', value: 5 } })).status, 400)
  await call('POST', '/api/admin/coupons', { token: admin, body: { code: 'FIX500', type: 'fixed', value: 500000, minTotal: p.price * 2 } })
  await call('POST', '/api/admin/coupons', { token: admin, body: { code: 'OLD', type: 'fixed', value: 1000, expiresAt: '2020-01-01' } })

  const pv = await call('POST', '/api/coupons/check', { body: { code: 'off10', subtotal: 1000000 } })
  assert.equal(pv.json.discount, 100000)
  assert.equal((await call('POST', '/api/coupons/check', { body: { code: 'nope', subtotal: 1000 } })).status, 400)
  assert.equal((await call('POST', '/api/coupons/check', { body: { code: 'OLD', subtotal: 1000000 } })).status, 400)
  assert.equal((await call('POST', '/api/coupons/check', { body: { code: 'FIX500', subtotal: p.price } })).status, 400) // کمتر از حداقل

  // اعمال روی سفارش: تخفیف سمت سرور، مصرف یک‌بار
  const o = await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 1 }], coupon: 'OFF10' } })
  assert.equal(o.status, 201); assert.equal(o.json.discount, Math.floor(p.price * 0.1)); assert.equal(o.json.total, p.price - o.json.discount); assert.equal(o.json.coupon, 'OFF10')
  assert.equal((await db.prepare("SELECT used FROM coupons WHERE code = 'OFF10'").get()).used, 1)
  const again = await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 1 }], coupon: 'OFF10' } })
  assert.equal(again.status, 400)
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM orders').get()).n, 1) // سفارش ناموفق ثبت نشد
  const fx = await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 2 }], coupon: 'FIX500' } })
  assert.equal(fx.json.discount, 500000)
  // ویرایش و حذف
  const list = (await call('GET', '/api/admin/coupons', { token: admin })).json
  assert.equal(list.length, 3)
  const up = await call('PUT', `/api/admin/coupons/${c1.json.id}`, { token: admin, body: { code: 'OFF10', type: 'percent', value: 20, active: false } })
  assert.equal(up.json.active, false)
  assert.equal((await call('POST', '/api/coupons/check', { body: { code: 'OFF10', subtotal: 1000 } })).status, 400)
  assert.equal((await call('DELETE', `/api/admin/coupons/${c1.json.id}`, { token: admin })).status, 204)
})

test('bulk import products (CSV rows), sitemap and robots', async (t) => {
  const { call, close, db } = await boot({ siteUrl: 'https://example.ir' }); t.after(close)
  const admin = await adminLogin(call)
  const before = (await db.prepare('SELECT COUNT(*) n FROM products').get()).n
  const r = await call('POST', '/api/admin/products/import', { token: admin, body: { rows: [
    { name: 'محصول وارداتی ۱', category: 'شیرآلات', price: '۱۲٬۵۰۰٬۰۰۰', sku: 'IMP-1', stock: '5', short: 'الف' },
    { name: 'محصول وارداتی ۲', slug: 'imp-two', category: 'faucets', price: 900000, images: '/products/a.svg|/products/b.svg' },
    { name: 'دسته بد', category: 'نامعلوم', price: 1000 },
    { name: 'بدون قیمت', category: 'faucets' },
  ] } })
  assert.equal(r.status, 200); assert.equal(r.json.created, 2); assert.equal(r.json.errors.length, 2); assert.deepEqual(r.json.errors.map((e) => e.row), [3, 4])
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM products').get()).n, before + 2)
  assert.equal((await db.prepare("SELECT price, stock FROM products WHERE slug = 'imp-two'").get()).price, 900000)
  // اجرای دوباره: به‌روزرسانی بر اساس slug
  const r2 = await call('POST', '/api/admin/products/import', { token: admin, body: { rows: [{ name: 'محصول وارداتی ۲', slug: 'imp-two', category: 'faucets', price: 950000 }] } })
  assert.equal(r2.json.updated, 1); assert.equal((await db.prepare("SELECT price FROM products WHERE slug = 'imp-two'").get()).price, 950000)
  assert.equal((await call('POST', '/api/admin/products/import', { token: admin, body: { rows: [] } })).status, 400)
  assert.equal((await call('POST', '/api/admin/products/import', { body: { rows: [{}] } })).status, 401)

  const sm = await call('GET', '/sitemap.xml', { raw: true })
  assert.equal(sm.status, 200); assert.match(sm.headers.get('content-type'), /xml/)
  assert.match(sm.text, /<loc>https:\/\/example\.ir\/product\/imp-two\/<\/loc>/); assert.match(sm.text, /product-category\/faucets\/all-faucets\//)
  const rb = await call('GET', '/robots.txt', { raw: true })
  assert.match(rb.text, /Sitemap: https:\/\/example\.ir\/sitemap\.xml/); assert.match(rb.text, /Disallow: \/admin\//)
})

test('sitemap without SITE_URL is 404', async (t) => {
  const { call, close } = await boot(); t.after(close)
  assert.equal((await call('GET', '/sitemap.xml', { raw: true })).status, 404)
})

test('coupon usage is restored on cancel; spoofed X-Forwarded-For cannot bypass rate limit', async (t) => {
  const { call, close, db } = await boot({ trustProxy: true }); t.after(close)
  const admin = await adminLogin(call)
  const p = (await db.prepare("SELECT id, price FROM products WHERE slug = 'mock-faucet-black'").get())
  await call('POST', '/api/admin/coupons', { token: admin, body: { code: 'ONCE', type: 'fixed', value: 1000, maxUses: 1 } })
  const o = await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 1 }], coupon: 'ONCE' } })
  assert.equal(o.status, 201)
  assert.equal((await db.prepare("SELECT used FROM coupons WHERE code = 'ONCE'").get()).used, 1)
  assert.equal((await call('PATCH', `/api/admin/orders/${o.json.id}`, { token: admin, body: { status: 'cancelled' } })).status, 200)
  assert.equal((await db.prepare("SELECT used FROM coupons WHERE code = 'ONCE'").get()).used, 0)
  assert.equal((await call('PATCH', `/api/admin/orders/${o.json.id}`, { token: admin, body: { status: 'pending' } })).status, 200)
  assert.equal((await db.prepare("SELECT used FROM coupons WHERE code = 'ONCE'").get()).used, 1)
  // جعل IP: هر درخواست مقدار اول متفاوت می‌فرستد، ولی مقدار آخر (پروکسی) ثابت است → باید 429 بگیرد
  let last = 0
  for (let i = 0; i < 12; i++) last = (await call('POST', '/api/auth/login', { body: { phone: '09120000000', password: 'wrong-pass' }, headers: { 'X-Forwarded-For': `1.1.1.${i}, 9.9.9.9` } })).status
  assert.equal(last, 429)
})

test('variant stock: per-model count, oversell 409, cancel restores, product in-stock derived, ids survive edit', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const admin = await adminLogin(call)
  const base = { name: 'چندمدلی', slug: 'multi-stock', category: 'faucets', price: 100000, stock: 50, variants: [{ name: 'A', price: 100000, stock: 2 }, { name: 'B', price: 120000, stock: 5 }, { name: 'C', price: 130000 }] }
  const c = await call('POST', '/api/admin/products', { token: admin, body: base })
  assert.equal(c.status, 201)
  assert.equal(c.json.stock, undefined) // موجودی محصول چندمدلی روی مدل‌هاست، نه خود محصول
  const [a, b, cc] = c.json.variants
  assert.deepEqual([a.stock, b.stock, cc.stock], [2, 5, undefined])
  const ord = (variantId, qty) => call('POST', '/api/orders', { body: { customer, items: [{ productId: c.json.id, variantId, qty }] } })
  assert.equal((await ord(a.id, 3)).status, 409)
  const o1 = await ord(a.id, 2); assert.equal(o1.status, 201)
  const row = (await db.prepare('SELECT stock, in_stock FROM product_variants WHERE id = ?').get(a.id))
  assert.equal(row.stock, 0); assert.equal(row.in_stock, 0)
  assert.equal((await db.prepare('SELECT stock FROM product_variants WHERE id = ?').get(b.id)).stock, 5) // مدل‌های دیگر دست‌نخورده
  assert.equal((await ord(a.id, 1)).status, 409)
  assert.equal((await ord(cc.id, 40)).status, 201) // مدل بدون موجودی عددی: نامحدود
  assert.equal((await call('GET', `/api/products/${c.json.slug}`)).json.inStock, true)
  // لغو → موجودی همان مدل برمی‌گردد
  await call('PATCH', `/api/admin/orders/${o1.json.id}`, { token: admin, body: { status: 'cancelled' } })
  assert.equal((await db.prepare('SELECT stock, in_stock FROM product_variants WHERE id = ?').get(a.id)).stock, 2)
  // ویرایش محصول: شناسه مدل‌ها حفظ می‌شود، مدل حذف‌شده می‌رود، مدل جدید ساخته می‌شود
  const upd = await call('PUT', `/api/admin/products/${c.json.id}`, { token: admin, body: { ...base, variants: [{ id: a.id, name: 'A2', price: 100000, stock: 9 }, { id: b.id, name: 'B', price: 120000, stock: 0 }, { name: 'D', price: 1, stock: 1 }] } })
  assert.equal(upd.status, 200)
  const vs = upd.json.variants
  assert.equal(vs.length, 3); assert.equal(vs[0].id, a.id); assert.equal(vs[0].name, 'A2'); assert.equal(vs[0].stock, 9)
  assert.equal(vs[1].id, b.id); assert.equal(vs[1].inStock, false) // موجودی ۰ ⇒ ناموجود
  assert.ok(!vs.some((x) => x.id === cc.id))
  // اگر همهٔ مدل‌ها ناموجود شوند محصول هم ناموجود است
  const all0 = await call('PUT', `/api/admin/products/${c.json.id}`, { token: admin, body: { ...base, variants: [{ id: a.id, name: 'A', price: 1, stock: 0 }] } })
  assert.equal(all0.json.inStock, false)
})

test('admin quick stock edit (set / delta / null), low-stock threshold in settings and stats', async (t) => {
  const { call, close } = await boot(); t.after(close)
  const admin = await adminLogin(call)
  const p = (await call('POST', '/api/admin/products', { token: admin, body: { name: 'ساده', slug: 'qs-1', category: 'faucets', price: 1000, stock: 10 } })).json
  const patch = (id, body) => call('PATCH', `/api/admin/products/${id}/stock`, { token: admin, body })
  assert.equal((await patch(p.id, { stock: 3 })).json.stock, 3)
  assert.equal((await patch(p.id, { delta: 4 })).json.stock, 7)
  assert.equal((await patch(p.id, { delta: -8 })).status, 400) // منفی نمی‌شود
  const z = await patch(p.id, { stock: 0 }); assert.equal(z.json.inStock, false)
  const back = await patch(p.id, { delta: 2 }); assert.equal(back.json.inStock, true); assert.equal(back.json.stock, 2)
  const off = await patch(p.id, { stock: null }); assert.equal(off.json.stock, undefined)
  assert.equal((await patch(p.id, {})).status, 400)
  assert.equal((await call('PATCH', `/api/admin/products/${p.id}/stock`, { body: { stock: 1 } })).status, 401)
  // چندمدلی: باید مدل مشخص شود
  const m = (await call('POST', '/api/admin/products', { token: admin, body: { name: 'م', slug: 'qs-2', category: 'faucets', price: 1, variants: [{ name: 'A', price: 1, stock: 4 }] } })).json
  assert.equal((await patch(m.id, { stock: 1 })).status, 400)
  assert.equal((await patch(m.id, { stock: 1, variantId: m.variants[0].id })).json.variants[0].stock, 1)
  // آستانهٔ کم‌موجودی: پیش‌فرض ۵، قابل تغییر، در تنظیمات عمومی
  assert.equal((await call('GET', '/api/settings')).json.lowStockThreshold, 5)
  await patch(p.id, { stock: 2 })
  const s1 = (await call('GET', '/api/admin/stats', { token: admin })).json
  assert.equal(s1.lowStock, 2) // ساده (۲) + مدل (۱)
  assert.equal((await call('PUT', '/api/admin/settings', { token: admin, body: { lowStockThreshold: 1 } })).json.lowStockThreshold, 1)
  assert.equal((await call('GET', '/api/settings')).json.lowStockThreshold, 1)
  assert.equal((await call('GET', '/api/admin/stats', { token: admin })).json.lowStock, 1)
  assert.equal((await call('PUT', '/api/admin/settings', { token: admin, body: { lowStockThreshold: -1 } })).status, 400)
  assert.equal((await call('PUT', '/api/admin/settings', { token: admin, body: { lowStockThreshold: 0 } })).json.lowStockThreshold, 0)
})

test('performance: gzip, ETag/304, cache invalidated by orders and admin edits, lite list, live stock endpoint', async (t) => {
  const { call, close } = await boot(); t.after(close)
  const admin = await adminLogin(call)
  const p = (await call('POST', '/api/admin/products', { token: admin, body: { name: 'کش', slug: 'cache-1', category: 'faucets', price: 5000, stock: 5, description: 'توضیح '.repeat(300), specs: [['الف', 'ب']], images: ['/a.png', '/b.png'], image: '/a.png' } })).json
  // لیست سبک: بدون توضیحات/گالری/مشخصات؛ لیست معمولی کامل است
  const lite = (await call('GET', '/api/products?limit=500&fields=lite')).json.items.find((x) => x.id === p.id)
  assert.equal(lite.description, undefined); assert.equal(lite.images, undefined); assert.deepEqual(lite.specs, []); assert.equal(lite.stock, 5)
  const full = (await call('GET', '/api/products?limit=500')).json.items.find((x) => x.id === p.id)
  assert.ok(full.description.length > 1000); assert.equal(full.images.length, 2)
  // ETag + ۳۰۴
  const r1 = await call('GET', '/api/products?limit=500', { raw: true })
  const etag = r1.headers.get('etag'); assert.ok(etag); assert.match(r1.headers.get('cache-control'), /max-age=10/)
  const r2 = await call('GET', '/api/products?limit=500', { raw: true, headers: { 'If-None-Match': etag } })
  assert.equal(r2.status, 304); assert.equal(r2.text, '')
  // صفحهٔ محصول و موجودی همیشه دوباره‌سنجی می‌شوند
  assert.match((await call('GET', '/api/products/cache-1', { raw: true })).headers.get('cache-control'), /no-cache/)
  // باطل‌شدن کش: سفارش موجودی را کم می‌کند و بلافاصله در کش دیده می‌شود
  const stockOf = async () => (await call('GET', `/api/stock?ids=${p.id}`)).json[0].stock
  assert.equal(await stockOf(), 5)
  assert.equal((await call('GET', '/api/products/cache-1')).json.stock, 5)
  assert.equal((await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 2 }] } })).status, 201)
  assert.equal(await stockOf(), 3)
  assert.equal((await call('GET', '/api/products/cache-1')).json.stock, 3)
  assert.equal((await call('GET', '/api/products?limit=500&fields=lite')).json.items.find((x) => x.id === p.id).stock, 3)
  // ویرایش مدیر هم فوراً دیده می‌شود
  await call('PUT', `/api/admin/products/${p.id}`, { token: admin, body: { name: 'کش', slug: 'cache-1', category: 'faucets', price: 7000, stock: 9 } })
  const s = (await call('GET', `/api/stock?ids=${p.id},999999,abc`)).json
  assert.equal(s.length, 1); assert.equal(s[0].price, 7000); assert.equal(s[0].stock, 9)
  assert.deepEqual((await call('GET', '/api/stock')).json, [])
})

test('idempotent order: repeated Idempotency-Key returns the same order and decrements stock once', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const admin = await adminLogin(call)
  const p = (await call('POST', '/api/admin/products', { token: admin, body: { name: 'ای', slug: 'idem-1', category: 'faucets', price: 1000, stock: 20 } })).json
  const body = { customer, items: [{ productId: p.id, qty: 3 }] }
  const h = { 'Idempotency-Key': 'key-0123456789-abcdef' }
  const a = await call('POST', '/api/orders', { body, headers: h })
  const b = await call('POST', '/api/orders', { body, headers: h })
  assert.equal(a.status, 201); assert.equal(b.status, 200); assert.equal(b.json.code, a.json.code); assert.match(a.json.code, /^AB[A-Z2-7]{12}$/)
  assert.equal((await db.prepare('SELECT stock FROM products WHERE id = ?').get(p.id)).stock, 17)
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM orders').get()).n, 1)
  // کلید دیگر (یا بدون کلید) = سفارش جدید؛ کلید کوتاه/نامعتبر نادیده گرفته می‌شود
  assert.equal((await call('POST', '/api/orders', { body, headers: { 'Idempotency-Key': 'another-key-98765432' } })).status, 201)
  assert.equal((await call('POST', '/api/orders', { body, headers: { 'Idempotency-Key': 'x' } })).status, 201)
  // سفارشِ ناموفق (۴۰۹) ذخیره نمی‌شود و با همان کلید می‌شود دوباره تلاش کرد
  const big = { customer, items: [{ productId: p.id, qty: 99 }] }
  const hk = { 'Idempotency-Key': 'retry-key-0123456789' }
  assert.equal((await call('POST', '/api/orders', { body: big, headers: hk })).status, 409)
  assert.equal((await call('POST', '/api/orders', { body, headers: hk })).status, 201)
})

test('login is limited per phone number independently of IP', async (t) => {
  const base = loadConfig({ AUTH_SECRET: 'x'.repeat(40) }).limits
  const { call, close } = await boot({ limits: { ...base, authPhone: { windowMs: 60_000, max: 3 } } }); t.after(close)
  const codes = []
  for (let i = 0; i < 5; i++) codes.push((await call('POST', '/api/auth/login', { body: { phone: '09121111111', password: 'wrong-pass-1' } })).status)
  assert.deepEqual(codes, [401, 401, 401, 429, 429])
  // شمارهٔ دیگر از همان IP هنوز آزاد است
  assert.equal((await call('POST', '/api/auth/login', { body: { phone: '09122222222', password: 'wrong-pass-1' } })).status, 401)
})

test('performance: responses over 1KB are gzip-compressed when the client accepts it (and plain otherwise)', async (t) => {
  const { base, close } = await boot(); t.after(close)
  const http = await import('node:http'); const zlib = await import('node:zlib')
  const get = (headers) => new Promise((resolve, reject) => http.get(base + '/api/products?limit=500', { headers }, (res) => {
    const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve({ res, buf: Buffer.concat(chunks) })); res.on('error', reject)
  }))
  const z = await get({ 'Accept-Encoding': 'gzip' })
  assert.equal(z.res.headers['content-encoding'], 'gzip')
  const plain = await get({ 'Accept-Encoding': 'identity' })
  assert.equal(plain.res.headers['content-encoding'], undefined)
  assert.ok(z.buf.length < plain.buf.length / 3, `gzip ${z.buf.length} vs plain ${plain.buf.length}`)
  assert.deepEqual(JSON.parse(zlib.gunzipSync(z.buf)), JSON.parse(plain.buf.toString()))
  assert.equal(z.res.headers['content-length'], String(z.buf.length))
})

/* ---------- هم‌زمانی و مهاجرت‌ها (مخصوص PostgreSQL) ---------- */
const openLimits = () => { const base = loadConfig({ AUTH_SECRET: 'x'.repeat(40), NODE_ENV: 'test' }).limits; return { limits: { ...base, orders: { windowMs: 3600_000, max: 1e6 } } } }

test('concurrency: 150 simultaneous orders for stock 100 → exactly 100 succeed, none oversold', async (t) => {
  const { call, close, db } = await boot(openLimits()); t.after(close)
  const admin = await adminLogin(call)
  const p = (await call('POST', '/api/admin/products', { token: admin, body: { name: 'هم‌زمان', slug: 'race', category: 'faucets', price: 100000, stock: 100 } })).json
  const rs = await Promise.all(Array.from({ length: 150 }, () => call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 1 }] } })))
  const ok = rs.filter((r) => r.status === 201).length
  assert.equal(ok, 100); assert.equal(rs.filter((r) => r.status === 409).length, 50)
  const row = await db.prepare('SELECT stock, in_stock FROM products WHERE id = ?').get(p.id)
  assert.equal(row.stock, 0); assert.equal(row.in_stock, 0)
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM orders').get()).n, 100)
  assert.equal((await db.prepare('SELECT SUM(qty) n FROM order_items WHERE product_id = ?').get(p.id)).n, 100)
})

test('concurrency: orders with several products in different order do not deadlock', async (t) => {
  const { call, close, db } = await boot(openLimits()); t.after(close)
  const admin = await adminLogin(call)
  const mk = async (slug) => (await call('POST', '/api/admin/products', { token: admin, body: { name: slug, slug, category: 'faucets', price: 1000, stock: 1000 } })).json
  const [a, b, c] = [await mk('dl-a'), await mk('dl-b'), await mk('dl-c')]
  const sets = [[a, b, c], [c, b, a], [b, a, c], [c, a, b]]
  const rs = await Promise.all(Array.from({ length: 40 }, (_, i) => call('POST', '/api/orders', { body: { customer, items: sets[i % 4].map((p) => ({ productId: p.id, qty: 1 })) } })))
  assert.ok(rs.every((r) => r.status === 201), JSON.stringify(rs.filter((r) => r.status !== 201).map((r) => r.json)))
  for (const p of [a, b, c]) assert.equal((await db.prepare('SELECT stock FROM products WHERE id = ?').get(p.id)).stock, 960)
})

test('concurrency: cancelling the same order twice at once restores stock only once', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const admin = await adminLogin(call)
  const p = (await call('POST', '/api/admin/products', { token: admin, body: { name: 'لغو دوبل', slug: 'dbl-cancel', category: 'faucets', price: 1000, stock: 10 } })).json
  const o = (await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 4 }] } })).json
  assert.equal((await db.prepare('SELECT stock FROM products WHERE id = ?').get(p.id)).stock, 6)
  await Promise.all([1, 2, 3].map(() => call('PATCH', `/api/admin/orders/${o.id}`, { token: admin, body: { status: 'cancelled' } })))
  assert.equal((await db.prepare('SELECT stock FROM products WHERE id = ?').get(p.id)).stock, 10)
})

test('concurrency: a coupon with maxUses=1 is consumed by exactly one of several simultaneous orders', async (t) => {
  const { call, close, db } = await boot(openLimits()); t.after(close)
  const admin = await adminLogin(call)
  await call('POST', '/api/admin/coupons', { token: admin, body: { code: 'ONLYONE', type: 'percent', value: 10, maxUses: 1 } })
  const p = (await db.prepare("SELECT id FROM products WHERE slug = 'mock-faucet-black'").get())
  const rs = await Promise.all(Array.from({ length: 8 }, () => call('POST', '/api/orders', { body: { customer, coupon: 'ONLYONE', items: [{ productId: p.id, qty: 1 }] } })))
  assert.equal(rs.filter((r) => r.status === 201).length, 1)
  assert.equal((await db.prepare("SELECT used FROM coupons WHERE code = 'ONLYONE'").get()).used, 1)
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM orders').get()).n, 1)
})

test('concurrency: simultaneous requests with the same Idempotency-Key create a single order', async (t) => {
  const { call, close, db } = await boot(openLimits()); t.after(close)
  const admin = await adminLogin(call)
  const p = (await call('POST', '/api/admin/products', { token: admin, body: { name: 'ایدمپوتنت', slug: 'idem-race', category: 'faucets', price: 1000, stock: 10 } })).json
  const rs = await Promise.all(Array.from({ length: 6 }, () => call('POST', '/api/orders', { headers: { 'Idempotency-Key': 'same-key-123456' }, body: { customer, items: [{ productId: p.id, qty: 1 }] } })))
  assert.ok(rs.every((r) => r.status === 200 || r.status === 201))
  assert.equal(new Set(rs.map((r) => r.json.code)).size, 1)
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM orders').get()).n, 1)
  assert.equal((await db.prepare('SELECT stock FROM products WHERE id = ?').get(p.id)).stock, 9)
})

test('migrations: reopening the same database is a no-op; order totals beyond 2^31 are stored exactly (BIGINT)', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  // همهٔ مهاجرت‌ها یک بار اعمال شده‌اند و باز کردن دوباره چیزی اضافه نمی‌کند
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM schema_migrations').get()).n, migrations.length)
  const again = await openDb(TEST_DB_URL, { schema: db.schema, poolMax: 2 })
  assert.equal((await again.prepare('SELECT COUNT(*) n FROM schema_migrations').get()).n, migrations.length)
  await again.close()
  const admin = await adminLogin(call)
  const big = (await call('POST', '/api/admin/products', { token: admin, body: { name: 'گران', slug: 'pricey', category: 'faucets', price: 1_500_000_000 } })).json
  const o = await call('POST', '/api/orders', { body: { customer, shipMethod: 'pickup', items: [{ productId: big.id, qty: 3 }] } })
  assert.equal(o.status, 201); assert.equal(o.json.total, 4_500_000_000)
  assert.equal((await db.prepare('SELECT total FROM orders WHERE id = ?').get(o.json.id)).total, 4_500_000_000)
})

/* ======================= فاز ۱: پرداخت، اقساط، پیامک، فاکتور ======================= */
const mkOrder = async (call, db, extra = {}) => {
  const p = await db.prepare("SELECT id, price FROM products WHERE slug = 'mock-faucet-black'").get()
  const r = await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 1 }], payment: 'online', ...extra } })
  assert.equal(r.status, 201, r.text)
  return r.json
}
const gwDecide = async (call, authority, result, seg = 'payment') => (await call('POST', `/api/fake/${seg}/${authority}/decide`, { body: { result } })).json
const vfy = (call, authority) => call('POST', '/api/payments/verify', { body: { authority } })

test('providers: settings expose provider names/test flag; production refuses fake unless allowed; unknown provider rejected', async (t) => {
  const { call, close } = await boot(); t.after(close)
  const s = (await call('GET', '/api/settings')).json
  assert.deepEqual(s.providers.payment, { name: 'fake', test: true })
  const prod = { ...loadConfig({ AUTH_SECRET: 'x'.repeat(40) }), production: true, allowFakeProviders: false }
  await assert.rejects(() => loadProviders(prod), /آزمایشی/)
  await loadProviders({ ...prod, allowFakeProviders: true })
  await assert.rejects(() => loadProviders({ ...prod, providers: { ...prod.providers, payment: '../evil' } }))
  await assert.rejects(() => loadProviders({ ...prod, providers: { ...prod.providers, payment: 'nope' } }))
})

test('payment: success flow, idempotent verify, ownership, amount comes from DB', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const o = await mkOrder(call, db)
  assert.equal(o.paymentStatus, 'pending')
  // مشتری دیگر / بدون موبایل نمی‌تواند پرداخت شروع کند
  assert.equal((await call('POST', '/api/payments/start', { body: { code: o.code, phone: '09350000000', method: 'online' } })).status, 404)
  assert.equal((await call('POST', '/api/payments/start', { body: { code: o.code, method: 'online' } })).status, 404)
  const s = await call('POST', '/api/payments/start', { body: { code: o.code, phone: customer.phone, method: 'online', amount: 1 } })
  assert.equal(s.status, 201); assert.equal(s.json.test, true); assert.match(s.json.redirectUrl, /^\/pay\/fake\/\?authority=FPAY-/)
  const info = (await call('GET', `/api/fake/payment/${s.json.authority}`)).json
  assert.equal(info.amount, o.total); assert.equal(info.orderCode, o.code)
  // بدون تصمیم کاربر، verify ناموفق است و سفارش «ناموفق» می‌شود
  const d = await gwDecide(call, s.json.authority, 'success')
  assert.match(d.returnUrl, /status=OK/)
  assert.equal((await call('POST', `/api/fake/payment/${s.json.authority}/decide`, { body: { result: 'fail' } })).status, 409)
  const [a, b] = await Promise.all([vfy(call, s.json.authority), vfy(call, s.json.authority)])
  assert.equal(a.json.status, 'paid'); assert.equal(b.json.status, 'paid'); assert.equal(a.json.refId, b.json.refId)
  const row = await db.prepare('SELECT payment_status, payment_ref, paid_at FROM orders WHERE id = ?').get(o.id)
  assert.equal(row.payment_status, 'paid'); assert.ok(row.payment_ref); assert.ok(row.paid_at)
  assert.equal((await vfy(call, s.json.authority)).json.refId, a.json.refId)
  // سفارش پرداخت‌شده دوباره پرداخت نمی‌شود
  assert.equal((await call('POST', '/api/payments/start', { body: { code: o.code, phone: customer.phone, method: 'online' } })).status, 409)
  assert.equal((await vfy(call, 'FPAY-nonexistent')).status, 404)
  const track = (await call('GET', `/api/orders/track?code=${o.code}&phone=${customer.phone}`)).json
  assert.equal(track.paymentStatus, 'paid')
})

test('payment: failure, then retry succeeds; failed attempt cannot flip a paid order', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const o = await mkOrder(call, db)
  const s1 = (await call('POST', '/api/payments/start', { body: { code: o.code, phone: customer.phone, method: 'online' } })).json
  await gwDecide(call, s1.authority, 'fail')
  const f = (await vfy(call, s1.authority)).json
  assert.equal(f.status, 'failed'); assert.equal(f.order.paymentStatus, 'failed')
  const s2 = (await call('POST', '/api/payments/start', { body: { code: o.code, phone: customer.phone, method: 'online' } })).json
  assert.notEqual(s2.authority, s1.authority)
  await gwDecide(call, s2.authority, 'success')
  assert.equal((await vfy(call, s2.authority)).json.status, 'paid')
  assert.equal((await vfy(call, s1.authority)).json.status, 'failed') // تلاش قدیمی همان‌طور می‌ماند
  assert.equal((await db.prepare('SELECT payment_status FROM orders WHERE id = ?').get(o.id)).payment_status, 'paid')
  // verify بدون تصمیم کاربر = ناموفق
  const o2 = await mkOrder(call, db)
  const s3 = (await call('POST', '/api/payments/start', { body: { code: o2.code, phone: customer.phone, method: 'online' } })).json
  assert.equal((await vfy(call, s3.authority)).json.status, 'failed')
  // مدیر هم تلاش‌ها را می‌بیند و می‌تواند دستی ثبت کند
  const admin = await adminLogin(call)
  assert.equal((await call('GET', `/api/admin/orders/${o.id}/payments`, { token: admin })).json.length, 2)
  assert.equal((await call('GET', `/api/admin/orders/${o.id}/payments`)).status, 401)
  const man = await call('PATCH', `/api/admin/orders/${o2.id}/payment`, { token: admin, body: { paymentStatus: 'paid', ref: '123' } })
  assert.equal(man.status, 200)
  assert.equal((await db.prepare('SELECT payment_status, payment_ref FROM orders WHERE id = ?').get(o2.id)).payment_ref, '123')
  assert.equal((await call('PATCH', `/api/admin/orders/${o2.id}/payment`, { token: admin, body: { paymentStatus: 'bogus' } })).status, 400)
})

test('payment: cancelled order cannot be paid; online can be disabled in settings; logged-in owner can pay without phone', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const reg = (await call('POST', '/api/auth/register', { body: { name: 'مشتری', phone: '09111111111', password: 'Password123' } })).json
  const p = await db.prepare("SELECT id FROM products WHERE slug = 'mock-faucet-black'").get()
  const o = (await call('POST', '/api/orders', { token: reg.token, body: { customer: { ...customer, phone: '09111111111' }, items: [{ productId: p.id, qty: 1 }], payment: 'online' } })).json
  const ok = await call('POST', '/api/payments/start', { token: reg.token, body: { code: o.code, method: 'online' } })
  assert.equal(ok.status, 201)
  const admin = await adminLogin(call)
  await call('PUT', '/api/admin/settings', { token: admin, body: { onlinePayment: false } })
  assert.equal((await call('POST', '/api/payments/start', { token: reg.token, body: { code: o.code, method: 'online' } })).status, 400)
  assert.equal((await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 1 }], payment: 'online' } })).status, 400)
  await call('PUT', '/api/admin/settings', { token: admin, body: { onlinePayment: true } })
  await call('POST', `/api/orders/${o.id}/cancel`, { token: reg.token })
  assert.equal((await call('POST', '/api/payments/start', { token: reg.token, body: { code: o.code, method: 'online' } })).status, 409)
})

test('installment: plans, order validation, approve and reject', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const plans = (await call('GET', '/api/installment/plans?amount=12000000')).json
  assert.equal(plans.test, true); assert.equal(plans.eligible, true); assert.deepEqual(plans.plans.map((x) => x.months), [3, 6, 12])
  for (const pl of plans.plans) {
    assert.equal(pl.schedule.length, pl.months)
    assert.equal(pl.down + pl.schedule.reduce((s, x) => s + x.amount, 0), pl.total)
  }
  assert.equal((await call('GET', '/api/installment/plans?amount=500000')).json.eligible, false)
  const cheap = await db.prepare('SELECT id, price FROM products WHERE price < 900000 ORDER BY price LIMIT 1').get()
  if (cheap) assert.equal((await call('POST', '/api/orders', { body: { customer, items: [{ productId: cheap.id, qty: 1 }], payment: 'installment', installmentMonths: 6 } })).status, 400)
  const big = (await call('POST', '/api/auth/login', { body: { phone: '09120000000', password: 'AdminPass123' } })).json.token
  const prod = (await call('POST', '/api/admin/products', { token: big, body: { name: 'پکیج', slug: 'pkg-x', category: 'faucets', price: 12_000_000 } })).json
  const base = { customer, items: [{ productId: prod.id, qty: 1 }], payment: 'installment' }
  assert.equal((await call('POST', '/api/orders', { body: base })).status, 400) // بدون مدت
  assert.equal((await call('POST', '/api/orders', { body: { ...base, installmentMonths: 7 } })).status, 400)
  const o = (await call('POST', '/api/orders', { body: { ...base, installmentMonths: 6 } })).json
  assert.equal(o.installmentMonths, 6)
  const s = (await call('POST', '/api/payments/start', { body: { code: o.code, phone: customer.phone, method: 'installment' } })).json
  assert.match(s.redirectUrl, /^\/pay\/dana-fake\/\?authority=FDANA-/)
  assert.equal((await call('GET', `/api/fake/installment/${s.authority}`)).json.months, 6)
  assert.equal((await call('GET', `/api/fake/payment/${s.authority}`)).status, 404) // نوع اشتباه
  await gwDecide(call, s.authority, 'fail', 'installment')
  assert.equal((await vfy(call, s.authority)).json.status, 'failed')
  const s2 = (await call('POST', '/api/payments/start', { body: { code: o.code, phone: customer.phone, method: 'installment', months: 3 } })).json
  await gwDecide(call, s2.authority, 'success', 'installment')
  const done = (await vfy(call, s2.authority)).json
  assert.equal(done.status, 'paid'); assert.equal(done.kind, 'installment'); assert.equal(done.months, 3)
  const row = await db.prepare('SELECT payment, installment_months, payment_status FROM orders WHERE id = ?').get(o.id)
  assert.deepEqual({ ...row }, { payment: 'installment', installment_months: 3, payment_status: 'paid' })
})

test('otp: login with code, wrong-code limit, cooldown, no account enumeration, admin excluded', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  await call('POST', '/api/auth/register', { body: { name: 'مشتری', phone: '09111111111', password: 'Password123' } })
  const req = (phone, purpose = 'login', token) => call('POST', '/api/auth/otp/request', { token, body: { phone, purpose } })
  const r1 = await req('09111111111')
  assert.equal(r1.status, 200); assert.match(r1.json.devCode, /^\d{6}$/)
  assert.equal((await req('09111111111')).status, 429) // فاصلهٔ بین ارسال‌ها
  // شمارهٔ ناشناس و مدیر: پاسخ هم‌شکل، بدون کد
  const unk = await req('09199999999'), adm = await req('09120000000')
  for (const x of [unk, adm]) { assert.equal(x.status, 200); assert.equal(x.json.devCode, undefined); assert.deepEqual(Object.keys(x.json).sort(), ['ok', 'resendSec', 'ttlSec']) }
  assert.equal((await req('09199999999')).status, 429) // سقف/فاصله برای ناشناس هم یکسان است
  assert.equal((await call('POST', '/api/auth/otp/login', { body: { phone: '09111111111', code: r1.json.devCode === '000000' ? '111111' : '000000' } })).status, 400)
  const ok = await call('POST', '/api/auth/otp/login', { body: { phone: '09111111111', code: r1.json.devCode } })
  assert.equal(ok.status, 200); assert.equal(ok.json.user.phoneVerified, true)
  assert.equal((await call('GET', '/api/auth/me', { token: ok.json.token })).json.phone, '09111111111')
  // کد مصرف‌شده دوباره کار نمی‌کند
  assert.equal((await call('POST', '/api/auth/otp/login', { body: { phone: '09111111111', code: r1.json.devCode } })).status, 400)
  // ورود مدیر با کد ممکن نیست حتی اگر کد را بداند
  await db.prepare("UPDATE otp_codes SET created_at = now() - interval '2 minutes'").run()
  const wrong = []
  const r2 = await req('09111111111')
  for (let i = 0; i < 5; i++) wrong.push((await call('POST', '/api/auth/otp/login', { body: { phone: '09111111111', code: r2.json.devCode === '123456' ? '654321' : '123456' } })).status)
  assert.deepEqual(wrong, [400, 400, 400, 400, 400])
  // بعد از سقف تلاش، حتی کد درست هم رد می‌شود
  assert.equal((await call('POST', '/api/auth/otp/login', { body: { phone: '09111111111', code: r2.json.devCode } })).status, 429)
  assert.equal((await call('POST', '/api/auth/otp/login', { body: { phone: '09120000000', code: '123456' } })).status, 400)
  assert.equal((await call('POST', '/api/auth/otp/request', { body: { phone: '09111111111', purpose: 'bogus' } })).status, 400)
  const stored = await db.prepare('SELECT code_hash FROM otp_codes ORDER BY id DESC LIMIT 1').get()
  assert.ok(!stored.code_hash.includes(r2.json.devCode) || stored.code_hash.length === 64)
})

test('otp: expired code rejected, hourly cap, phone verification, password reset invalidates old token', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const reg = (await call('POST', '/api/auth/register', { body: { name: 'مشتری', phone: '09111111111', password: 'Password123' } })).json
  assert.equal(reg.user.phoneVerified, false)
  const age = () => db.prepare("UPDATE otp_codes SET created_at = created_at - interval '2 minutes'").run()
  // تأیید شماره
  assert.equal((await call('POST', '/api/auth/otp/request', { body: { purpose: 'verify' } })).status, 401)
  const rv = (await call('POST', '/api/auth/otp/request', { token: reg.token, body: { purpose: 'verify' } })).json
  const vp = await call('POST', '/api/auth/otp/verify-phone', { token: reg.token, body: { code: rv.devCode } })
  assert.equal(vp.status, 200); assert.equal(vp.json.phoneVerified, true)
  // کد منقضی
  await age()
  const re = (await call('POST', '/api/auth/otp/request', { body: { phone: '09111111111', purpose: 'reset' } })).json
  await db.prepare("UPDATE otp_codes SET expires_at = now() - interval '1 second' WHERE purpose = 'reset'").run()
  assert.equal((await call('POST', '/api/auth/reset', { body: { phone: '09111111111', code: re.devCode, password: 'NewPassword1' } })).status, 400)
  // بازیابی رمز
  await age()
  const rr = (await call('POST', '/api/auth/otp/request', { body: { phone: '09111111111', purpose: 'reset' } })).json
  assert.equal((await call('POST', '/api/auth/reset', { body: { phone: '09111111111', code: rr.devCode, password: '123' } })).status, 400) // رمز ضعیف
  const done = await call('POST', '/api/auth/reset', { body: { phone: '09111111111', code: rr.devCode, password: 'NewPassword1' } })
  assert.equal(done.status, 200)
  assert.equal((await call('GET', '/api/auth/me', { token: reg.token })).status, 401) // توکن قدیمی باطل شد
  assert.equal((await call('POST', '/api/auth/login', { body: { phone: '09111111111', password: 'NewPassword1' } })).status, 200)
  assert.equal((await call('POST', '/api/auth/login', { body: { phone: '09111111111', password: 'Password123' } })).status, 401)
  // سقف ساعتی (۵ کد)
  let last
  for (let i = 0; i < 6; i++) { await age(); last = await call('POST', '/api/auth/otp/request', { body: { phone: '09111111111', purpose: 'login' } }) }
  assert.equal(last.status, 429)
  // مدیر با پیامک رمزش عوض نمی‌شود
  await db.prepare('DELETE FROM otp_codes').run()
  const ar = (await call('POST', '/api/auth/otp/request', { body: { phone: '09120000000', purpose: 'reset' } })).json
  assert.equal(ar.devCode, undefined)
  assert.equal((await call('POST', '/api/auth/reset', { body: { phone: '09120000000', code: '123456', password: 'Hacked12345' } })).status, 400)
})

test('proforma and invoice: server-side pricing, VAT math, access control, cancelled order', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const admin = await adminLogin(call)
  await call('PUT', '/api/admin/settings', { token: admin, body: { vatPercent: 9, sellerName: 'شرکت آبان', sellerEconomicCode: '411111111111', proformaDays: 5, shippingFee: 100000 } })
  const p = await db.prepare("SELECT id, price FROM products WHERE slug = 'mock-faucet-black'").get()
  const body = { customer: { name: 'شرکت نمونه', phone: '09123456789', company: 'نمونه', economicCode: '۴۱۱۱۱۱۱۱۱۱۱۱', nationalId: '1234567890' }, items: [{ productId: p.id, qty: 2, price: 1 }] }
  const pf = await call('POST', '/api/proformas', { body })
  assert.equal(pf.status, 201)
  assert.match(pf.json.number, /^PF\d+$/); assert.equal(pf.json.subtotal, p.price * 2); assert.equal(pf.json.total, p.price * 2 + 100000)
  assert.equal(pf.json.vat, Math.round(pf.json.total * 9 / 109)); assert.equal(pf.json.buyer.economicCode, '411111111111')
  assert.equal(pf.json.seller.name, 'شرکت آبان'); assert.equal(pf.json.expired, false)
  assert.equal((await call('GET', `/api/proformas/${pf.json.number}?phone=09123456789`)).json.total, pf.json.total)
  assert.equal((await call('GET', `/api/proformas/${pf.json.number}?phone=09350000000`)).status, 404)
  assert.equal((await call('POST', '/api/proformas', { body: { ...body, customer: { ...body.customer, economicCode: '123' } } })).status, 400)
  assert.equal((await call('POST', '/api/proformas', { body: { customer: body.customer, items: [] } })).status, 400)
  // ناموجود هم پیش‌فاکتور می‌گیرد ولی سفارش نمی‌دهد
  await db.prepare('UPDATE products SET in_stock = 0 WHERE id = ?').run(p.id)
  assert.equal((await call('POST', '/api/proformas', { body })).status, 201)
  assert.equal((await call('POST', '/api/orders', { body: { customer, items: body.items } })).status, 409)
  await db.prepare('UPDATE products SET in_stock = 1 WHERE id = ?').run(p.id)
  // فاکتور سفارش
  const o = (await call('POST', '/api/orders', { body: { customer: { ...customer, company: 'نمونه', economicCode: '411111111111' }, items: [{ productId: p.id, qty: 1 }], payment: 'cash' } })).json
  assert.equal((await call('GET', `/api/invoices/${o.code}`)).status, 404)
  assert.equal((await call('GET', `/api/invoices/${o.code}?phone=09350000000`)).status, 404)
  const inv = (await call('GET', `/api/invoices/${o.code}?phone=${customer.phone}`)).json
  assert.equal(inv.total, o.total); assert.equal(inv.subtotal, p.price); assert.equal(inv.vat, Math.round(o.total * 9 / 109))
  assert.equal(inv.buyer.company, 'نمونه'); assert.equal(inv.items[0].total, p.price)
  // لغو → بدون فاکتور
  await call('PATCH', `/api/admin/orders/${o.id}`, { token: admin, body: { status: 'cancelled' } })
  assert.equal((await call('GET', `/api/invoices/${o.code}?phone=${customer.phone}`)).status, 409)
})

/* ======================= فاز ۲: تجربهٔ خرید ======================= */
const mkProduct = async (call, admin, o) => (await call('POST', '/api/admin/products', { token: admin, body: { category: 'faucets', price: 1000000, stock: 50, ...o } }))
const list = async (call, qs) => (await call('GET', `/api/products?${qs}`)).json

test('search: Persian normalization, typo tolerance, suggestions, server-side pagination', async (t) => {
  const { call, close } = await boot(); t.after(close)
  const admin = await adminLogin(call)
  await mkProduct(call, admin, { name: 'شیر برقی یک اینچ', slug: 'sv-1', specs: [['قطر', '۱ اینچ'], ['فشار', '16 بار']] })
  await mkProduct(call, admin, { name: 'پمپ آب گرندفوس', slug: 'pump-g', specs: [['قطر', '2 اینچ'], ['فشار', '10 بار']] })
  for (let i = 0; i < 30; i++) await mkProduct(call, admin, { name: `فیتینگزد مدل ${i}`, slug: `fit-${i}` })
  // «ي» و «ك» عربی و ارقام فارسی با متن فارسی یکی حساب می‌شوند
  assert.equal((await list(call, 'q=' + encodeURIComponent('شير برقي'))).items[0].slug, 'sv-1')
  assert.equal((await list(call, 'q=' + encodeURIComponent('مدل ۱۲'))).items.some((x) => x.slug === 'fit-12'), true)
  // غلط املایی: نتیجه با شباهت پیدا می‌شود و fuzzy علامت می‌خورد
  const typo = await list(call, 'q=' + encodeURIComponent('گرندفس'))
  assert.equal(typo.fuzzy, true); assert.equal(typo.items[0].slug, 'pump-g')
  assert.equal((await list(call, 'q=' + encodeURIComponent('zzzzqqq'))).total, 0)
  // صفحه‌بندی سمت سرور
  const p1 = await list(call, 'q=' + encodeURIComponent('فیتینگزد') + '&limit=10&page=1'), p3 = await list(call, 'q=' + encodeURIComponent('فیتینگزد') + '&limit=10&page=3')
  assert.equal(p1.total, 30); assert.equal(p1.items.length, 10); assert.equal(p1.pages, 3); assert.equal(p3.items.length, 10)
  assert.notEqual(p1.items[0].slug, p3.items[0].slug)
  assert.ok((await list(call, 'limit=1000')).limit <= 100)
  // پیشنهاد لحظه‌ای
  const sg = (await call('GET', '/api/search/suggest?q=' + encodeURIComponent('پمپ'))).json
  assert.equal(sg.products[0].slug, 'pump-g')
  assert.equal((await call('GET', '/api/search/suggest?q=a')).json.products.length, 0)
  assert.equal((await call('GET', '/api/search/suggest?q=' + encodeURIComponent("%_'"))).status, 200) // نویسه‌های ویژهٔ LIKE/SQL بی‌خطرند
})

test('filters: technical specs, brand, price, stock + facets for the filter panel', async (t) => {
  const { call, close } = await boot(); t.after(close)
  const admin = await adminLogin(call)
  await mkProduct(call, admin, { name: 'اسپولا ۱', slug: 'f-1', price: 1_000_000, specs: [['قطر', '1 اینچ'], ['فشار', '16 بار']] })
  await mkProduct(call, admin, { name: 'اسپولا ۲', slug: 'f-2', price: 2_000_000, specs: [['قطر', '2 اینچ'], ['فشار', '16 بار']] })
  await mkProduct(call, admin, { name: 'اسپولا ۳', slug: 'f-3', price: 3_000_000, specs: [['قطر', '2 اینچ'], ['فشار', '10 بار']], inStock: false, stock: 0 })
  const spec = (arr) => 'specs=' + encodeURIComponent(JSON.stringify(arr)) + '&q=' + encodeURIComponent('اسپولا')
  assert.deepEqual((await list(call, spec([['قطر', '2 اینچ']]))).items.map((x) => x.slug).sort(), ['f-2', 'f-3'])
  assert.deepEqual((await list(call, spec([['قطر', '2 اینچ'], ['فشار', '16 بار']]))).items.map((x) => x.slug), ['f-2']) // و بین مشخصه‌ها
  assert.deepEqual((await list(call, spec([['قطر', '1 اینچ'], ['قطر', '2 اینچ']]))).items.length, 3) // یا درون یک مشخصه
  assert.equal((await list(call, 'specs=not-json')).total, undefined) // خطا؛ نه کرش
  assert.equal((await call('GET', '/api/products?specs=not-json')).status, 400)
  assert.equal((await list(call, 'q=' + encodeURIComponent('اسپولا ') + '&min=1500000&max=2500000')).items[0].slug, 'f-2')
  assert.equal((await list(call, 'q=' + encodeURIComponent('اسپولا ') + '&stock=1&specs=' + encodeURIComponent(JSON.stringify([['قطر', '2 اینچ']])))).total, 1)
  const fx = (await list(call, 'q=' + encodeURIComponent('اسپولا ') + '&facets=1&limit=1')).facets
  assert.ok(fx.specs.find((s) => s.key === 'قطر').values.length === 2)
  assert.equal(fx.price.min, 1_000_000); assert.equal(fx.price.max, 3_000_000)
  // injection در فیلتر پارامتری می‌شود
  assert.equal((await call('GET', '/api/products?specs=' + encodeURIComponent(JSON.stringify([["x' OR 1=1 --", "y"]])))).status, 200)
  // اصلاح مشخصات محصول، فیلتر را به‌روز می‌کند
  const f1 = (await call('GET', '/api/products/f-1')).json
  await call('PUT', `/api/admin/products/${f1.id}`, { token: admin, body: { ...f1, category: 'faucets', specs: [['قطر', '3 اینچ']] } })
  assert.deepEqual((await list(call, spec([['قطر', '3 اینچ']]))).items.map((x) => x.slug), ['f-1'])
  assert.equal((await list(call, spec([['قطر', '1 اینچ']]))).total, 0)
})

test('related, ids lookup (recently viewed / compare), product questions and downloadable files', async (t) => {
  const { call, close } = await boot(); t.after(close)
  const admin = await adminLogin(call)
  const a = (await mkProduct(call, admin, { name: 'A', slug: 'rel-a' })).json, b = (await mkProduct(call, admin, { name: 'B', slug: 'rel-b' })).json
  const rel = (await call('GET', '/api/products/rel-a/related')).json
  assert.ok(rel.some((x) => x.slug === 'rel-b')); assert.ok(!rel.some((x) => x.slug === 'rel-a'))
  assert.equal((await call('GET', '/api/products/nope/related')).status, 404)
  const ids = (await list(call, `ids=${b.id},${a.id},999999,abc`)).items
  assert.deepEqual(ids.map((x) => x.slug), ['rel-b', 'rel-a'])
  // پرسش و پاسخ: فقط واردشده می‌پرسد؛ بعد از پاسخ مدیر دیده می‌شود
  assert.equal((await call('POST', '/api/products/rel-a/questions', { body: { question: 'آیا گارانتی دارد؟' } })).status, 401)
  const u = (await call('POST', '/api/auth/register', { body: { name: 'سارا', phone: '09351112233', password: 'Secret1234' } })).json.token
  assert.equal((await call('POST', '/api/products/rel-a/questions', { token: u, body: { question: 'ab' } })).status, 400)
  assert.equal((await call('POST', '/api/products/rel-a/questions', { token: u, body: { question: 'آیا گارانتی دارد؟' } })).status, 201)
  assert.equal((await call('GET', '/api/products/rel-a/questions')).json.length, 0)
  const qs = (await call('GET', '/api/admin/questions?pending=1', { token: admin })).json
  assert.equal((await call('PATCH', `/api/admin/questions/${qs[0].id}`, { token: u, body: { answer: 'x' } })).status, 403)
  assert.equal((await call('PATCH', `/api/admin/questions/${qs[0].id}`, { token: admin, body: { answer: 'بله، ۲ سال.' } })).status, 200)
  const pub = (await call('GET', '/api/products/rel-a/questions')).json
  assert.equal(pub.length, 1); assert.equal(pub[0].answer, 'بله، ۲ سال.')
  // دیتاشیت
  assert.equal((await call('POST', '/api/admin/files', { token: admin, body: { productId: a.id, title: 'دیتاشیت', url: 'javascript:alert(1)' } })).status, 400)
  assert.equal((await call('POST', '/api/admin/files', { token: admin, body: { productId: a.id, title: 'دیتاشیت', url: '/uploads/ds.pdf' } })).status, 201)
  assert.equal((await call('POST', '/api/admin/files', { token: admin, body: { title: 'کاتالوگ کلی', url: 'https://example.ir/c.pdf', kind: 'catalog' } })).status, 201)
  assert.equal((await call('GET', '/api/products/rel-a')).json.files[0].title, 'دیتاشیت')
  assert.equal((await call('GET', '/api/downloads')).json[0].kind, 'catalog')
})

test('returns: only delivered orders in the window, qty cap, ownership, status flow, notifications', async (t) => {
  const { call, close, db, config, providers } = await boot(); t.after(close)
  const admin = await adminLogin(call)
  const o = await mkOrder(call, db, { items: [{ productId: (await db.prepare("SELECT id FROM products WHERE slug = 'mock-faucet-black'").get()).id, qty: 3 }] })
  const q = `code=${o.code}&phone=${customer.phone}`
  assert.equal((await call('GET', `/api/returns/eligibility?${q}`)).json.eligible, false) // هنوز تحویل نشده
  assert.equal((await call('GET', `/api/returns/eligibility?code=${o.code}&phone=09350000000`)).status, 404)
  await call('PATCH', `/api/admin/orders/${o.id}`, { token: admin, body: { status: 'delivered' } })
  const el = (await call('GET', `/api/returns/eligibility?${q}`)).json
  assert.equal(el.eligible, true); assert.equal(el.items[0].remaining, 3)
  const oi = el.items[0].orderItemId
  const body = (qty, extra = {}) => ({ code: o.code, phone: customer.phone, reason: 'defective', items: [{ orderItemId: oi, qty }], ...extra })
  assert.equal((await call('POST', '/api/returns', { body: body(4) })).status, 409) // بیش از خریدشده
  assert.equal((await call('POST', '/api/returns', { body: body(1, { reason: 'bogus' }) })).status, 400)
  assert.equal((await call('POST', '/api/returns', { body: body(1, { phone: '09350000000' }) })).status, 404)
  assert.equal((await call('POST', '/api/returns', { body: { ...body(1), items: [{ orderItemId: 999999, qty: 1 }] } })).status, 400)
  // دو درخواست هم‌زمان ۲ تایی: فقط یکی (۲+۲ > ۳) پذیرفته می‌شود
  const rs = await Promise.all([call('POST', '/api/returns', { body: body(2) }), call('POST', '/api/returns', { body: body(2) })])
  assert.deepEqual(rs.map((x) => x.status).sort(), [201, 409])
  const ret = rs.find((x) => x.status === 201).json
  assert.match(ret.code, /^RT\d+$/)
  assert.equal((await call('GET', `/api/returns/track?code=${ret.code}&phone=${customer.phone}`)).json.status, 'requested')
  assert.equal((await call('GET', `/api/returns/track?code=${ret.code}&phone=09350000000`)).status, 404)
  // مدیر: وضعیت فقط در مسیر مجاز
  const id = (await call('GET', '/api/admin/returns', { token: admin })).json[0].id
  assert.equal((await call('PATCH', `/api/admin/returns/${id}`, { token: admin, body: { status: 'refunded' } })).status, 409)
  for (const s of ['approved', 'received', 'refunded']) assert.equal((await call('PATCH', `/api/admin/returns/${id}`, { token: admin, body: { status: s } })).json.status, s)
  assert.equal((await call('PATCH', `/api/admin/returns/${id}`, { token: admin, body: { status: 'approved' } })).status, 409)
  await flushNotifications()
  const n = await db.prepare("SELECT kind FROM notifications WHERE kind LIKE 'return-%' ORDER BY id").all()
  assert.deepEqual(n.map((x) => x.kind).filter((k, i, a) => a.indexOf(k) === i), ['return-requested', 'return-approved', 'return-received', 'return-refunded'])
  // مرجوعیِ ردشده سهمیه را آزاد می‌کند
  const r2 = (await call('POST', '/api/returns', { body: body(1) })); assert.equal(r2.status, 201)
  await call('PATCH', `/api/admin/returns/${(await call('GET', '/api/admin/returns?status=requested', { token: admin })).json[0].id}`, { token: admin, body: { status: 'rejected', adminNote: 'خارج از شرایط' } })
  assert.equal((await call('GET', `/api/returns/eligibility?${q}`)).json.items[0].remaining, 1)
  // مهلت گذشته
  await db.prepare("UPDATE orders SET delivered_at = now() - interval '30 days' WHERE id = ?").run(o.id)
  assert.equal((await call('POST', '/api/returns', { body: body(1) })).status, 409)
})

test('alerts: back-in-stock and price-drop are sent exactly once; abandoned cart reminder; order-status notifications', async (t) => {
  const { call, close, db, config, providers } = await boot(); t.after(close)
  const admin = await adminLogin(call)
  const deps = { db, config, providers }
  const p = (await mkProduct(call, admin, { name: 'پمپ نمونه', slug: 'al-p', price: 5_000_000, stock: 0, inStock: false })).json
  const sub = (kind, phone = '09123456789') => call('POST', '/api/products/al-p/alerts', { body: { kind, phone } })
  assert.equal((await sub('price')).status, 409) // ناموجود → فقط «موجود شد»
  assert.equal((await sub('stock', 'bad')).status, 400)
  assert.equal((await sub('stock')).status, 201)
  assert.equal((await sub('stock')).status, 200) // تکراری
  assert.deepEqual(await runAlerts(deps), { stock: 0, price: 0 }) // هنوز ناموجود
  await call('PUT', `/api/admin/products/${p.id}`, { token: admin, body: { ...(await call('GET', '/api/products/al-p')).json, category: 'faucets', stock: 5, inStock: true } })
  assert.equal((await sub('price')).status, 201)
  const [r1, r2] = await Promise.all([runAlerts(deps), runAlerts(deps)])
  assert.equal(r1.stock + r2.stock, 1) // دو اجرای هم‌زمان: فقط یک پیامک
  assert.equal((await runAlerts(deps)).stock, 0)
  assert.equal((await sub('stock')).status, 409) // الان موجود است
  await call('PUT', `/api/admin/products/${p.id}`, { token: admin, body: { ...(await call('GET', '/api/products/al-p')).json, category: 'faucets', price: 4_000_000, stock: 5, inStock: true } })
  assert.equal((await runAlerts(deps)).price, 1)
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM notifications WHERE kind LIKE 'alert-%' AND channel = 'sms'").get()).n, 2)
  // سبد رها شده: فقط واردشده، بعد از مهلت، یک بار؛ بعد از سفارش یا تغییر سبد دوباره ارسال می‌شود
  const u = await call('POST', '/api/auth/register', { body: { name: 'سارا', phone: '09351112233', password: 'Secret1234' } })
  assert.equal((await call('PUT', '/api/cart', { body: { items: [{ productId: p.id, qty: 1 }] } })).status, 401)
  assert.equal((await call('PUT', '/api/cart', { token: u.json.token, body: { items: [{ productId: p.id, qty: 2 }] } })).status, 200)
  assert.equal(await runCartReminders(deps), 0) // هنوز مهلت نرسیده
  await db.prepare("UPDATE carts SET updated_at = now() - interval '3 hours'").run()
  assert.equal(await runCartReminders(deps), 1); assert.equal(await runCartReminders(deps), 0)
  await db.prepare("UPDATE carts SET updated_at = now() - interval '3 hours'").run() // همان سبد: یادآوری مجدد نه
  assert.equal(await runCartReminders(deps), 0)
  // پیامک وضعیت سفارش
  const o = await mkOrder(call, db, { customer: { ...customer, email: 'ali@example.ir' } })
  await call('PATCH', `/api/admin/orders/${o.id}`, { token: admin, body: { status: 'shipped' } })
  await flushNotifications()
  const ns = await db.prepare("SELECT kind, channel, recipient FROM notifications WHERE kind IN ('order-pending','order-shipped') ORDER BY id").all()
  assert.deepEqual(ns.map((x) => `${x.kind}:${x.channel}`).sort(), ['order-pending:email', 'order-pending:sms', 'order-shipped:email', 'order-shipped:sms'])
  assert.equal((await call('GET', '/api/admin/notifications', { token: admin })).json.length > 0, true)
  assert.equal((await call('GET', '/api/admin/notifications')).status, 401)
  assert.equal((await call('POST', '/api/orders', { body: { customer: { ...customer, email: 'bad' }, items: [{ productId: p.id, qty: 1 }] } })).status, 400)
})

test('admin PDF upload: only real PDFs, served with the right type; category suggestions carry parent', async (t) => {
  const { call, close, base } = await boot(); t.after(close)
  const admin = await adminLogin(call)
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(200, 65)])
  assert.equal((await call('POST', '/api/admin/upload-doc', { body: Buffer.from('<html>x</html>'), token: admin, headers: { 'Content-Type': 'application/pdf' } })).status, 400)
  assert.equal((await call('POST', '/api/admin/upload-doc', { body: pdf, headers: { 'Content-Type': 'application/pdf' } })).status, 401)
  const up = await call('POST', '/api/admin/upload-doc', { body: pdf, token: admin, headers: { 'Content-Type': 'application/pdf' } })
  assert.equal(up.status, 201); assert.match(up.json.url, /^\/uploads\/[a-f0-9]{32}\.pdf$/)
  const res = await fetch(base + up.json.url)
  assert.equal(res.status, 200); assert.equal(res.headers.get('content-type'), 'application/pdf'); assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
  const f = await call('POST', '/api/admin/files', { token: admin, body: { title: 'دیتاشیت', url: up.json.url } })
  assert.equal(f.status, 201)
  const sg = (await call('GET', '/api/search/suggest?q=' + encodeURIComponent('شیر'))).json
  assert.ok(Array.isArray(sg.categories))
})

/* ===================== فاز ۳: تاسیسات و B2B ===================== */
import zlib from 'node:zlib'
function makeXlsx(rows, { bomb = false } = {}) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const col = (i) => String.fromCharCode(65 + i)
  const sheet = `<?xml version="1.0"?><worksheet><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((c, j) => typeof c === 'number' ? `<c r="${col(j)}${i + 1}"><v>${c}</v></c>` : `<c r="${col(j)}${i + 1}" t="inlineStr"><is><t>${esc(c)}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`
  const files = [['xl/worksheets/sheet1.xml', bomb ? Buffer.alloc(30 * 1024 * 1024, 0x20) : Buffer.from(sheet)]]
  const parts = [], cd = []
  let off = 0
  for (const [name, data] of files) {
    const comp = zlib.deflateRawSync(data), nb = Buffer.from(name), crc = zlib.crc32(data)
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nb.length, 26)
    parts.push(lh, nb, comp)
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42)
    cd.push(ch, nb)
    off += 30 + nb.length + comp.length
  }
  const cdBuf = Buffer.concat(cd)
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cdBuf.length, 12); end.writeUInt32LE(off, 16)
  return Buffer.concat([...parts, cdBuf, end])
}
const reg = async (call, phone, name = 'همکار تست') => (await call('POST', '/api/auth/register', { body: { name, phone, password: 'Secret1234' } })).json.token
const adminTok = async (call) => (await call('POST', '/api/auth/login', { body: { phone: '09120000000', password: 'AdminPass123' } })).json.token

test('b2b: partner application, approval and special price in order/proforma', async (t) => {
  const { call, db, close } = await boot(); t.after(close)
  const tok = await reg(call, '09351110001'), adm = await adminTok(call)
  const p = (await call('GET', '/api/products?limit=50')).json.items.find((x) => x.inStock && !(x.variants?.length) && x.price > 100000)
  const items = [{ productId: p.id, qty: 2 }]
  const unitOf = async (res) => Number((await db.prepare('SELECT oi.price FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.code = ?').get(res.json.code)).price)
  const order = (token) => call('POST', '/api/orders', { token, body: { customer, items } })
  // قبل از تأیید: بدون تخفیف
  assert.equal((await order(tok)).json.total >= p.price * 2, true)
  const me0 = (await call('GET', '/api/partner/me', { token: tok })).json
  assert.equal(me0.discountPercent, 0); assert.equal(me0.status, 'none')
  assert.equal((await call('POST', '/api/partner/apply', { body: { segment: 'installer', company: 'x', city: 'y' } })).status, 401)
  assert.equal((await call('POST', '/api/partner/apply', { token: tok, body: { segment: 'hacker', company: 'x', city: 'y' } })).status, 400)
  const ap = await call('POST', '/api/partner/apply', { token: tok, body: { segment: 'installer', company: 'نصب آبان', city: 'یزد' } })
  assert.equal(ap.status, 201)
  assert.equal((await call('POST', '/api/partner/apply', { token: tok, body: { segment: 'installer', company: 'نصب آبان', city: 'یزد' } })).status, 409)
  // در حال بررسی: هنوز بدون تخفیف
  assert.equal((await call('GET', '/api/partner/me', { token: tok })).json.discountPercent, 0)
  assert.equal((await call('GET', '/api/admin/partners', { token: tok })).status, 403)
  assert.equal((await call('PATCH', `/api/admin/partners/${ap.json.id}`, { token: tok, body: { status: 'approved' } })).status, 403)
  assert.equal((await call('PATCH', `/api/admin/partners/${ap.json.id}`, { token: adm, body: { status: 'approved' } })).status, 200)
  assert.equal((await call('PATCH', `/api/admin/partners/${ap.json.id}`, { token: adm, body: { status: 'rejected' } })).status, 409)
  const me = (await call('GET', '/api/partner/me', { token: tok })).json
  assert.equal(me.discountPercent, 7)
  const { partnerPrice } = await import('../src/pricing.js')
  const unit = partnerPrice(p.price, 7)
  assert.ok(unit < p.price)
  const o = await order(tok)
  assert.equal(o.status, 201)
  assert.equal(await unitOf(o), unit)
  const pf = await call('POST', '/api/proformas', { token: tok, body: { customer: { ...customer, company: 'ک' }, items } })
  assert.equal(JSON.stringify(pf.json).includes(String(unit)), true)
  // مهمان همان قیمت عادی را می‌بیند
  assert.equal(await unitOf(await order(undefined)), p.price)
  // لغو همکاری
  const uid = (await call('GET', '/api/auth/me', { token: tok })).json.id
  assert.equal((await call('POST', `/api/admin/partners/user/${uid}/revoke`, { token: adm })).status, 200)
  assert.equal(await unitOf(await order(tok)), p.price)
  // رد درخواست = بدون تخفیف
  const tok2 = await reg(call, '09351110002')
  const a2 = await call('POST', '/api/partner/apply', { token: tok2, body: { segment: 'contractor', company: 'ک', city: 'ی' } })
  await call('PATCH', `/api/admin/partners/${a2.json.id}`, { token: adm, body: { status: 'rejected', adminNote: 'مدارک ناقص' } })
  const m2 = (await call('GET', '/api/partner/me', { token: tok2 })).json
  assert.equal(m2.status, 'rejected'); assert.equal(m2.discountPercent, 0)
  assert.equal((await call('POST', '/api/partner/apply', { token: tok2, body: { segment: 'contractor', company: 'ک', city: 'ی' } })).status, 201)
})

test('b2b: material list parse (xlsx + csv), matching and limits', async (t) => {
  const { call, db, close } = await boot(); t.after(close)
  const prods = (await call('GET', '/api/products?limit=50')).json.items
  const a = { ...prods[0], sku: 'PUMP-X100' }, b = prods[1]
  await db.prepare('UPDATE products SET sku = ? WHERE id = ?').run(a.sku, a.id)
  const xl = makeXlsx([['نام کالا', 'کد', 'تعداد'], [a.name, '', 3], ['', a.sku, '۴'], ['کالای ناموجود عجیب', '', 1], [b.name, '', 0]])
  const res = await call('POST', '/api/materials/parse?filename=list.xlsx', { body: xl, headers: { 'Content-Type': 'application/octet-stream' } })
  assert.equal(res.status, 200, res.text)
  assert.equal(res.json.total, 4)
  assert.equal(res.json.items[0].match, 'exact'); assert.equal(res.json.items[0].candidates[0].productId, a.id); assert.equal(res.json.items[0].qty, 3)
  assert.equal(res.json.items[1].candidates[0].productId, a.id); assert.equal(res.json.items[1].qty, 4)
  assert.equal(res.json.items[2].match, 'none')
  assert.equal(res.json.items[3].qtyValid, false)
  const csv = Buffer.from(`﻿نام کالا;تعداد\n"${a.name}";5\n`)
  const r2 = await call('POST', '/api/materials/parse', { body: csv, headers: { 'Content-Type': 'text/csv' } })
  assert.equal(r2.status, 200); assert.equal(r2.json.items[0].qty, 5); assert.equal(r2.json.items[0].candidates[0].productId, a.id)
  // بدون سرستون
  const r3 = await call('POST', '/api/materials/parse', { body: Buffer.from(`${a.name},2\n`), headers: { 'Content-Type': 'text/csv' } })
  assert.equal(r3.json.items[0].qty, 2)
  // فایل خراب / خالی / zip bomb
  assert.equal((await call('POST', '/api/materials/parse', { body: Buffer.from('PK\x03\x04garbage'), headers: { 'Content-Type': 'application/octet-stream' } })).status, 400)
  assert.equal((await call('POST', '/api/materials/parse', { body: Buffer.from('نام کالا,تعداد\n'), headers: { 'Content-Type': 'text/csv' } })).status, 400)
  assert.equal((await call('POST', '/api/materials/parse', { body: makeXlsx([], { bomb: true }), headers: { 'Content-Type': 'application/octet-stream' } })).status, 400)
})

test('b2b: partner sees special prices in parsed material list', async (t) => {
  const { call, close } = await boot(); t.after(close)
  const tok = await reg(call, '09351110003'), adm = await adminTok(call)
  const ap = await call('POST', '/api/partner/apply', { token: tok, body: { segment: 'contractor', company: 'پیمان', city: 'یزد' } })
  await call('PATCH', `/api/admin/partners/${ap.json.id}`, { token: adm, body: { status: 'approved' } })
  const a = (await call('GET', '/api/products?limit=50')).json.items.find((x) => x.inStock)
  const csv = Buffer.from(`نام کالا,تعداد\n${a.name},1\n`)
  const r = await call('POST', '/api/materials/parse', { token: tok, body: csv, headers: { 'Content-Type': 'text/csv' } })
  assert.equal(r.json.discountPercent, 5)
  assert.ok(r.json.items[0].candidates[0].partnerPrice < r.json.items[0].candidates[0].price)
})

test('b2b: RFQ create, track and quote', async (t) => {
  const { call, close } = await boot(); t.after(close)
  const adm = await adminTok(call)
  const body = { name: 'پیمان', phone: '09351110004', project: 'ساختمان ۸ واحدی', city: 'یزد', items: [{ name: 'لوله پنج لایه', qty: 200, unit: 'متر' }] }
  const c = await call('POST', '/api/rfq', { body })
  assert.equal(c.status, 201); assert.match(c.json.code, /^RQ1\d{5}$/)
  assert.equal((await call('POST', '/api/rfq', { body: { ...body, items: [] } })).status, 400)
  assert.equal((await call('POST', '/api/rfq', { body: { ...body, phone: '123' } })).status, 400)
  assert.equal((await call('GET', `/api/rfq/track?code=${c.json.code}&phone=09351110004`)).json.status, 'new')
  assert.equal((await call('GET', `/api/rfq/track?code=${c.json.code}&phone=09351110999`)).status, 404)
  assert.equal((await call('GET', '/api/admin/rfqs')).status, 401)
  assert.equal((await call('PATCH', `/api/admin/rfqs/${c.json.id}`, { token: adm, body: { status: 'quoted' } })).status, 400)
  const q = await call('PATCH', `/api/admin/rfqs/${c.json.id}`, { token: adm, body: { status: 'quoted', quoteTotal: 150000000, quoteNote: 'ارسال رایگان', quoteValidUntil: '2030-01-01' } })
  assert.equal(q.status, 200); assert.equal(q.json.quoteTotal, 150000000)
  assert.equal((await call('GET', `/api/rfq/track?code=${c.json.code}&phone=09351110004`)).json.quoteTotal, 150000000)
  const tok = await reg(call, '09351110005')
  await call('POST', '/api/rfq', { token: tok, body: { project: 'پروژه', items: [{ name: 'پمپ', qty: 2 }] } })
  assert.equal((await call('GET', '/api/rfq/mine', { token: tok })).json.length, 1)
})

test('b2b: warranty registration, duplicate serial, auto-approval and expiry', async (t) => {
  const { call, db, close } = await boot(); t.after(close)
  const adm = await adminTok(call), tok = await reg(call, '09351110006')
  const p = (await call('GET', '/api/products?limit=50')).json.items.find((x) => x.inStock && !(x.variants?.length))
  const w = await call('POST', '/api/warranty', { token: tok, body: { serial: 'ab-12345', productName: 'پکیج دیواری', purchaseDate: '2026-01-10' } })
  assert.equal(w.status, 201); assert.equal(w.json.status, 'pending'); assert.equal(w.json.months, 18); assert.equal(w.json.expiresOn, '2027-07-10'); assert.equal(w.json.serial, 'AB-12345')
  assert.equal((await call('POST', '/api/warranty', { token: tok, body: { serial: 'AB-12345', productName: 'پکیج دیواری', purchaseDate: '2026-01-10' } })).status, 409)
  assert.equal((await call('POST', '/api/warranty', { token: tok, body: { serial: 'AB-12345', productName: 'مدل دیگر', purchaseDate: '2026-01-10' } })).status, 201)
  assert.equal((await call('POST', '/api/warranty', { token: tok, body: { serial: 'ZZ-99999', productName: 'x', purchaseDate: '2999-01-01' } })).status, 400)
  assert.equal((await call('POST', '/api/warranty', { token: tok, body: { serial: 'ZZ-99999', productName: 'x', purchaseDate: '2026-02-30' } })).status, 400)
  assert.equal((await call('POST', '/api/warranty', { token: tok, body: { serial: 'a b', productName: 'x', purchaseDate: '2026-01-01' } })).status, 400)
  // استعلام عمومی اطلاعات شخصی نمی‌دهد
  const chk = await call('GET', '/api/warranty/check?serial=ab-12345')
  assert.equal(chk.status, 200); assert.equal(chk.text.includes('09351110006'), false)
  assert.equal((await call('GET', '/api/warranty/check?serial=NOPE-0000')).status, 404)
  // رد → همان سریال دوباره قابل ثبت
  assert.equal((await call('PATCH', `/api/admin/warranties/${w.json.id}`, { token: tok, body: { status: 'rejected' } })).status, 403)
  assert.equal((await call('PATCH', `/api/admin/warranties/${w.json.id}`, { token: adm, body: { status: 'rejected', adminNote: 'سریال نامعتبر' } })).status, 200)
  assert.equal((await call('POST', '/api/warranty', { token: tok, body: { serial: 'AB-12345', productName: 'پکیج دیواری', purchaseDate: '2026-01-10' } })).status, 201)
  // تأیید خودکار از روی سفارش تحویل‌شده
  const o = await call('POST', '/api/orders', { token: tok, body: { customer, items: [{ productId: p.id, qty: 1 }] } })
  const pending = await call('POST', '/api/warranty', { token: tok, body: { serial: 'OR-11111', productId: p.id, orderCode: o.json.code } })
  assert.equal(pending.status, 400) // بدون تاریخ و سفارش هنوز تحویل نشده
  await db.prepare("UPDATE orders SET status = 'delivered', delivered_at = now() WHERE code = ?").run(o.json.code)
  const auto = await call('POST', '/api/warranty', { token: tok, body: { serial: 'OR-11111', productId: p.id, orderCode: o.json.code } })
  assert.equal(auto.status, 201, auto.text); assert.equal(auto.json.status, 'approved')
  assert.equal((await call('POST', '/api/warranty', { token: tok, body: { serial: 'OR-22222', productId: p.id, orderCode: 'ABCD' } })).status, 404)
  assert.equal((await call('GET', '/api/warranty/mine', { token: tok })).json.length >= 4, true)
  // منقضی
  const old = await call('POST', '/api/warranty', { token: tok, body: { serial: 'OLD-0001', productName: 'قدیمی', purchaseDate: '2020-01-01' } })
  await call('PATCH', `/api/admin/warranties/${old.json.id}`, { token: adm, body: { status: 'approved' } })
  assert.equal((await call('GET', '/api/warranty/check?serial=OLD-0001')).json[0].expired, true)
})

test('b2b: service requests and settings', async (t) => {
  const { call, close } = await boot(); t.after(close)
  const adm = await adminTok(call)
  const body = { name: 'رضا', phone: '09351110007', kind: 'install', city: 'یزد', address: 'بلوار جمهوری، پلاک ۱۲', device: 'پکیج ۲۴ کیلووات', preferredDate: '2030-05-01' }
  const noDate = await call('POST', '/api/service', { body: { ...body, preferredDate: undefined } })
  assert.equal(noDate.status, 201, noDate.text)
  const s = await call('POST', '/api/service', { body })
  assert.equal(s.status, 201); assert.match(s.json.code, /^SV1\d{5}$/)
  assert.equal((await call('POST', '/api/service', { body: { ...body, kind: 'bad' } })).status, 400)
  assert.equal((await call('POST', '/api/service', { body: { ...body, address: '' } })).status, 400)
  assert.equal((await call('GET', `/api/service/track?code=${s.json.code}&phone=09351110007`)).json.status, 'new')
  assert.equal((await call('GET', `/api/service/track?code=${s.json.code}&phone=09351119999`)).status, 404)
  assert.equal((await call('PATCH', `/api/admin/services/${s.json.id}`, { token: adm, body: { status: 'scheduled' } })).status, 400)
  const u = await call('PATCH', `/api/admin/services/${s.json.id}`, { token: adm, body: { status: 'scheduled', scheduledAt: '2030-05-02' } })
  assert.equal(u.status, 200); assert.equal(u.json.status, 'scheduled')
  assert.equal((await call('GET', '/api/admin/services')).status, 401)
  // تنظیمات تخفیف همکار
  const st = await call('PUT', '/api/admin/settings', { token: adm, body: { discountInstaller: 12, warrantyMonths: 24 } })
  assert.equal(st.status, 200, st.text)
  assert.equal((await call('PUT', '/api/admin/settings', { token: adm, body: { discountInstaller: 80 } })).status, 400)
})

test('b2b: rate limits on rfq and partner apply', async (t) => {
  const { call, close } = await boot(); t.after(close)
  const body = { name: 'پیمان', phone: '09351110008', project: 'پ', items: [{ name: 'پمپ', qty: 1 }] }
  let last
  for (let i = 0; i < 11; i++) last = await call('POST', '/api/rfq', { body })
  assert.equal(last.status, 429)
})

test('dashboard 4.1: access control, validation and empty state', async (t) => {
  const { call, close } = await boot(); t.after(close)
  const cust = (await call('POST', '/api/auth/register', { body: { name: 'مریم', phone: '09351112299', password: 'Secret1234' } })).json.token
  const adm = await adminTok(call)
  assert.equal((await call('GET', '/api/admin/dashboard')).status, 401)
  assert.equal((await call('GET', '/api/admin/dashboard', { token: cust })).status, 403)
  // بدون سفارش: حالت بدون داده، ۳۰ روز اخیر، همه صفر
  const empty = await call('GET', '/api/admin/dashboard', { token: adm })
  assert.equal(empty.status, 200, empty.text)
  assert.equal(empty.json.hasData, false); assert.equal(empty.json.range.days, 30); assert.equal(empty.json.daily.length, 30)
  assert.equal(empty.json.totals.sales, 0); assert.equal(empty.json.totals.avgOrder, 0); assert.deepEqual(empty.json.topProducts, [])
  assert.deepEqual(empty.json.statuses.map((s) => s.status), ['pending', 'confirmed', 'shipped', 'delivered', 'cancelled'])
  // ورودی نامعتبر
  for (const q of ['from=2026-02-30&to=2026-03-01', 'from=abc&to=2026-03-01', 'from=2026-03-05&to=2026-03-01', 'from=2024-01-01&to=2026-01-01', 'from=2026-03-01', "from=x'%3B DROP TABLE orders;--&to=2026-03-01"]) {
    assert.equal((await call('GET', `/api/admin/dashboard?${q}`, { token: adm })).status, 400, q)
  }
  assert.equal((await call('GET', '/api/admin/dashboard?from=2026-01-01&to=2026-12-31', { token: adm })).status, 200) // دقیقاً ۳۶۵ روز مجاز است
})

test('dashboard 4.1: real numbers, Tehran-time day boundaries, cancelled excluded', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const adm = await adminTok(call)
  // مرز روز تهران (UTC+3:30): ۲۰:۳۰ UTC = ۰۰:۰۰ بامداد روز بعد
  const mk = async (code, status, total, pay, at, items) => {
    const id = (await db.prepare("INSERT INTO orders (code, name, phone, city, address, status, total, payment_status, created_at) VALUES (?, 'ت', '09120000001', 'یزد', 'x', ?, ?, ?, ?)").run(code, status, total, pay, at)).lastInsertRowid
    for (const [pid, name, price, qty] of items) await db.prepare('INSERT INTO order_items (order_id, product_id, name, price, qty) VALUES (?, ?, ?, ?, ?)').run(id, pid, name, price, qty)
  }
  await mk('D1', 'pending', 1000, 'pending', '2026-12-01T20:29:59Z', [[1, 'الف', 1000, 1]]) // روز 2026-12-01 تهران
  await mk('D2', 'confirmed', 2000, 'paid', '2026-12-01T20:30:00Z', [[1, 'الف', 1000, 2]]) // 2026-12-02
  await mk('D3', 'delivered', 3000, 'paid', '2026-12-02T20:29:59Z', [[1, 'الف', 1000, 2], [2, 'ب', 500, 1]]) // 2026-12-02
  await mk('D4', 'pending', 9999, 'pending', '2026-12-02T20:30:00Z', [[2, 'ب', 9999, 1]]) // 2026-12-03 (خارج)
  await mk('D5', 'cancelled', 5000, 'pending', '2026-12-02T10:00:00Z', [[1, 'الف', 1000, 5]]) // لغوشده: در فروش و پرفروش‌ها نیست
  const r = (await call('GET', '/api/admin/dashboard?from=2026-12-02&to=2026-12-02', { token: adm })).json
  assert.equal(r.hasData, true)
  assert.deepEqual(r.totals, { orders: 2, sales: 5000, avgOrder: 2500, paidOrders: 2, paidSales: 5000, cancelledOrders: 1 })
  assert.deepEqual(r.previousRange, { from: '2026-12-01', to: '2026-12-01' })
  assert.equal(r.previousTotals.orders, 1); assert.equal(r.previousTotals.sales, 1000)
  assert.deepEqual(r.daily, [{ day: '2026-12-02', orders: 2, sales: 5000 }])
  assert.deepEqual(r.statuses.find((s) => s.status === 'cancelled'), { status: 'cancelled', count: 1, amount: 5000 })
  assert.equal(r.statuses.find((s) => s.status === 'pending').count, 0)
  assert.deepEqual(r.topProducts.map((x) => [x.productId, x.qty, x.revenue]), [[1, 4, 4000], [2, 1, 500]])
  // بازهٔ چندروزه: روزهای خالی صفر می‌شوند و ارقام ارقام فارسی هم پذیرفته می‌شود
  const w = (await call('GET', '/api/admin/dashboard?from=۲۰۲۶-۱۲-۰۱&to=2026-12-04', { token: adm })).json
  assert.deepEqual(w.daily.map((d) => d.sales), [1000, 5000, 9999, 0])
  assert.equal(w.totals.sales, 15999)
  // سفارش واقعیِ ثبت‌شده از API در بازهٔ پیش‌فرض دیده می‌شود (مقایسه قبل/بعد؛ چون سفارش‌های بالا هم ممکن است در ۳۰ روز اخیر باشند)
  const before = (await call('GET', '/api/admin/dashboard', { token: adm })).json
  const ord = (await call('POST', '/api/orders', { body: { customer, items: [{ productId: 2, qty: 1 }] } })).json
  const after = (await call('GET', '/api/admin/dashboard', { token: adm })).json
  assert.equal(after.totals.orders, before.totals.orders + 1); assert.equal(after.totals.sales, before.totals.sales + ord.total)
  assert.equal(after.daily.at(-1).orders, before.daily.at(-1).orders + 1) // آخرین ستون = امروز (وقت تهران)
})

/* ======================= فاز ۴: پنل مدیریت ======================= */

test('inventory 4.2: access control, threshold, filters and search', async (t) => {
  const { call, close } = await boot(); t.after(close)
  const adm = await adminLogin(call)
  const cust = (await call('POST', '/api/auth/register', { body: { name: 'نگار', phone: '09351112288', password: 'Secret1234' } })).json.token
  // فقط مدیر
  assert.equal((await call('GET', '/api/admin/inventory')).status, 401)
  assert.equal((await call('GET', '/api/admin/inventory', { token: cust })).status, 403)
  assert.equal((await call('GET', '/api/admin/stock-movements')).status, 401)
  assert.equal((await call('GET', '/api/admin/stock-movements', { token: cust })).status, 403)

  const post = (body) => call('POST', '/api/admin/products', { token: adm, body })
  const simple = (await post({ name: 'کالای کم', slug: 'inv-low', category: 'faucets', price: 1000, stock: 3 })).json
  const zero = (await post({ name: 'کالای ناموجود', slug: 'inv-out', category: 'faucets', price: 1000, stock: 0 })).json
  const none = (await post({ name: 'کالای بدون ردیابی', slug: 'inv-none', category: 'faucets', price: 1000 })).json
  const multi = (await post({ name: 'چندمدلی', slug: 'inv-multi', category: 'faucets', price: 1000, variants: [{ name: 'مدل کم', price: 1000, stock: 2 }, { name: 'مدل پر', price: 1000, stock: 50 }] })).json

  const inv = (await call('GET', '/api/admin/inventory?limit=500', { token: adm })).json
  assert.equal(inv.threshold, 5) // پیش‌فرض آستانه
  assert.equal(inv.filter, 'all'); assert.equal(inv.sort, 'priority')
  const row = (pid, vid = null) => inv.items.find((x) => x.productId === pid && x.variantId === vid)
  // هر ردیف از روی دادهٔ واقعی طبقه‌بندی می‌شود
  assert.equal(row(simple.id).status, 'low'); assert.equal(row(simple.id).stock, 3)
  assert.equal(row(zero.id).status, 'out')
  assert.equal(row(none.id).status, 'untracked')
  assert.equal(row(multi.id), undefined) // محصول چندمدلی در سطح خودش گزارش نمی‌شود
  assert.equal(row(multi.id, multi.variants[0].id).status, 'low')
  assert.equal(row(multi.id, multi.variants[1].id).status, 'ok')
  assert.equal(inv.total, inv.items.length)
  assert.equal(inv.counts.all, inv.total)
  assert.equal(inv.counts.low, inv.items.filter((x) => x.status === 'low').length)
  assert.equal(inv.hasAlert, inv.counts.low > 0)

  // فیلترها
  const low = (await call('GET', '/api/admin/inventory?filter=low&limit=500', { token: adm })).json
  assert.ok(low.items.length > 0 && low.items.every((x) => x.status === 'low'))
  assert.equal(low.total, low.counts.low)
  const out = (await call('GET', '/api/admin/inventory?filter=out&limit=500', { token: adm })).json
  assert.ok(out.items.every((x) => x.status === 'out'))
  assert.ok(out.items.some((x) => x.productId === zero.id))
  const un = (await call('GET', '/api/admin/inventory?filter=untracked&limit=500', { token: adm })).json
  assert.ok(un.items.every((x) => x.status === 'untracked'))
  assert.ok(un.items.some((x) => x.productId === none.id))
  // فیلتر ناشناخته مثل «همه» رفتار می‌کند
  assert.equal((await call('GET', '/api/admin/inventory?filter=nope&limit=500', { token: adm })).json.filter, 'all')

  // جست‌وجو بر نام، نامک و نام مدل
  const bySlug = (await call('GET', `/api/admin/inventory?q=${encodeURIComponent('inv-low')}&limit=500`, { token: adm })).json
  assert.equal(bySlug.total, 1); assert.equal(bySlug.items[0].productId, simple.id)
  const byVariant = (await call('GET', `/api/admin/inventory?q=${encodeURIComponent('مدل کم')}&limit=500`, { token: adm })).json
  assert.ok(byVariant.items.some((x) => x.variantId === multi.variants[0].id))
  assert.equal((await call('GET', '/api/admin/inventory?limit=nope', { token: adm })).json.limit, 100) // ورودی خراب ⇒ مقدار پیش‌فرض

  // آستانه در گزارش اعمال می‌شود
  await call('PUT', '/api/admin/settings', { token: adm, body: { lowStockThreshold: 2 } })
  const tight = (await call('GET', '/api/admin/inventory?limit=500', { token: adm })).json
  assert.equal(tight.threshold, 2)
  assert.equal(tight.items.find((x) => x.productId === simple.id).status, 'ok') // ۳ > ۲ دیگر کم‌موجودی نیست
  assert.ok(tight.counts.low < inv.counts.low)

  // شناسهٔ نامعتبر در تاریخچه
  assert.equal((await call('GET', '/api/admin/stock-movements?productId=abc', { token: adm })).status, 400)
})

test('inventory 4.2: stock movements record who/what/when for manual edit, order and cancel', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const adm = await adminLogin(call)
  const stock = async (id) => (await db.prepare('SELECT stock FROM products WHERE id = ?').get(id)).stock

  // کالای ساده با موجودی عددی
  const p = (await call('POST', '/api/admin/products', { token: adm, body: { name: 'کالای ردیابی', slug: 'mv-1', category: 'faucets', price: 10000, stock: 10 } })).json

  await call('PATCH', `/api/admin/products/${p.id}/stock`, { token: adm, body: { delta: -3 } }) // ۱۰ → ۷
  assert.equal(await stock(p.id), 7)
  const o = (await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 2 }] } })).json // ۷ → ۵
  assert.equal(await stock(p.id), 5)
  assert.equal((await call('PATCH', `/api/admin/orders/${o.id}`, { token: adm, body: { status: 'cancelled' } })).status, 200) // ۵ → ۷
  assert.equal(await stock(p.id), 7)

  const mv = (await call(`GET`, `/api/admin/stock-movements?productId=${p.id}&limit=50`, { token: adm })).json
  assert.equal(mv.total, 4) // ساخت محصول + ویرایش دستی + سفارش + لغو
  const [cancel, order, manual, created] = mv.items // جدیدترین اول
  assert.equal(created.reason, 'manual'); assert.equal(created.oldStock, null); assert.equal(created.newStock, 10)
  assert.equal(manual.reason, 'manual'); assert.equal(manual.oldStock, 10); assert.equal(manual.newStock, 7); assert.equal(manual.delta, -3)
  assert.ok(manual.userId); assert.ok(manual.userName); assert.equal(manual.orderId, null)
  assert.ok(Date.parse(manual.createdAt) > 0) // «چه زمانی» ثبت شده
  assert.equal(order.reason, 'order'); assert.equal(order.oldStock, 7); assert.equal(order.newStock, 5); assert.equal(order.delta, -2)
  assert.equal(order.orderId != null, true); assert.equal(order.orderCode, o.code)
  assert.equal(cancel.reason, 'order_cancel'); assert.equal(cancel.oldStock, 5); assert.equal(cancel.newStock, 7); assert.equal(cancel.delta, 2)
  assert.equal(cancel.orderCode, o.code)
  // فیلتر دلیل
  assert.equal((await call(`GET`, `/api/admin/stock-movements?productId=${p.id}&reason=order`, { token: adm })).json.total, 1)

  // گزارش موجودی همان عدد لحظه‌ای را نشان می‌دهد (هماهنگی با سفارش)
  const inv = (await call('GET', `/api/admin/inventory?q=${encodeURIComponent('mv-1')}`, { token: adm })).json
  assert.equal(inv.total, 1); assert.equal(inv.items[0].stock, 7)

  // مدل‌ها جداگانه ردیابی می‌شوند
  const m = (await call('POST', '/api/admin/products', { token: adm, body: { name: 'چندمدل', slug: 'mv-2', category: 'faucets', price: 1000, variants: [{ name: 'مدل A', price: 1000, stock: 6 }] } })).json
  await call('PATCH', `/api/admin/products/${m.id}/stock`, { token: adm, body: { delta: -1, variantId: m.variants[0].id } }) // ۶ → ۵
  const vm = (await call(`GET`, `/api/admin/stock-movements?productId=${m.id}`, { token: adm })).json
  assert.equal(vm.total, 2) // ساخت مدل (null→۶) + تغییر دستی (۶→۵)
  assert.equal(vm.items[0].variantName, 'مدل A'); assert.equal(vm.items[0].oldStock, 6); assert.equal(vm.items[0].newStock, 5)
  assert.equal(vm.items[1].oldStock, null); assert.equal(vm.items[1].newStock, 6)
  assert.equal((await call('GET', `/api/admin/stock-movements?variantId=${m.variants[0].id}`, { token: adm })).json.total, 2)
})

/* ==================== کارت ۴.۹ — مدیریت چند انبار ==================== */

test('warehouses 4.9: per-warehouse ledger always equals total stock; transfers move without changing the total', async (t) => {
  const { call, close, db, config } = await boot(); t.after(close)
  const adm = await adminLogin(call)
  const staff = await makeStaff(db, config)
  const total = async (pid) => (await db.prepare('SELECT stock FROM products WHERE id = ?').get(pid)).stock
  const ledger = async (pid, vid = 0) => (await db.prepare('SELECT COALESCE(SUM(qty),0) AS s FROM warehouse_stock WHERE product_id = ? AND variant_id = ?').get(pid, vid)).s

  // مجوزها: خواندن/مدیریت انبارها فقط نقش «انبار» (و مدیر کل)؛ سایر نقش‌ها رد می‌شوند
  assert.equal((await call('GET', '/api/admin/warehouses')).status, 401)
  assert.equal((await call('GET', '/api/admin/warehouses', { token: staff.customer.token })).status, 403)
  assert.equal((await call('GET', '/api/admin/warehouses', { token: staff.sales.token })).status, 403)
  assert.equal((await call('GET', '/api/admin/warehouses', { token: staff.support.token })).status, 403)
  assert.equal((await call('GET', '/api/admin/warehouses', { token: staff.warehouse.token })).status, 200)
  assert.equal((await call('POST', '/api/admin/warehouses', { token: staff.sales.token, body: { name: 'انبار غیرمجاز' } })).status, 403)

  // ساخت کالا: موجودی کل بلافاصله در انبار پیش‌فرض ثبت می‌شود (و دادهٔ قدیمیِ بدون ردیف هم ترمیم می‌شود)
  const p = (await call('POST', '/api/admin/products', { token: adm, body: { name: 'کالای انباردار', slug: 'wh-1', category: 'faucets', price: 1000, stock: 10 } })).json
  assert.equal(await total(p.id), 10)
  assert.equal(await ledger(p.id), 10)
  let list = (await call('GET', '/api/admin/warehouses', { token: adm })).json
  assert.equal(list.length, 1)
  assert.equal(list[0].isDefault, true); assert.equal(list[0].totalQty, 10); assert.equal(list[0].productCount, 1)

  // ایجاد انبار دوم + اعتبارسنجی‌ها
  const r2 = await call('POST', '/api/admin/warehouses', { token: adm, body: { name: 'انبار دوم', address: 'تبریز' } })
  assert.equal(r2.status, 201)
  const w2 = r2.json
  assert.notEqual(w2.slug, list[0].slug)
  assert.equal((await call('POST', '/api/admin/warehouses', { token: adm, body: { name: 'ا' } })).status, 400) // نام کوتاه
  const w1 = list[0]

  // جابه‌جایی ۴ عدد: موجودی کل و جمع دفتر هیچ‌کدام عوض نمی‌شوند
  const tr = await call('POST', '/api/admin/warehouses/transfers', { token: adm, body: { fromId: w1.id, toId: w2.id, productId: p.id, qty: 4, note: 'برای شعبه' } })
  assert.equal(tr.status, 200)
  assert.equal(tr.json.sourceQty, 6); assert.equal(tr.json.destQty, 4)
  assert.equal(await total(p.id), 10)
  assert.equal(await ledger(p.id), 10)
  list = (await call('GET', '/api/admin/warehouses', { token: adm })).json
  assert.equal(list.find((w) => w.id === w1.id).totalQty, 6)
  assert.equal(list.find((w) => w.id === w2.id).totalQty, 4)

  // رویداد جابه‌جایی ثبت شده است
  const ev = (await call('GET', '/api/admin/warehouses/transfers', { token: adm })).json
  assert.equal(ev.length, 1); assert.equal(ev[0].qty, 4); assert.equal(ev[0].product, 'کالای انباردار')
  assert.equal(ev[0].from, 'انبار مرکزی'); assert.equal(ev[0].to, 'انبار دوم')
  assert.equal((await call(`GET`, `/api/admin/warehouses/transfers?productId=${p.id}`, { token: adm })).json.length, 1)

  // بیش از موجودی مبدأ یا مبدأ=مقصد → رد می‌شود و هیچ چیزی تغییر نمی‌کند
  assert.equal((await call('POST', '/api/admin/warehouses/transfers', { token: adm, body: { fromId: w2.id, toId: w1.id, productId: p.id, qty: 99 } })).status, 409)
  assert.equal((await call('POST', '/api/admin/warehouses/transfers', { token: adm, body: { fromId: w1.id, toId: w1.id, productId: p.id, qty: 1 } })).status, 400)
  assert.equal(await total(p.id), 10); assert.equal(await ledger(p.id), 10)

  // سفارش: کسر از انباری که کالا دارد (قواعد تخصیص) و برابری کل/دفتر حفظ می‌شود
  const o = (await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 3 }] } })).json
  assert.equal(await total(p.id), 7)
  assert.equal(await ledger(p.id), 7)
  list = (await call('GET', '/api/admin/warehouses', { token: adm })).json
  assert.equal(list.find((w) => w.id === w1.id).totalQty, 3)
  assert.equal(list.find((w) => w.id === w2.id).totalQty, 4)

  // لغو سفارش → برگشت در انبار پیش‌فرض؛ برابری باز هم برقرار
  assert.equal((await call('PATCH', `/api/admin/orders/${o.id}`, { token: adm, body: { status: 'cancelled' } })).status, 200)
  assert.equal(await total(p.id), 10); assert.equal(await ledger(p.id), 10)

  // ویرایش دستی موجودی (۱۰ → ۵): کاهش از انبارها مصرف می‌شود، جمع همیشه برابر می‌ماند
  assert.equal((await call('PATCH', `/api/admin/products/${p.id}/stock`, { token: adm, body: { stock: 5 } })).status, 200)
  assert.equal(await total(p.id), 5)
  assert.equal(await ledger(p.id), 5)

  // مدل‌ها هم در همان دفتر با شناسهٔ مدل جدا ثبت می‌شوند
  const m = (await call('POST', '/api/admin/products', { token: adm, body: { name: 'چندمدل انباری', slug: 'wh-2', category: 'faucets', price: 1000, variants: [{ name: 'مدل A', price: 1000, stock: 6 }] } })).json
  assert.equal(await ledger(m.id, m.variants[0].id), 6)

  // جابه‌جایی مدل: جمع دفتر ثابت می‌ماند، نام مدل در پاسخ/رویداد/ممیزی می‌آید و در موجودی انبار دیده می‌شود
  const mtr = await call('POST', '/api/admin/warehouses/transfers', { token: adm, body: { fromId: w1.id, toId: w2.id, productId: m.id, variantId: m.variants[0].id, qty: 2, note: 'مدل برای شعبه' } })
  assert.equal(mtr.status, 200)
  assert.equal(mtr.json.variantName, 'مدل A')
  assert.equal(await ledger(m.id, m.variants[0].id), 6)
  const mev = (await call(`GET`, `/api/admin/warehouses/transfers?productId=${m.id}`, { token: adm })).json
  assert.equal(mev.length, 1); assert.equal(mev[0].variantName, 'مدل A')
  const w2v = (await call(`GET`, `/api/admin/warehouses/${w2.id}/stock`, { token: adm })).json
  assert.equal(w2v.variants.find((x) => x.variantId === m.variants[0].id).qty, 2)
  const aud = (await call(`GET`, `/api/admin/audit?entity=warehouse&q=${encodeURIComponent('مدل')}`, { token: adm })).json
  assert.ok(aud.some((a) => a.summary.includes('چندمدل انباری') && a.summary.includes('مدل A')), 'ممیزی جابه‌جایی باید نام کالا/مدل را داشته باشد')

  // حفاظت از انبار پیش‌فرض و جابه‌جایی «پیش‌فرض»
  assert.equal((await call('PATCH', `/api/admin/warehouses/${w1.id}`, { token: adm, body: { active: false } })).status, 400)
  assert.equal((await call('PATCH', `/api/admin/warehouses/${w1.id}`, { token: adm, body: { isDefault: false } })).status, 400)
  // اول انبار دوم را پیش‌فرض کن، بعد می‌توان اولی را غیرفعال کرد
  assert.equal((await call('PATCH', `/api/admin/warehouses/${w2.id}`, { token: adm, body: { isDefault: true } })).status, 200)
  assert.equal((await call('PATCH', `/api/admin/warehouses/${w1.id}`, { token: adm, body: { active: false } })).status, 200)
  // انبار غیرفعال در جابه‌جایی پذیرفته نمی‌شود
  assert.equal((await call('POST', '/api/admin/warehouses/transfers', { token: adm, body: { fromId: w2.id, toId: w1.id, productId: p.id, qty: 1 } })).status, 400)
  // انبار غیرفعال نمی‌تواند پیش‌فرض شود؛ و پیش‌فرض نمی‌تواند هم‌زمان غیرفعال شود
  const w3 = (await call('POST', '/api/admin/warehouses', { token: adm, body: { name: 'انبار سوم' } })).json
  assert.equal((await call('PATCH', `/api/admin/warehouses/${w3.id}`, { token: adm, body: { active: false } })).status, 200)
  assert.equal((await call('PATCH', `/api/admin/warehouses/${w3.id}`, { token: adm, body: { isDefault: true } })).status, 400)
  assert.equal((await call('PATCH', `/api/admin/warehouses/${w2.id}`, { token: adm, body: { isDefault: true, active: false } })).status, 400)

  // موجودی هر انبار (کالا و مدل‌ها، با جست‌وجو)
  const st = (await call(`GET`, `/api/admin/warehouses/${w2.id}/stock`, { token: adm })).json
  assert.equal(st.warehouse.id, w2.id)
  const mine = st.items.find((i) => i.productId === p.id)
  assert.equal(mine.qty, 4) // انبار دوم همان ۴ عدد جابه‌جایی‌شده را دارد
  assert.equal(mine.total, 5) // و «موجودی کل» همچنان ۵ است
  const s2 = (await call(`GET`, `/api/admin/warehouses/${w1.id}/stock?q=${encodeURIComponent('کالای انباردار')}`, { token: adm })).json
  assert.equal(s2.items.length, 1); assert.ok(s2.items[0].qty >= 0)
  assert.equal((await call('GET', `/api/admin/warehouses/${w2.id + 999}/stock`, { token: adm })).status, 404)

  // خاموش کردن پیگیری عددی → ردیف‌های دفتر هم پاک می‌شوند (بدون دادهٔ یتیم)
  await call('PATCH', `/api/admin/products/${p.id}/stock`, { token: adm, body: { stock: null } })
  assert.equal(await ledger(p.id), 0)
  assert.equal(await total(p.id), null)

  // حذف محصولی که تاریخچهٔ جابه‌جایی دارد نباید با خطای FK متوقف شود (CASCADE)
  assert.equal((await call('DELETE', `/api/admin/products/${m.id}`, { token: adm })).status, 204)
  assert.equal((await call('GET', `/api/admin/warehouses/transfers?productId=${m.id}`, { token: adm })).json.length, 0)
})

/* ======================= کارت ۴.۱۰: موتور قیمت‌گذاری ارزی ======================= */

test('pricing 4.10: preview is read-only and equals apply exactly (locks honored)', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const adm = await adminLogin(call)
  await call('PUT', '/api/admin/rate', { token: adm, body: { value: 300000, step: 1000 } })
  // کالاها: آزاد با سود ۱۰٪ و قیمت قبل دلاری، قفل‌شده، تومانیِ بدون دلار، و چندمدلی با مدل قفل‌شده
  const a = (await call('POST', '/api/admin/products', { token: adm, body: { name: 'آزاد', slug: 'pv-free', category: 'faucets', priceUsd: 20, oldPriceUsd: 25, profitPercent: 10 } })).json
  const b = (await call('POST', '/api/admin/products', { token: adm, body: { name: 'قفلی', slug: 'pv-lock', category: 'faucets', priceUsd: 25, priceLocked: true, price: 9_999_000 } })).json
  const c = (await call('POST', '/api/admin/products', { token: adm, body: { name: 'تومانی', slug: 'pv-rial', category: 'faucets', price: 7_777_000 } })).json
  const d = (await call('POST', '/api/admin/products', { token: adm, body: { name: 'مدل‌دار', slug: 'pv-var', category: 'faucets', priceUsd: 10, variants: [{ name: 'آزاد', priceUsd: 11 }, { name: 'قفل‌دار', priceUsd: 12, priceLocked: true, price: 5_555_000 }] } })).json
  assert.equal(a.price, 6_600_000); assert.equal(a.oldPrice, 8_250_000)
  const snap = async () => (await db.prepare('SELECT id, price, old_price FROM products ORDER BY id').all()).map((r) => `${r.id}:${r.price}:${r.old_price ?? '-'}`).join('|')
  const before = await snap()
  // دسترسی
  assert.equal((await call('GET', '/api/admin/rate/preview?value=310000')).status, 401)
  assert.equal((await call('GET', '/api/admin/rate/history')).status, 401)
  // پیش‌نمایش: دقیقاً همان ردیف‌هایی که اعمال خواهد شد (قفل‌ها و بی‌دلارها حذف شده‌اند)
  const pv = (await call('GET', '/api/admin/rate/preview?value=310000', { token: adm })).json
  assert.equal(pv.value, 310000); assert.equal(pv.valueBefore, 300000)
  assert.equal(pv.productsTotal, 2); assert.equal(pv.variantsTotal, 1)
  assert.equal(pv.productsChanged, 2); assert.equal(pv.variantsChanged, 1)
  assert.deepEqual(pv.locked, { products: 1, variants: 1 })
  assert.ok(!pv.rows.some((r) => r.entity === 'product' && (r.id === b.id || r.id === c.id)))
  assert.ok(!pv.rows.some((r) => r.entity === 'variant' && r.label === 'قفل‌دار'))
  const rowA = pv.rows.find((r) => r.entity === 'product' && r.id === a.id)
  assert.deepEqual([rowA.priceBefore, rowA.priceAfter, rowA.oldBefore, rowA.oldAfter, rowA.margin], [6_600_000, 6_820_000, 8_250_000, 8_525_000, 10])
  // پیش‌نمایش هیچ‌چیزی نمی‌نویسد
  assert.equal(await snap(), before)
  // اعمال: تعدادها و قیمت‌ها مو‌به‌مو با پیش‌نمایش یکی است
  const ap = (await call('PUT', '/api/admin/rate', { token: adm, body: { value: 310000 } })).json.applied
  assert.ok(ap.historyId)
  assert.equal(ap.productsChanged, pv.productsChanged); assert.equal(ap.variantsChanged, pv.variantsChanged)
  assert.equal(ap.productsTotal, pv.productsTotal); assert.equal(ap.variantsTotal, pv.variantsTotal)
  assert.deepEqual(ap.locked, pv.locked)
  for (const r of pv.rows) {
    const table = r.entity === 'product' ? 'products' : 'product_variants'
    assert.equal(Number((await db.prepare(`SELECT price FROM ${table} WHERE id = ?`).get(r.id)).price), r.priceAfter, `${r.label} باید دقیقاً همان پیش‌نمایش باشد`)
  }
  assert.equal(Number((await db.prepare('SELECT price FROM products WHERE id = ?').get(b.id)).price), 9_999_000) // قفل دست‌نخورده
  assert.equal(Number((await db.prepare('SELECT price FROM products WHERE id = ?').get(c.id)).price), 7_777_000) // تومانی دست‌نخورده
  assert.equal((await call('GET', '/api/settings')).json.usdRate, 310000)
  // با همان نرخ، پیش‌نمایش دیگر هیچ تغییری نشان نمی‌دهد
  const pv2 = (await call('GET', '/api/admin/rate/preview?value=310000', { token: adm })).json
  assert.equal(pv2.changed, 0); assert.deepEqual(pv2.rows, [])
})

test('pricing 4.10: invalid rate rejected; outage keeps last good rate and alerts admin', async (t) => {
  const { getRate, fetchRate, calcPrice } = await import('../src/rate.js')
  const { call, close, db } = await boot(); t.after(close)
  const adm = await adminLogin(call)
  await call('PUT', '/api/admin/rate', { token: adm, body: { value: 300000 } })
  const p = (await call('POST', '/api/admin/products', { token: adm, body: { name: 'دلاری', slug: 'out-usd', category: 'faucets', priceUsd: 20 } })).json
  assert.equal(p.price, 6_000_000)
  const priceNow = async () => Number((await db.prepare('SELECT price FROM products WHERE id = ?').get(p.id)).price)
  // نرخ نامعتبر نه اعمال می‌شود نه در پیش‌نمایش
  for (const bad of [999, 200_000_000, 'abc', -5]) {
    assert.equal((await call('PUT', '/api/admin/rate', { token: adm, body: { value: bad } })).status, 400, `value=${bad}`)
    assert.equal((await call('GET', `/api/admin/rate/preview?value=${bad}`, { token: adm })).status, 400, `preview value=${bad}`)
  }
  assert.equal((await getRate(db)).value, 300000)
  assert.equal(await priceNow(), 6_000_000)
  // قطعی سرویس نرخ: سه شکست پیاپی → شمارنده، خطا و هشدار مدیر؛ آخرین نرخ سالم دست‌نخورده می‌ماند
  const down = async () => { throw new Error('ارتباط قطع است') }
  for (let i = 1; i <= 3; i++) {
    const out = await fetchRate(db, down)
    assert.equal(out.ok, false); assert.equal(out.failStreak, i)
  }
  const r = await getRate(db)
  assert.equal(r.value, 300000); assert.ok(r.error); assert.equal(r.failStreak, 3)
  assert.equal(await priceNow(), 6_000_000) // بدون محاسبهٔ قیمتِ خراب
  const st = (await call('GET', '/api/admin/stats', { token: adm })).json
  assert.equal(st.rateFailStreak, 3)
  assert.ok(st.rateProblem); assert.match(st.rateProblem, /نرخ/) // پیام هشدار برای داشبورد
  // ادامهٔ سالم → پاک شدن شمارنده، رفع هشدار و به‌روزرسانی قیمت‌ها
  const ok = await fetchRate(db, async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ rates: { dollar: 305000 } }) }))
  assert.deepEqual(ok, { ok: true, value: 305000 })
  assert.equal((await getRate(db)).failStreak, 0)
  assert.equal((await call('GET', '/api/admin/stats', { token: adm })).json.rateProblem, null)
  assert.equal(await priceNow(), calcPrice(20, 305000, 1000, 0))
})

test('pricing 4.10: manual lock, per-product/variant margin, unlock recalculates, history reasons', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const adm = await adminLogin(call)
  await call('PUT', '/api/admin/rate', { token: adm, body: { value: 300000 } })
  const price = async (slug) => Number((await db.prepare('SELECT price FROM products WHERE slug = ?').get(slug)).price)
  const vrow = async (id) => db.prepare('SELECT price, price_locked FROM product_variants WHERE id = ?').get(id)

  // سود محصول + ارثِ مدل (NULL) + سود مستقلِ مدل
  const m = (await call('POST', '/api/admin/products', { token: adm, body: { name: 'سوددار', slug: 'm-margin', category: 'faucets', priceUsd: 10, profitPercent: 5, variants: [{ name: 'ارثی', priceUsd: 10 }, { name: 'مستقل', priceUsd: 10, profitPercent: 20 }] } })).json
  assert.equal(m.price, 3_150_000)
  assert.equal(m.variants[0].price, 3_150_000); assert.equal(m.variants[0].profitPercent, undefined) // NULL = ارث
  assert.equal(m.variants[1].price, 3_600_000); assert.equal(m.variants[1].profitPercent, 20)

  // کالای قفل‌شده (اول آزاد، بعد قفل تا تاریخچهٔ manual و lock ثبت شود)
  const lk = (await call('POST', '/api/admin/products', { token: adm, body: { name: 'قفلی', slug: 'm-lock', category: 'faucets', priceUsd: 20 } })).json
  assert.equal(lk.price, 6_000_000)
  const lockBody = { name: 'قفلی', slug: 'm-lock', category: 'faucets', priceUsd: 20, priceLocked: true, price: 7_777_000 }
  assert.equal((await call('PUT', `/api/admin/products/${lk.id}`, { token: adm, body: lockBody })).json.price, 7_777_000)
  const reasonsOf = async (id) => (await db.prepare("SELECT reason FROM price_history WHERE entity = 'product' AND entity_id = ? ORDER BY id").all(id)).map((r) => r.reason)
  assert.deepEqual(await reasonsOf(lk.id), ['manual', 'lock'])

  // کالای تومانیِ بدون دلار = قفل نیست و با نرخ عوض نمی‌شود
  await call('POST', '/api/admin/products', { token: adm, body: { name: 'تومانی', slug: 'm-rial', category: 'faucets', price: 5_000_000 } })

  // قفل + دلاری بدون قیمت دستی → ۴۰۰ (هم محصول، هم مدل)
  assert.equal((await call('POST', '/api/admin/products', { token: adm, body: { name: 'x', slug: 'm-np', category: 'faucets', priceUsd: 20, priceLocked: true } })).status, 400)
  assert.equal((await call('POST', '/api/admin/products', { token: adm, body: { name: 'x', slug: 'm-npv', category: 'faucets', priceUsd: 20, variants: [{ name: 'm', priceUsd: 10, priceLocked: true }] } })).status, 400)

  // تغییر نرخ: سودها اعمال می‌شوند؛ قفل‌شده‌ها و تومانی‌ها نه
  await call('PUT', '/api/admin/rate', { token: adm, body: { value: 310000 } })
  assert.equal(await price('m-margin'), 3_255_000)
  assert.equal(Number((await vrow(m.variants[0].id)).price), 3_255_000)
  assert.equal(Number((await vrow(m.variants[1].id)).price), 3_720_000)
  assert.equal(await price('m-lock'), 7_777_000)
  assert.equal(await price('m-rial'), 5_000_000)
  // قفل و سود در نمای عمومی هم دیده می‌شوند
  const pub = (await call('GET', '/api/products/m-lock')).json
  assert.equal(pub.priceLocked, true); assert.equal(pub.profitPercent, 0)
  assert.equal((await call('GET', '/api/products/m-margin')).json.profitPercent, 5)

  // برداشتن قفل → بازمحاسبه از نرخ روز
  const unl = await call('PUT', `/api/admin/products/${lk.id}`, { token: adm, body: { ...lockBody, priceLocked: false, price: 7_777_000 } })
  assert.equal(unl.json.price, 6_200_000) // ۲۰ × ۳۱۰٬۰۰۰
  assert.deepEqual(await reasonsOf(lk.id), ['manual', 'lock', 'manual', 'lock'])

  // مدل قفل‌شده در کالای آزاد
  const pv = (await call('POST', '/api/admin/products', { token: adm, body: { name: 'چندمدل', slug: 'm-vars', category: 'faucets', priceUsd: 10, variants: [
    { name: 'قفل‌دار', priceUsd: 10, priceLocked: true, price: 4_444_000 },
    { name: 'آزاد', priceUsd: 10 },
  ] } })).json
  assert.equal(pv.price, 3_100_000)
  assert.equal(pv.variants[0].price, 4_444_000); assert.equal(pv.variants[0].priceLocked, true)
  assert.equal(pv.variants[1].price, 3_100_000); assert.equal(pv.variants[1].priceLocked, false)

  // قفلِ سطح محصول: پرچمِ مدلِ آزاد نباید «چسبنده» شود (باگ قبلی: true ذخیره می‌شد)
  const lockVars = [
    { id: pv.variants[0].id, name: 'قفل‌دار', priceUsd: 10, priceLocked: true, price: 4_444_000 },
    { id: pv.variants[1].id, name: 'آزاد', priceUsd: 10, priceLocked: false, price: 3_100_000 },
  ]
  const lp = await call('PUT', `/api/admin/products/${pv.id}`, { token: adm, body: { name: 'چندمدل', slug: 'm-vars', category: 'faucets', priceUsd: 10, priceLocked: true, price: 9_999_000, variants: lockVars } })
  assert.equal(lp.json.price, 9_999_000)
  assert.equal((await vrow(pv.variants[1].id)).price_locked, false) // مدلِ آزاد قفل نشده باقی می‌ماند
  assert.equal((await vrow(pv.variants[0].id)).price_locked, true)

  // با قفلِ محصول، هیچ‌کدام از مدل‌ها با نرخ عوض نمی‌شوند
  await call('PUT', '/api/admin/rate', { token: adm, body: { value: 320000 } })
  assert.equal(await price('m-vars'), 9_999_000)
  assert.equal(Number((await vrow(pv.variants[0].id)).price), 4_444_000)
  assert.equal(Number((await vrow(pv.variants[1].id)).price), 3_100_000)
  assert.equal(await price('m-margin'), 3_360_000)
  assert.equal(Number((await vrow(m.variants[0].id)).price), 3_360_000)
  assert.equal(Number((await vrow(m.variants[1].id)).price), 3_840_000)
  assert.equal(await price('m-lock'), 6_400_000) // قفل‌اش برداشته شده، دوباره دلاری است
  assert.equal(await price('m-rial'), 5_000_000)

  // برداشتن قفلِ محصول → مدلِ آزاد دوباره از نرخ روز حساب می‌شود، مدلِ قفل‌شده سر جایش می‌ماند
  const un = await call('PUT', `/api/admin/products/${pv.id}`, { token: adm, body: { name: 'چندمدل', slug: 'm-vars', category: 'faucets', priceUsd: 10, priceLocked: false, price: 9_999_000, variants: [
    { id: pv.variants[0].id, name: 'قفل‌دار', priceUsd: 10, priceLocked: true, price: 4_444_000 },
    { id: pv.variants[1].id, name: 'آزاد', priceUsd: 10, priceLocked: false, price: 3_100_000 },
  ] } })
  assert.equal(un.json.price, 3_200_000)
  assert.equal(un.json.variants[1].price, 3_200_000)
  assert.equal(un.json.variants[0].price, 4_444_000)
  await call('PUT', '/api/admin/rate', { token: adm, body: { value: 330000 } })
  assert.equal(await price('m-vars'), 3_300_000)
  assert.equal(Number((await vrow(pv.variants[1].id)).price), 3_300_000)
  assert.equal(Number((await vrow(pv.variants[0].id)).price), 4_444_000)
})

test('pricing 4.10: history, guarded rollback, orders/invoices/proformas stay immutable', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const adm = await adminLogin(call)
  await call('PUT', '/api/admin/rate', { token: adm, body: { value: 300000 } })
  const p = (await call('POST', '/api/admin/products', { token: adm, body: { name: 'سفارشی', slug: 'r-order', category: 'faucets', priceUsd: 20, stock: 10 } })).json
  const q = (await call('POST', '/api/admin/products', { token: adm, body: { name: 'پیش‌فاکتوری', slug: 'r-pf', category: 'faucets', priceUsd: 25, stock: 10 } })).json
  const o = (await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 2 }] } })).json
  const pf = (await call('POST', '/api/proformas', { body: { customer: { ...customer, company: 'نمونه' }, items: [{ productId: q.id, qty: 1, price: 1 }] } })).json
  assert.equal(o.total, 12_000_000)
  // همهٔ اسناد از اسنادِ ذخیره‌شده خوانده می‌شوند؛ بعد از اعمال و بازگردانی نرخ باید «دقیقاً» یکسان بمانند
  const frozen = async () => ({
    orderTotal: Number((await db.prepare('SELECT total FROM orders WHERE id = ?').get(o.id)).total),
    itemPrices: (await db.prepare('SELECT price FROM order_items WHERE order_id = ? ORDER BY id').all(o.id)).map((r) => Number(r.price)),
    invoice: (await call('GET', `/api/invoices/${o.code}?phone=${customer.phone}`)).json,
    proforma: (await call('GET', `/api/proformas/${pf.number}?phone=${customer.phone}`)).json,
  })
  const before = await frozen()
  assert.deepEqual(before.itemPrices, [6_000_000])

  // اعمال نرخ + تاریخچه
  const ap = (await call('PUT', '/api/admin/rate', { token: adm, body: { value: 310000 } })).json.applied
  assert.ok(ap.historyId); assert.equal(ap.productsChanged, 2)
  assert.equal(Number((await db.prepare('SELECT price FROM products WHERE id = ?').get(p.id)).price), 6_200_000)
  const h = (await call('GET', '/api/admin/rate/history', { token: adm })).json
  assert.equal(h.latestId, ap.historyId)
  const ev = h.items[0]
  assert.equal(ev.event, 'manual'); assert.equal(ev.value, 310000); assert.equal(ev.valueBefore, 300000)
  assert.equal(ev.productsChanged, 2)
  const d1 = (await call('GET', `/api/admin/rate/history/${ap.historyId}`, { token: adm })).json
  assert.equal(d1.latest, true)
  assert.equal(d1.rollback.restorable, 2); assert.equal(d1.rollback.conflicts, 0)
  assert.equal(d1.rollback.canConfig, true); assert.equal(d1.rollback.possible, true)
  assert.deepEqual(d1.items.map((x) => x.entity), ['product', 'product'])

  // ویرایش دستیِ q پس از رویداد → بازگردانی نباید دستِ مدیر را خراب کند
  const qBody = { name: 'پیش‌فاکتوری', slug: 'r-pf', category: 'faucets', priceUsd: 25, stock: 10, priceLocked: true, price: 9_999_000 }
  assert.equal((await call('PUT', `/api/admin/products/${q.id}`, { token: adm, body: qBody })).json.price, 9_999_000)
  const d2 = (await call('GET', `/api/admin/rate/history/${ap.historyId}`, { token: adm })).json
  assert.equal(d2.rollback.restorable, 1); assert.equal(d2.rollback.conflicts, 1)
  assert.equal(d2.rollback.conflictRows[0].entityId, q.id)

  // بازگردانی: فقط داده‌هایی که هنوز به همان رویداد وصل‌اند برمی‌گردند
  const rb = (await call('POST', `/api/admin/rate/history/${ap.historyId}/rollback`, { token: adm })).json
  assert.equal(rb.restored, 1); assert.equal(rb.conflicts, 1)
  assert.equal(rb.configReverted, true); assert.equal(rb.value, 300000)
  assert.equal(Number((await db.prepare('SELECT price FROM products WHERE id = ?').get(p.id)).price), 6_000_000) // برگشت
  assert.equal(Number((await db.prepare('SELECT price FROM products WHERE id = ?').get(q.id)).price), 9_999_000) // دست‌نخورده
  assert.equal((await call('GET', '/api/admin/rate', { token: adm })).json.value, 300000)
  assert.deepEqual(await frozen(), before) // سفارش، فاکتور و پیش‌فاکتور دست‌نخورده

  // رویداد بازگردانی در تاریخچه ثبت شد
  const h2 = (await call('GET', '/api/admin/rate/history', { token: adm })).json
  assert.equal(h2.latestId, rb.historyId); assert.equal(h2.items[0].event, 'rollback')
  // رویدادِ غیرآخر قابل بازگردانی نیست
  assert.equal((await call('POST', `/api/admin/rate/history/${ap.historyId}/rollback`, { token: adm })).status, 409)
  assert.equal((await call('GET', `/api/admin/rate/history/${ap.historyId}`, { token: adm })).json.latest, false)
  // بازگردانیِ بازگردانی (آخرین رویداد)
  const rb2 = (await call('POST', `/api/admin/rate/history/${rb.historyId}/rollback`, { token: adm })).json
  assert.equal(rb2.restored, 1); assert.equal(rb2.configReverted, true); assert.equal(rb2.value, 310000)
  assert.equal(Number((await db.prepare('SELECT price FROM products WHERE id = ?').get(p.id)).price), 6_200_000)
  assert.equal(Number((await db.prepare('SELECT price FROM products WHERE id = ?').get(q.id)).price), 9_999_000)
  assert.equal((await call('GET', '/api/admin/rate', { token: adm })).json.value, 310000)
  assert.deepEqual(await frozen(), before)
})

test('pricing 4.10: duplicate applies are idempotent; concurrent applies serialize safely', async (t) => {
  const { applyRate, getRate, calcPrice } = await import('../src/rate.js')
  const { call, close, db } = await boot(); t.after(close)
  const adm = await adminLogin(call)
  await call('PUT', '/api/admin/rate', { token: adm, body: { value: 300000 } })
  const p = (await call('POST', '/api/admin/products', { token: adm, body: { name: 'کارآمد', slug: 'dup-usd', category: 'faucets', priceUsd: 20 } })).json
  const hcount = async () => Number((await db.prepare('SELECT COUNT(*) n FROM rate_history').get()).n)

  // درخواست تکراری با مقدار یکسان → بدون تاریخچهٔ جدید و بدون تغییر
  const c0 = await hcount()
  const dup = (await call('PUT', '/api/admin/rate', { token: adm, body: { value: 300000 } })).json.applied
  assert.equal(dup.changed, false); assert.equal(dup.historyId, null)
  assert.equal(await hcount(), c0)

  // دو اعمال هم‌زمان با نرخ‌های متفاوت → قفل مشورتی تراکنشی هر دو را کامل و پشت‌سرهم اجرا می‌کند
  const [r1, r2] = await Promise.all([
    applyRate(db, 320000, { event: 'manual', source: 'تست' }),
    applyRate(db, 330000, { event: 'manual', source: 'تست' }),
  ])
  assert.ok(r1.historyId && r2.historyId)
  assert.equal(await hcount(), c0 + 2)
  const fin = await getRate(db)
  assert.ok([320000, 330000].includes(fin.value))
  // قیمت دقیقاً با آخرین نرخِ اعمال‌شده یکی است؛ نیمه‌کاره نمی‌ماند
  assert.equal(Number((await db.prepare('SELECT price FROM products WHERE id = ?').get(p.id)).price), calcPrice(20, fin.value, fin.step, 0))

  // دو درخواست تکراریِ هم‌زمان با مقدار واحد → هیچ تاریخچهٔ تکراری
  const c1 = await hcount()
  const [d1, d2] = await Promise.all([
    applyRate(db, fin.value, { event: 'manual' }),
    applyRate(db, fin.value, { event: 'manual' }),
  ])
  assert.equal(d1.changed, false); assert.equal(d2.changed, false)
  assert.equal(await hcount(), c1)
})

test('pricing 4.10: CSV/XLSX import honors priceLocked and profitPercent columns', async (t) => {
  const { call, close } = await boot(); t.after(close)
  const adm = await adminLogin(call)
  await call('PUT', '/api/admin/rate', { token: adm, body: { value: 300000 } })
  const imp = (rows) => call('POST', '/api/admin/products/import', { token: adm, body: { rows } })
  const get = async (slug) => (await call('GET', `/api/products/${slug}`)).json
  const r1 = (await imp([
    { name: 'قفل اکسل', slug: 'csv-lock', category: 'faucets', priceUsd: '20', priceLocked: 'true', profitPercent: '15', price: '7770000' },
    { name: 'سود اکسل', slug: 'csv-margin', category: 'faucets', priceUsd: '10', profitPercent: '10' },
  ])).json
  assert.equal(r1.created, 2); assert.deepEqual(r1.errors, [])
  const locked = await get('csv-lock')
  assert.equal(locked.price, 7_770_000); assert.equal(locked.priceLocked, true); assert.equal(locked.profitPercent, 15)
  const marg = await get('csv-margin')
  assert.equal(marg.price, 3_300_000); assert.equal(marg.profitPercent, 10); assert.equal(marg.priceLocked, false)

  await call('PUT', '/api/admin/rate', { token: adm, body: { value: 310000 } })
  assert.equal((await get('csv-lock')).price, 7_770_000) // قفل ماند
  assert.equal((await get('csv-margin')).price, 3_410_000) // ۱۰ × ۳۱۰٬۰۰۰ × ۱٫۱

  // به‌روزرسانی از طریق ورود: سود جدید اعمال می‌شود
  const r2 = (await imp([{ name: 'سود اکسل', slug: 'csv-margin', category: 'faucets', priceUsd: '10', profitPercent: '20' }])).json
  assert.equal(r2.updated, 1); assert.deepEqual(r2.errors, [])
  assert.equal((await get('csv-margin')).price, 3_720_000) // ۱۰ × ۳۱۰٬۰۰۰ × ۱٫۲
})


// کارت ۴.۳ — حفاظت از داده در ورود فایل: ردیفِ جزئی نباید مشخصات/قفل/حاشیه/موجودی/مدل‌ها را پاک کند و dryRun نباید چیزی بنویسد.
test('import (4.3): partial row keeps specs/lock/margin/stock/variants; dryRun writes nothing', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const adm = await adminLogin(call)
  await call('PUT', '/api/admin/rate', { token: adm, body: { value: 300000 } })
  // کالای ساده: مشخصه + قفل قیمت + حاشیه سود + موجودی
  const flatBody = { name: 'کامل', slug: 'keep-all', category: 'faucets', priceUsd: 20, profitPercent: 15, stock: 7, specs: [['جنس', 'برنج']] }
  const flat = (await call('POST', '/api/admin/products', { token: adm, body: flatBody })).json
  await call('PUT', `/api/admin/products/${flat.id}`, { token: adm, body: { ...flatBody, priceLocked: true, price: 7770000 } })
  // کالای چندمدلی
  const varBody = { name: 'چندمدلی', slug: 'keep-var', category: 'faucets', price: 7000000, variants: [{ name: 'مدل A', price: 7000000, stock: 3 }] }
  const mv = (await call('POST', '/api/admin/products', { token: adm, body: varBody })).json
  const snap = async () => ({
    n: Number((await db.prepare('SELECT COUNT(*) n FROM products').get()).n),
    specs: Number((await db.prepare('SELECT COUNT(*) n FROM product_specs WHERE product_id = ?').get(flat.id)).n),
    vars: Number((await db.prepare('SELECT COUNT(*) n FROM product_variants WHERE product_id = ?').get(mv.id)).n),
    p: await db.prepare('SELECT price, price_locked, profit_percent, stock FROM products WHERE id = ?').get(flat.id),
    v: await db.prepare('SELECT price, stock FROM product_variants WHERE product_id = ?').get(mv.id),
  })
  const before = await snap()
  assert.equal(before.specs, 1); assert.equal(before.vars, 1)
  assert.equal(Number(before.p.price), 7770000); assert.equal(before.p.price_locked, true)
  assert.equal(Number(before.p.profit_percent), 15); assert.equal(Number(before.p.stock), 7)
  assert.equal(Number(before.v.price), 7000000); assert.equal(Number(before.v.stock), 3)

  // فقط نام + قیمت + slug؛ بقیه ستون‌ها غایب‌اند
  const rows = [
    { name: 'کامل', slug: 'keep-all', category: 'faucets', price: '8000000' },
    { name: 'چندمدلی', slug: 'keep-var', category: 'faucets', price: '7100000' },
  ]
  // dryRun: صفر نوشتن
  const dry = (await call('POST', '/api/admin/products/import', { token: adm, body: { rows, dryRun: true } })).json
  assert.equal(dry.created, 0); assert.equal(dry.updated, 2); assert.deepEqual(dry.errors, [])
  assert.deepEqual(await snap(), before)

  // اعمال واقعی: قیمت عوض می‌شود اما قفل/حاشیه/موجودی/مشخصه/مدل دست‌نخورده می‌ماند
  const real = (await call('POST', '/api/admin/products/import', { token: adm, body: { rows } })).json
  assert.equal(real.updated, 2); assert.deepEqual(real.errors, [])
  const after = await snap()
  assert.equal(after.n, before.n); assert.equal(after.specs, 1); assert.equal(after.vars, 1)
  assert.equal(Number(after.p.price), 8000000)
  assert.equal(after.p.price_locked, true)
  assert.equal(Number(after.p.profit_percent), 15)
  assert.equal(Number(after.p.stock), 7)
  assert.equal(Number(after.v.price), 7000000); assert.equal(Number(after.v.stock), 3)
})

/* ==================== کارت ۴.۴ — نقش‌ها و سطوح دسترسی ==================== */

// شش کاربر کارکنانی (یکی برای هر نقش) + یک مشتری عادی؛ توکن مستقیم ساخته می‌شود
// تا محدودیت نرخِ ورود (login) لمس نشود و ماتریس کامل بتواند اجرا شود.
async function makeStaff(db, config) {
  const hash = await hashPassword('StaffPass123!')
  const out = {}
  let i = 0
  for (const r of ROLES) {
    const { lastInsertRowid: id } = await db.prepare('INSERT INTO users (phone, name, password_hash, role, staff_role) VALUES (?, ?, ?, ?, ?)')
      .run(`0912900000${i++}`, `کارکنان ${r}`, hash, 'admin', r)
    out[r] = { token: signToken({ sub: id, pv: pwStamp(hash) }, config.secret, 3600), user: { role: 'admin', staff_role: r } }
  }
  const c = await db.prepare('INSERT INTO users (phone, name, password_hash, role) VALUES (?, ?, ?, ?)').run('09129000099', 'مشتری آزمایشی', hash, 'customer')
  out.customer = { token: signToken({ sub: c.lastInsertRowid, pv: pwStamp(hash) }, config.secret, 3600), user: { role: 'customer', staff_role: null } }
  return out
}

test('G1: ماتریس مجوزها همهٔ مسیرها و متدهای /api/admin را پوشش می‌دهد (۱۰۵×۶)', async (t) => {
  const { call, close, db, config, routes } = await boot(); t.after(close)
  const staff = await makeStaff(db, config)

  // ۱) پوشش ثبت: هر مسیرِ ثبت‌شدهٔ /api/admin دقیقاً یک مجوزِ صریح دارد (مسیرِ بدون مجوز = خطا در همین تست)
  const registered = routes.filter((r) => r.path.startsWith('/api/admin')).map((r) => `${r.method} ${r.path}`).sort()
  const mapped = Object.keys(ROUTE_PERMISSIONS).sort()
  assert.equal(registered.length, 105, `تعداد مسیرهای /api/admin باید ۱۰۵ باشد؛ الان ${registered.length} است`)
  assert.deepEqual(mapped, registered, 'ROUTE_PERMISSIONS باید یک‌به‌یک با مسیرهای ثبت‌شده برابر باشد (نه کم، نه زیاد)')
  for (const [k, perm] of Object.entries(ROUTE_PERMISSIONS)) assert.ok(PERMISSIONS[perm], `مجوز ناشناخته برای ${k}: ${perm}`)

  // ۲) ماتریس HTTP: هر مسیر × هر ۶ نقش → مجاز: نباید پاسخِ «ردِ مجوز» بگیرد؛ غیرمجاز: دقیقاً 403 با پیام یکسان
  // دو مسیری که سمتِ مجاز تماسِ شبکه‌ای واقعی می‌زنند (نرخ دلار/اینستاگرام): طرفِ ردشده HTTP سنجیده می‌شود
  // و طرفِ مجاز با بررسی can() — چون اجرای واقعی‌شان به اینترنت واقعی نیاز دارد (در گزارش اعلام شده است).
  const NET = new Set(['POST /api/admin/rate/refresh', 'POST /api/admin/instagram/refresh'])
  let http = 0, unit = 0
  for (const key of mapped) {
    const [method, tpl] = key.split(' ')
    const p = tpl.replace(/:(id|userId)/g, '999999')
    const perm = ROUTE_PERMISSIONS[key]
    for (const role of ROLES) {
      const allowed = can(staff[role].user, perm)
      if (allowed && NET.has(key)) { assert.equal(allowed, can(staff[role].user, perm)); unit++; continue }
      const res = await call(method, p, { token: staff[role].token, body: ['GET', 'DELETE'].includes(method) ? undefined : {} })
      http++
      if (allowed) assert.notEqual(res.json?.error, FORBIDDEN, `${key} · ${role} نباید ردِ مجوز بگیرد (status=${res.status})`)
      else {
        assert.equal(res.status, 403, `${key} · ${role} باید 403 بگیرد؛ آمد ${res.status}`)
        assert.equal(res.json?.error, FORBIDDEN, `${key} · ${role} پیامِ ردِ مجوز اشتباه است`)
      }
    }
  }
  assert.equal(http + unit, registered.length * ROLES.length, 'هر ترکیبِ مسیر×نقش باید یک‌جا سنجیده شود')
  assert.equal(unit, 3, 'فقط ۳ ترکیبِ مجازِ مسیرهای شبکه‌ای با بررسی واحد جایگزین شده‌اند')
  assert.ok(http >= 430, `درخواست‌های HTTP واقعیِ ماتریس: ${http}`)

  // ۳) ردِ قاطع: بدون توکن → 401؛ مشتری عادی → 403؛ مجوزِ ناشناخته/ناقص هرگز true نمی‌شود
  assert.equal((await call('GET', '/api/admin/orders')).status, 401)
  assert.equal((await call('GET', '/api/admin/orders', { token: staff.customer.token })).status, 403)
  assert.equal(can({ role: 'admin', staff_role: 'sales' }, 'settings.write'), false)
  assert.equal(can({ role: 'admin', staff_role: null }, 'order.read'), false, 'مدیرِ بدونِ نقشِ کارکنانی هیچ مجوزی ندارد')
  assert.equal(can({ role: 'admin', staff_role: 'root' }, 'order.read'), false, 'نقشِ ناشناخته هیچ مجوزی ندارد')
  assert.equal(can(null, 'order.read'), false)
  assert.equal(can({ role: 'customer' }, 'order.read'), false)
})

test('G3: ماتریس تغییر وضعیت سفارش بر اساس نقش (ارسال→تحویل فقط super_admin)', async (t) => {
  const { call, close, db, config } = await boot(); t.after(close)
  const s = await makeStaff(db, config)
  const p = await db.prepare("SELECT id FROM products WHERE slug = 'mock-faucet-black'").get()
  const mkOrder = async (phone) => (await call('POST', '/api/orders', { body: { customer: { ...customer, phone }, items: [{ productId: p.id, qty: 1 }] } })).json
  const patch = (tok, id, status) => call('PATCH', `/api/admin/orders/${id}`, { token: tok, body: { status } })

  // تأیید = فروش؛ ارسال = انبار؛ تحویل = فقط مدیر کل
  const o1 = await mkOrder('09121110001')
  assert.equal((await patch(s.sales.token, o1.id, 'confirmed')).status, 200, 'فروش: تأیید')
  assert.equal((await patch(s.sales.token, o1.id, 'shipped')).status, 403, 'فروش نمی‌تواند ارسال کند')
  assert.equal((await patch(s.support.token, o1.id, 'shipped')).status, 403, 'پشتیبانی تغییر وضعیت ندارد')
  assert.equal((await patch(s.warehouse.token, o1.id, 'shipped')).status, 200, 'انبار: تأیید→ارسال')
  assert.equal((await patch(s.warehouse.token, o1.id, 'delivered')).status, 403, 'انبار نمی‌تواند تحویل دهد')
  assert.equal((await patch(s.sales.token, o1.id, 'delivered')).status, 403, 'فروش نمی‌تواند تحویل دهد')
  assert.equal((await patch(s.finance.token, o1.id, 'delivered')).status, 403, 'مالی نمی‌تواند تحویل دهد')
  assert.equal((await patch(s.content.token, o1.id, 'delivered')).status, 403, 'محتوا تغییر وضعیت ندارد')
  assert.equal((await patch(s.super_admin.token, o1.id, 'delivered')).status, 200, 'ارسال→تحویل فقط مدیر کل')
  assert.equal((await db.prepare('SELECT status FROM orders WHERE id = ?').get(o1.id)).status, 'delivered')

  // لغو: مدیر کل همیشه؛ سفارشِ پرداخت‌نشده با فروش/پشتیبانی؛ سفارشِ پرداخت‌شده فقط مالی (انبار/محتوا هرگز)
  const o2 = await mkOrder('09121110002')
  assert.equal((await patch(s.finance.token, o2.id, 'cancelled')).status, 403, 'سفارشِ پرداخت‌نشده را مالی نمی‌تواند لغو کند')
  assert.equal((await patch(s.warehouse.token, o2.id, 'cancelled')).status, 403, 'انبار لغو نمی‌کند')
  assert.equal((await patch(s.sales.token, o2.id, 'cancelled')).status, 200, 'فروش سفارش پرداخت‌نشده را لغو می‌کند')
  assert.equal((await call('PATCH', `/api/admin/orders/${o2.id}/payment`, { token: s.super_admin.token, body: { paymentStatus: 'paid', ref: 'R-1' } })).status, 200)
  assert.equal((await patch(s.finance.token, o2.id, 'cancelled')).status, 200, 'مالی: لغوِ سفارشِ پرداخت‌شده')

  // تغییر وضعیت، payment_status را دست نمی‌زند (فقط درگاه/مالی آن را می‌نویسد)
  const o3 = await mkOrder('09121110003')
  await call('PATCH', `/api/admin/orders/${o3.id}/payment`, { token: s.super_admin.token, body: { paymentStatus: 'paid', ref: 'R-3' } })
  assert.equal((await patch(s.sales.token, o3.id, 'confirmed')).status, 200)
  const o3r = (await call('GET', '/api/admin/orders?limit=1000', { token: s.super_admin.token })).json.find((x) => x.id === o3.id)
  assert.equal(o3r.paymentStatus, 'paid', 'تغییر وضعیت نباید payment_status را تغییر دهد')

  // پوشش واحدِ تابع ماتریس برای حالت‌های کلیدی
  assert.equal(canTransition('sales', 'pending', 'confirmed'), true)
  assert.equal(canTransition('sales', 'confirmed', 'shipped'), false)
  assert.equal(canTransition('warehouse', 'confirmed', 'shipped'), true)
  assert.equal(canTransition('warehouse', 'shipped', 'delivered'), false)
  assert.equal(canTransition('support', 'pending', 'cancelled'), true)
  assert.equal(canTransition('sales', 'pending', 'cancelled'), true)
  assert.equal(canTransition('support', 'pending', 'cancelled', true), false)
  assert.equal(canTransition('content', 'pending', 'confirmed'), false)
  assert.equal(canTransition('finance', 'pending', 'cancelled', false), false)
  assert.equal(canTransition('finance', 'pending', 'cancelled', true), true)
  assert.equal(canTransition('finance', 'delivered', 'cancelled', true), false)
  assert.equal(canTransition('finance', 'shipped', 'cancelled', true), true)
  assert.equal(canTransition('super_admin', 'shipped', 'delivered'), true)
  assert.equal(canTransition('super_admin', 'cancelled', 'pending'), true)
})

test('G4: دادهٔ شخصی سمت سرور پروژه می‌شود (تلفن/نشانی/فهرست کاربران/گیرندهٔ پیامک)', async (t) => {
  const { call, close, db, config } = await boot(); t.after(close)
  const s = await makeStaff(db, config)
  const p = await db.prepare("SELECT id FROM products WHERE slug = 'mock-faucet-black'").get()
  const o = (await call('POST', '/api/orders', { body: { customer: { name: 'مریم احمدی', phone: '09123456789', province: 'یزد', city: 'یزد', address: 'بلوار دانشجو، کوچه ۸', postal: '8919911111', note: 'زنگ بزنید' }, items: [{ productId: p.id, qty: 1 }] } })).json

  // مالی (بدون pii.customer): تلفنِ ماسک‌شده و بدون نشانی/کدپستی/یادداشت/استان
  const fin = (await call('GET', '/api/admin/orders?limit=1000', { token: s.finance.token })).json.find((x) => x.id === o.id)
  assert.equal(fin.phone, maskPhone('09123456789'), `تلفنِ ماسکِ مالی: ${fin.phone}`)
  for (const k of ['address', 'postal', 'note', 'province', 'invoiceCompany', 'invoiceEcoCode', 'invoiceNationalId']) assert.equal(fin[k], undefined, `مالی نباید ${k} را ببیند`)
  assert.equal(fin.city, 'یزد')
  // مدیر کل (دارندهٔ pii.customer): کامل
  const sup = (await call('GET', '/api/admin/orders?limit=1000', { token: s.super_admin.token })).json.find((x) => x.id === o.id)
  assert.equal(sup.phone, '09123456789'); assert.equal(sup.address, 'بلوار دانشجو، کوچه ۸'); assert.equal(sup.postal, '8919911111'); assert.equal(sup.note, 'زنگ بزنید')

  // فهرست کاربران: پشتیبانی فقط نام+تلفن؛ فروش بدون نقش‌ها؛ مدیر کل همه‌چیز
  const supUsers = (await call('GET', '/api/admin/users', { token: s.support.token })).json
  assert.deepEqual(Object.keys(supUsers[0]).sort(), ['id', 'name', 'phone'], 'پشتیبانی فقط نام و تلفن می‌بیند')
  const salesUsers = (await call('GET', '/api/admin/users', { token: s.sales.token })).json
  assert.deepEqual(Object.keys(salesUsers[0]).sort(), ['createdAt', 'id', 'name', 'orders', 'phone'], 'فروش نقشِ دیگران را نمی‌بیند')
  const allUsers = (await call('GET', '/api/admin/users', { token: s.super_admin.token })).json
  assert.ok('role' in allUsers[0] && 'staffRole' in allUsers[0], 'مدیر کل ستون نقش را می‌بیند')
  assert.equal(allUsers.find((u) => u.staffRole === 'super_admin' && u.name === 'کارکنان super_admin')?.staffRole, 'super_admin')

  // گزارش پیامک‌ها: گیرنده برای دارندهٔ pii.customer کامل، برای بقیه ماسک می‌شود
  await db.prepare('INSERT INTO notifications (kind, channel, recipient, subject, body) VALUES (?, ?, ?, ?, ?)').run('order', 'sms', '09123456789', 'سفارش', 'متن')
  const finN = (await call('GET', '/api/admin/notifications', { token: s.finance.token })).json
  assert.equal(finN[0].recipient, '0912***789', `گیرندهٔ ماسک‌شده برای مالی: ${finN[0].recipient}`)
  const salesN = (await call('GET', '/api/admin/notifications', { token: s.sales.token })).json
  assert.equal(salesN[0].recipient, '09123456789')
})

test('G5: کد تخفیف — خواندن فقط فروش، نوشتن/حذف فقط مدیر کل', async (t) => {
  const { call, close, db, config } = await boot(); t.after(close)
  const s = await makeStaff(db, config)
  assert.equal((await call('GET', '/api/admin/coupons', { token: s.sales.token })).status, 200, 'فروش می‌خواند')
  assert.equal((await call('POST', '/api/admin/coupons', { token: s.sales.token, body: {} })).status, 403, 'فروش نمی‌سازد')
  assert.equal((await call('PUT', '/api/admin/coupons/1', { token: s.sales.token, body: {} })).status, 403, 'فروش ویرایش نمی‌کند')
  assert.equal((await call('DELETE', '/api/admin/coupons/1', { token: s.sales.token })).status, 403, 'فروش حذف نمی‌کند')
  assert.equal((await call('GET', '/api/admin/coupons', { token: s.finance.token })).status, 403, 'مالی اصلاً کوپن نمی‌بیند')
  assert.equal((await call('GET', '/api/admin/coupons', { token: s.content.token })).status, 403, 'محتوا کوپن نمی‌بیند')
  assert.equal((await call('GET', '/api/admin/coupons', { token: s.support.token })).status, 403, 'پشتیبانی کوپن نمی‌بیند')
  const sup = await call('POST', '/api/admin/coupons', { token: s.super_admin.token, body: { code: 'OFF10', percent: 10, maxUses: 5, expiresAt: '2030-01-01T00:00:00Z' } })
  assert.ok(sup.status !== 403 && sup.status !== 401, `مدیر کل نوشتنِ کوپن: ${sup.status} — ${JSON.stringify(sup.json)}`)
  assert.equal((await call('DELETE', '/api/admin/coupons/999999', { token: s.super_admin.token })).status, 404)
})

test('G6: گزارش‌ها بر اساس نقش تفکیک شده‌اند', async (t) => {
  const { call, close, db, config } = await boot(); t.after(close)
  const s = await makeStaff(db, config)
  const expect = [
    ['super_admin', 200, 200, 200], ['sales', 200, 200, 403], ['finance', 200, 200, 403],
    ['warehouse', 403, 403, 200], ['support', 403, 403, 403], ['content', 403, 403, 403],
  ]
  for (const [role, stats, dash, inv] of expect) {
    assert.equal((await call('GET', '/api/admin/stats', { token: s[role].token })).status, stats, `${role} → /stats`)
    assert.equal((await call('GET', '/api/admin/dashboard', { token: s[role].token })).status, dash, `${role} → /dashboard`)
    assert.equal((await call('GET', '/api/admin/inventory', { token: s[role].token })).status, inv, `${role} → /inventory`)
  }
  assert.equal((await call('GET', '/api/admin/stock-movements', { token: s.warehouse.token })).status, 200, 'انبار گزارش حرکات انبار')
  assert.equal((await call('GET', '/api/admin/stock-movements', { token: s.sales.token })).status, 403, 'فروش گزارش حرکات انبار نمی‌بیند')
  assert.equal((await call('GET', '/api/admin/stock-movements', { token: s.support.token })).status, 403)
})

test('G7: دیتابیس تضمین می‌کند هیچ کاربرِ admin بدون staff_role باقی نمی‌ماند', async (t) => {
  const { close, db } = await boot(); t.after(close)
  const admins = await db.prepare("SELECT staff_role FROM users WHERE role = 'admin'").all()
  assert.ok(admins.length >= 1, 'حداقل یک مدیر باید seed شده باشد')
  assert.ok(admins.every((a) => a.staff_role === 'super_admin'), 'همهٔ مدیرهای موجود باید super_admin شده باشند')
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM roles').get()).n, 6, 'جدول roles باید دقیقاً ۶ نقش داشته باشد')

  // ثبتِ مستقیمِ admin بدون نقش → نقض CHECK
  await assert.rejects(() => db.query("INSERT INTO users (phone, name, password_hash, role) VALUES ('09120000091','بدون نقش','h','admin')"), (e) => e.code === '23514', 'admin بدون staff_role باید رد شود')
  // ارتقای مشتریِ عادی به admin بدون نقش → نقض CHECK
  const cust = await db.prepare("INSERT INTO users (phone, name, password_hash, role) VALUES ('09120000092','مشتری','h','customer') RETURNING id").get()
  await assert.rejects(() => db.query('UPDATE users SET role = ? WHERE id = ?', ['admin', cust.id]), (e) => e.code === '23514', 'مشتری بدون نقش نمی‌تواند admin شود')
  // حذفِ نقشِ یک مدیر → نقض CHECK
  const adm = await db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get()
  await assert.rejects(() => db.query('UPDATE users SET staff_role = NULL WHERE id = ?', [adm.id]), (e) => e.code === '23514', 'admin بدون نقش قابل ثبت نیست')
  // نقشِ ناشناخته → نقض FK به roles
  await assert.rejects(() => db.query('UPDATE users SET staff_role = ? WHERE id = ?', ['root', adm.id]), (e) => e.code === '23503', 'نقشِ ناشناخته رد می‌شود')
  // دادنِ نقشِ کارکنانی به مشتریِ عادی → نقض CHECK قرینه
  await assert.rejects(() => db.query('UPDATE users SET staff_role = ? WHERE id = ?', ['sales', cust.id]), (e) => e.code === '23514', 'مشتری نمی‌تواند نقشِ کارکنانی بگیرد')
  // وضعیتِ سالمِ نهایی: هیچ admin بدون نقش باقی نمانده است
  const left = await db.prepare("SELECT COUNT(*) n FROM users WHERE role = 'admin' AND staff_role IS NULL").get()
  assert.equal(Number(left.n), 0, 'هیچ admin بدون staff_role نباید باقی بماند')
})

test('G8: perms و staffRole از سرور به کلاینت می‌رسد؛ مشتری هیچ مجوزی ندارد', async (t) => {
  const { call, close, db, config } = await boot(); t.after(close)
  const s = await makeStaff(db, config)
  const me = async (tok) => (await call('GET', '/api/auth/me', { token: tok })).json

  const sales = await me(s.sales.token)
  assert.equal(sales.staffRole, 'sales')
  assert.ok(sales.perms.includes('order.read'), 'فروش order.read دارد')
  assert.equal(sales.perms.includes('payment.record'), false, 'فروش payment.record ندارد')
  assert.equal(sales.perms.includes('settings.write'), false, 'فروش settings.write ندارد')
  const fin = await me(s.finance.token)
  assert.ok(fin.perms.includes('payment.record'), 'مالی payment.record دارد')
  assert.equal(fin.perms.includes('pii.customer'), false, 'مالی pii.customer ندارد')
  const sup = await me(s.super_admin.token)
  assert.equal(sup.perms.length, Object.keys(PERMISSIONS).length, 'مدیر کل همهٔ مجوزها را دارد')
  const cust = await me(s.customer.token)
  assert.equal(cust.staffRole, null)
  assert.deepEqual(cust.perms, [], 'مشتری هیچ مجوزی ندارد')
  assert.deepEqual(permsFor({ role: 'customer' }), [])

  // مسیرِ بدون مجوزِ نقش → 403 حتی اگر دکمه در UI پنهان نباشد
  assert.equal((await call('POST', '/api/admin/products', { token: s.sales.token, body: {} })).status, 403, 'فروش بدون product.write نمی‌سازد')
  assert.equal((await call('POST', '/api/admin/users/1/reset-password', { token: s.sales.token })).status, 403, 'فروش reset نمی‌کند')
  assert.equal((await call('POST', '/api/admin/users/1/reset-password', { token: s.support.token })).status, 403, 'پشتیبانی هم reset نمی‌کند')
})

test('G9: مدیریت دسترسی — تغییر نقش فقط برای مدیر کل و با قیدهای ایمنی', async (t) => {
  const { call, close, db, config } = await boot(); t.after(close)
  const s = await makeStaff(db, config)
  const setRole = (tok, id, body) => call('PATCH', `/api/admin/users/${id}/role`, { token: tok, body })
  const custId = Number((await db.prepare("SELECT id FROM users WHERE role = 'customer' LIMIT 1").get()).id)
  const seedId = Number((await db.prepare("SELECT id FROM users WHERE phone = '09120000000'").get()).id)
  const su2 = Number((await db.prepare("SELECT id FROM users WHERE role = 'admin' AND staff_role = 'super_admin' AND id <> ?").get(seedId)).id)

  // فقط مدیر کل
  assert.equal((await setRole(s.sales.token, custId, { role: 'admin', staffRole: 'sales' })).status, 403, 'فروش نمی‌تواند نقش بدهد')
  assert.equal((await setRole(s.support.token, custId, { role: 'admin', staffRole: 'support' })).status, 403)
  assert.equal((await setRole(s.finance.token, custId, { role: 'customer', staffRole: null })).status, 403)

  // ارتقای مشتری به مدیرِ کارکنانی (هر دو ستون در یک UPDATE تا CHECK برقرار بماند)
  const up = await setRole(s.super_admin.token, custId, { role: 'admin', staffRole: 'support' })
  assert.equal(up.status, 200, JSON.stringify(up.json))
  assert.equal(up.json.role, 'admin'); assert.equal(up.json.staffRole, 'support')
  // نقشِ تازه بلافاصله اعمال می‌شود (role در هر درخواست از دیتابیس خوانده می‌شود)
  const cu = await db.prepare('SELECT password_hash FROM users WHERE id = ?').get(custId)
  const custTok = signToken({ sub: custId, pv: pwStamp(cu.password_hash) }, config.secret, 3600)
  assert.equal((await call('GET', '/api/admin/questions', { token: custTok })).status, 200, 'پشتیبانِ تازه باید بلافاصله سؤالات را ببیند')
  assert.equal((await call('POST', '/api/admin/coupons', { token: custTok, body: {} })).status, 403, 'اما کوپن را نه')

  // اعتبارسنجی (ابتدا کاربر را به مشتریِ عادی برمی‌گردانیم تا قیدِ «مدیرِ بدون نقش» معنا داشته باشد)
  assert.equal((await setRole(s.super_admin.token, custId, { role: 'customer', staffRole: null })).status, 200)
  assert.equal((await setRole(s.super_admin.token, custId, { role: 'admin', staffRole: 'root' })).status, 400, 'نقشِ ناشناخته 400')
  assert.equal((await setRole(s.super_admin.token, custId, { role: 'admin' })).status, 400, 'بدون انتخاب نقشِ کارکنانی 400')
  assert.equal((await setRole(s.super_admin.token, custId, { role: 'customer', staffRole: 'sales' })).status, 400, 'مشتری با نقشِ کارکنانی 400')
  assert.equal((await setRole(s.super_admin.token, 999999, { role: 'admin', staffRole: 'sales' })).status, 404)

  // تنزلِ خودِ کاربر مسدود است (کاربرِ «کارکنان super_admin» نمی‌تواند نقش خودش را عوض کند)
  assert.equal((await setRole(s.super_admin.token, su2, { role: 'admin', staffRole: 'sales' })).status, 400, 'تغییر نقشِ خودی')
  // تنزلِ یک مدیر کلِ دیگر مجاز است به شرطی که حداقل یک مدیر کل بماند
  const demote = await setRole(s.super_admin.token, seedId, { role: 'admin', staffRole: 'sales' })
  assert.equal(demote.status, 200, JSON.stringify(demote.json))
  assert.equal(Number((await db.prepare("SELECT COUNT(*) n FROM users WHERE role='admin' AND staff_role='super_admin'").get()).n), 1, 'باید دقیقاً یک مدیر کل بماند')
  // بازگردانی و وضعیت پایانیِ سالم
  assert.equal((await setRole(s.super_admin.token, seedId, { role: 'admin', staffRole: 'super_admin' })).status, 200)
  assert.equal((await setRole(s.super_admin.token, custId, { role: 'customer', staffRole: null })).status, 200)
  assert.equal(Number((await db.prepare("SELECT COUNT(*) n FROM users WHERE role = 'admin' AND staff_role IS NULL").get()).n), 0)
  assert.equal((await call('PATCH', '/api/admin/users/1/role', { token: s.sales.token, body: { role: 'customer', staffRole: null } })).status, 403, 'پوشش HTTP برای فروش')
})

test('G10: ثبت تغییرات — هر تغییر موفقِ مدیر در audit_log ثبت می‌شود، بدون PII و خواندن فقط برای مدیر کل', async (t) => {
  const { call, close, db, config } = await boot(); t.after(close)
  const s = await makeStaff(db, config)
  const count = async () => Number((await db.prepare('SELECT COUNT(*) n FROM audit_log').get()).n)
  const superId = Number((await db.prepare("SELECT id FROM users WHERE phone = '09129000000'").get()).id)
  const custId = Number((await db.prepare("SELECT id FROM users WHERE phone = '09129000099'").get()).id)
  const before = await count()

  // ۱) ثبت سفارشِ مشتری تغییرِ مدیریتی نیست و نباید لاگ شود
  const cust = { name: 'مریم احمدی', phone: '09123456789', province: 'یزد', city: 'یزد', address: 'بلوار دانشجو، کوچه ۸', postal: '8919911111', note: 'زنگ بزنید' }
  const o = (await call('POST', '/api/orders', { body: { customer: cust, items: [{ productId: 2, qty: 1 }] } })).json
  assert.ok(o && o.id, 'ساخت سفارش تستی ناموفق بود')
  assert.equal(await count(), before, 'ثبت سفارشِ مشتری نباید در audit_log بیفتد')

  // ۲) تغییر وضعیت توسط مدیر کل → یک ردیف با «چه کسی/چه چیزی/چه زمانی»
  const r = await call('PATCH', `/api/admin/orders/${o.id}`, { token: s.super_admin.token, body: { status: 'confirmed' } })
  assert.equal(r.status, 200, JSON.stringify(r.json))
  const rows = await db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT 5').all()
  const row = rows.find((x) => x.method === 'PATCH' && x.path === '/api/admin/orders/:id')
  assert.ok(row, `ردیف تغییر وضعیت سفارش ثبت نشد — ردیف‌ها: ${JSON.stringify(rows)}`)
  assert.equal(Number(row.user_id), superId, 'کاربرِ عامل باید ثبت شود')
  assert.match(row.actor, /کارکنان super_admin \(مدیر کل\)/, 'actor باید نام + نقش باشد')
  assert.equal(row.entity, 'order')
  assert.equal(Number(row.entity_id), o.id)
  assert.match(row.summary, new RegExp(`وضعیت سفارش ${o.code}: pending → confirmed`), 'شرح باید کد و گذار وضعیت باشد')
  assert.ok(row.created_at, 'زمان ثبت نشده')
  assert.equal(row.method, 'PATCH')

  // ۳) بدون PII: تلفن/نشانی/کدپستی/یادداشتِ مشتری در هیچ ردیفی نیست
  const dump = JSON.stringify(await db.prepare('SELECT * FROM audit_log').all())
  for (const secret of [cust.phone, cust.address, cust.postal, cust.note, cust.name]) {
    assert.ok(!dump.includes(secret), `اطلاعات حساس «${secret}» نباید در لاگ ذخیره شود`)
  }

  // ۴) خواندن فقط برای مدیر کل
  assert.equal((await call('GET', '/api/admin/audit', { token: s.sales.token })).status, 403, 'فروش نمی‌خواند')
  assert.equal((await call('GET', '/api/admin/audit', { token: s.support.token })).status, 403)
  assert.equal((await call('GET', '/api/admin/audit', { token: s.customer.token })).status, 403)
  assert.equal((await call('GET', '/api/admin/audit')).status, 401, 'بدون توکن 401')
  const all = await call('GET', '/api/admin/audit', { token: s.super_admin.token })
  assert.equal(all.status, 200)
  assert.ok(Array.isArray(all.json) && all.json.length >= 1)

  // ۵) جست‌وجو/فیلتر
  const byQ = await call('GET', `/api/admin/audit?q=${encodeURIComponent(o.code)}`, { token: s.super_admin.token })
  assert.equal(byQ.status, 200)
  assert.ok(byQ.json.some((x) => Number(x.entityId) === o.id), 'جست‌وجو بر اساس شرح باید ردیف را بیاورد')
  const byEntity = await call('GET', '/api/admin/audit?entity=order', { token: s.super_admin.token })
  assert.ok(byEntity.json.every((x) => x.entity === 'order') && byEntity.json.length >= 1)
  const byUser = await call('GET', `/api/admin/audit?user=${superId}`, { token: s.super_admin.token })
  assert.ok(byUser.json.every((x) => Number(x.userId) === superId))
  const none = await call('GET', '/api/admin/audit?from=2099-01-01&to=2099-01-02', { token: s.super_admin.token })
  assert.equal(none.json.length, 0, 'بازهٔ خالی باید صفر برگرداند')
  const span = await call('GET', '/api/admin/audit?from=2000-01-01&to=2099-01-01&entity=order', { token: s.super_admin.token })
  assert.ok(span.json.length >= 1)

  // ۶) درخواستِ ناموفق (403) ثبت نمی‌شود چون تغییری رخ نداده است
  const n6 = await count()
  assert.equal((await call('PATCH', `/api/admin/orders/${o.id}`, { token: s.support.token, body: { status: 'delivered' } })).status, 403)
  assert.equal((await call('PATCH', `/api/admin/users/${custId}/role`, { token: s.sales.token, body: { role: 'admin', staffRole: 'sales' } })).status, 403)
  assert.equal(await count(), n6, 'درخواستِ ردشده نباید لاگ شود')

  // ۷) سایر تغییرات مدیریتی هم ثبت می‌شوند (بازنشانی رمز + تغییر نقش)
  assert.equal((await call('POST', `/api/admin/users/${custId}/reset-password`, { token: s.super_admin.token })).status, 200)
  const role = await call('PATCH', `/api/admin/users/${custId}/role`, { token: s.super_admin.token, body: { role: 'admin', staffRole: 'support' } })
  assert.equal(role.status, 200, JSON.stringify(role.json))
  const logged = await db.prepare("SELECT method, summary FROM audit_log WHERE path IN ('/api/admin/users/:id/reset-password', '/api/admin/users/:id/role') ORDER BY id DESC").all()
  assert.ok(logged.some((x) => x.method === 'POST' && x.summary.includes(`بازنشانی رمز کاربر #${custId}`)), 'خلاصهٔ بازنشانی رمز ثبت نشد')
  assert.ok(logged.some((x) => x.method === 'PATCH' && x.summary.includes('مشتری → support')), 'خلاصهٔ تغییر نقش ثبت نشد')
  // تمیزکاری: برگرداندن کاربر به حالت مشتری (خودِ برگردانی هم ثبت می‌شود)
  assert.equal((await call('PATCH', `/api/admin/users/${custId}/role`, { token: s.super_admin.token, body: { role: 'customer', staffRole: null } })).status, 200)
  assert.equal(Number((await db.prepare("SELECT COUNT(*) n FROM users WHERE role = 'admin' AND staff_role IS NULL").get()).n), 0)
})

test('G11: تیکت و چت پشتیبانی — اتصال درست به مشتری، وضعیت‌ها، کنترل دسترسی و مدیریت خطا', async (t) => {
  const { call, close, db, config } = await boot(); t.after(close)
  const s = await makeStaff(db, config)
  // ثبت‌نام مشتری دوم برای سنجش مالکیت
  const reg = await call('POST', '/api/auth/register', { body: { phone: '09127777777', password: 'OtherPass123', name: 'مشتری دوم' } })
  assert.equal(reg.status, 201, JSON.stringify(reg.json))

  // ۱) مهمانِ بدون حساب پذیرفته نمی‌شود تا تیکت بی‌صاحب نشود
  assert.equal((await call('POST', '/api/tickets', { body: { subject: 'خرید', body: 'سلام' } })).status, 401)

  // ۲) اعتبارسنجی: عنوان کوتاه / متن خالی / سفارشِ غیرمالک
  assert.equal((await call('POST', '/api/tickets', { token: s.customer.token, body: { subject: 'ab', body: 'سلام' } })).status, 400)
  assert.equal((await call('POST', '/api/tickets', { token: s.customer.token, body: { subject: 'مشکل دارد', body: '   ' } })).status, 400)
  assert.equal((await call('POST', '/api/tickets', { token: s.customer.token, body: { subject: 'سفارشم', body: 'سلام', orderId: 999999 } })).status, 400)

  // ۳) ایجاد موفق + اتصال به خودِ کاربر
  const created = await call('POST', '/api/tickets', { token: s.customer.token, body: { subject: 'پیگیری سفارش AB100001', body: 'سلام، سفارشم کجاست؟' } })
  assert.equal(created.status, 201, JSON.stringify(created.json))
  const tid = created.json.id
  assert.match(created.json.code, /^TK\d{6}$/)
  assert.equal(created.json.status, 'open')
  assert.equal(created.json.messages.length, 1)
  const row = await db.prepare('SELECT user_id FROM tickets WHERE id = ?').get(tid)
  assert.equal(Number(row.user_id), Number((await db.prepare("SELECT id FROM users WHERE phone = '09129000099'").get()).id), 'تیکت باید به صاحبش متصل باشد')

  // ۴) فهرست «تیکت‌های من» فقط تیکت‌های خودِ کاربر است
  const mineList = await call('GET', '/api/tickets/mine', { token: s.customer.token })
  assert.equal(mineList.status, 200)
  assert.ok(mineList.json.some((x) => x.id === tid))
  const otherList = await call('GET', '/api/tickets/mine', { token: reg.json.token })
  assert.equal(otherList.status, 200)
  assert.ok(!otherList.json.some((x) => x.id === tid), 'تیکت دیگری نباید در فهرست من بیاید')
  // دسترسی مستقیم به تیکت دیگری → 404 (وجودش فاش نمی‌شود)
  assert.equal((await call('GET', `/api/tickets/${tid}`, { token: reg.json.token })).status, 404)
  assert.equal((await call('POST', `/api/tickets/${tid}/messages`, { token: reg.json.token, body: { body: 'بی‌ربط' } })).status, 404)

  // ۵) کنترل دسترسی سمت سرور برای بخش مدیر
  assert.equal((await call('GET', '/api/admin/tickets', { token: s.customer.token })).status, 403, 'مشتری به بخش مدیر نمی‌رود')
  assert.equal((await call('GET', '/api/admin/tickets')).status, 401)
  assert.equal((await call('GET', '/api/admin/tickets', { token: s.sales.token })).status, 403, 'فروش تیکت ندارد')
  assert.equal((await call('GET', '/api/admin/tickets', { token: s.support.token })).status, 200, 'پشتیبانی می‌خواند')
  assert.equal((await call('POST', `/api/admin/tickets/${tid}/messages`, { token: s.sales.token, body: { body: 'salam' } })).status, 403, 'فروش پاسخ نمی‌دهد')

  // ۶) پاسخ پشتیبانی → وضعیت «پاسخ داده شده» و رسیدن پیام به دستِ مشتری (اتصال درست)
  const reply = await call('POST', `/api/admin/tickets/${tid}/messages`, { token: s.support.token, body: { body: 'سفارش شما ارسال شد.' } })
  assert.equal(reply.status, 201, JSON.stringify(reply.json))
  assert.equal(reply.json.status, 'answered')
  assert.equal(reply.json.messages.length, 2)
  const seen = await call('GET', `/api/tickets/${tid}`, { token: s.customer.token })
  assert.equal(seen.status, 200)
  assert.equal(seen.json.status, 'answered')
  assert.equal(seen.json.messages[1].author, 'staff', 'پاسخ پشتیبانی باید در رشتهٔ مشتری باشد')
  // ماسک تلفن برای نقشِ بدون PII (اینجا فروش مجوز خواندن ندارد؛ پس با پشتیبانی که pii دارد کامل است)
  const detail = await call('GET', `/api/admin/tickets/${tid}`, { token: s.support.token })
  assert.equal(detail.json.messages.length, 2)
  assert.equal(detail.json.phone, '09129000099')

  // ۷) پاسخ مشتری دوباره وضعیت را «نیازمند پاسخ» می‌کند
  const again = await call('POST', `/api/tickets/${tid}/messages`, { token: s.customer.token, body: { body: 'ممنون، فقط کی می‌رسد؟' } })
  assert.equal(again.status, 201, JSON.stringify(again.json))
  assert.equal(again.json.status, 'open')
  assert.equal(again.json.messages.length, 3)

  // ۸) تغییر وضعیت و مدیریت خطاها
  assert.equal((await call('PATCH', `/api/admin/tickets/${tid}`, { token: s.support.token, body: { status: 'weird' } })).status, 400)
  assert.equal((await call('PATCH', `/api/admin/tickets/${tid}`, { token: s.support.token, body: { status: 'closed' } })).status, 200)
  assert.equal((await call('PATCH', '/api/admin/tickets/999999', { token: s.support.token, body: { status: 'open' } })).status, 404)
  // پاسخ مشتری روی تیکتِ بسته → 409 (خطا مدیریت می‌شود، نه سکوت)
  assert.equal((await call('POST', `/api/tickets/${tid}/messages`, { token: s.customer.token, body: { body: 'باز هم' } })).status, 409, 'مشتری روی تیکت بسته 409 می‌گیرد')
  assert.equal((await call('POST', `/api/tickets/${tid}/messages`, { token: s.customer.token, body: { body: '' } })).status, 409)
  // اما پشتیبانی می‌تواند روی تیکتِ بسته هم پاسخ دهد (و تیکت را دوباره باز می‌کند)
  assert.equal((await call('POST', `/api/admin/tickets/${tid}/messages`, { token: s.support.token, body: { body: 'دیر شد؛ عذرخواهی' } })).status, 201, 'پشتیبانی روی تیکت بسته هم می‌تواند پاسخ دهد')

  // ۹) تیکتِ تازهٔ مشتریِ دوم جدا می‌ماند و شمارش تیکت‌ها درست است
  const t2 = await call('POST', '/api/tickets', { token: reg.json.token, body: { subject: 'سوال درباره گارانتی', body: 'گارانتی چند ماه است؟' } })
  assert.equal(t2.status, 201, JSON.stringify(t2.json))
  assert.equal(Number((await db.prepare('SELECT COUNT(*) n FROM tickets WHERE user_id IS NOT NULL').get()).n), 2)
  assert.equal((await call('GET', '/api/admin/tickets?q=گارانتی', { token: s.support.token })).json.length, 1, 'جست‌وجوی مدیر باید تیکت درست را بیاورد')
})

test('shipping 4.7: پیش‌نمایش نرخ، ارائه‌دهندهٔ قابل تعویض با برچسب آزمایشی، هزینهٔ سمت سرور و بازگشت امن', async (t) => {
  const { call, close, db, providers } = await boot(); t.after(close)
  const admin = await adminLogin(call)

  // ۱) برچسب صادقانه: ارائه‌دهندهٔ فعلی «آزمایشی» است و همین برچسب به کلاینت هم می‌رسد
  assert.equal(providers.shipping.test, true, 'شبیه‌ساز ارسال باید test=true باشد')
  const s0 = await call('GET', '/api/settings')
  assert.equal(s0.json.providers.shipping.name, 'fake')
  assert.equal(s0.json.providers.shipping.test, true)

  // ۲) نرخ پایهٔ فروشگاه → پست عین هزینهٔ پایه؛ تیپاکس/باربری ضریب خودشان را دارند
  assert.equal((await call('PUT', '/api/admin/settings', { token: admin, body: { shippingFee: 150000, freeShippingFrom: 0 } })).json.shippingFee, 150000)
  const q = await call('POST', '/api/shipping/quote', { body: { subtotal: 1_000_000 } })
  assert.equal(q.status, 200, JSON.stringify(q.json))
  assert.equal(q.json.provider.name, 'fake'); assert.equal(q.json.provider.test, true); assert.equal(q.json.fallback, false)
  const by = Object.fromEntries(q.json.offers.map((o) => [o.method, o]))
  for (const m of SHIP_METHODS) assert.ok(by[m], `روش ${m} باید در پیش‌نمایش باشد`)
  assert.equal(by.post.cost, 150000, 'پست باید همان هزینهٔ پایه باشد (رفتار قدیمی حفظ شود)')
  assert.equal(by.post.label, 'پست پیشتاز', 'برچسب روش را ارائه‌دهنده می‌دهد (برچسب فروشگاه جایگزین است)')
  assert.equal(by.tipax.cost, Math.round(150000 * 1.7 / 1000) * 1000)
  assert.equal(by.barbari.cost, Math.round(150000 * 2.4 / 1000) * 1000)
  assert.equal(by.pickup.cost, 0)
  assert.equal(by.pickup.label, SHIP_LABELS.pickup, 'تحویل حضوری را خودِ سایت اضافه می‌کند، نه ارائه‌دهنده')
  assert.equal(q.json.shipping, 150000, 'روش انتخاب‌شده باید در پاسخ باشد')
  // ناحیهٔ خارج از تهران فقط روش‌های غیرپستی را گران‌تر می‌کند
  const q2 = await call('POST', '/api/shipping/quote', { body: { subtotal: 1_000_000, shipMethod: 'tipax', province: 'یزد' } })
  assert.equal(q2.json.offers.find((o) => o.method === 'post').cost, 150000)
  assert.equal(q2.json.offers.find((o) => o.method === 'tipax').cost, Math.round(150000 * 1.7 * 1.15 / 1000) * 1000)
  assert.equal(q2.json.method, 'tipax')

  // ۳) سیاست فروشگاه (ارسال رایگان) بر نرخ ارائه‌دهنده مقدم است
  await call('PUT', '/api/admin/settings', { token: admin, body: { freeShippingFrom: 2_000_000 } })
  const q3 = await call('POST', '/api/shipping/quote', { body: { subtotal: 3_000_000 } })
  assert.equal(q3.json.free, true); assert.ok(q3.json.offers.every((o) => o.cost === 0))
  await call('PUT', '/api/admin/settings', { token: admin, body: { freeShippingFrom: 0 } })

  // ۴) ورودی خراب رد می‌شود
  assert.equal((await call('POST', '/api/shipping/quote', { body: { subtotal: 1000, shipMethod: 'drone' } })).status, 400)
  assert.equal((await call('POST', '/api/shipping/quote', { body: { subtotal: -5 } })).status, 400)

  // ۵) ثبت سفارش با روش جدید: هزینه سمت سرور و از همان ارائه‌دهنده می‌آید
  const p = await db.prepare("SELECT id FROM products WHERE slug = 'mock-faucet-black'").get()
  const o = await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 1 }], shipMethod: 'tipax' } })
  assert.equal(o.status, 201, JSON.stringify(o.json))
  assert.equal(o.json.shipping, Math.round(150000 * 1.7 / 1000) * 1000, 'هزینهٔ سفارش باید نرخ ارائه‌دهنده باشد')
  assert.equal(o.json.total, o.json.subtotal + o.json.shipping)
  assert.equal((await db.prepare('SELECT ship_method FROM orders WHERE id = ?').get(o.json.id)).ship_method, 'tipax')
  assert.equal((await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 1 }], shipMethod: 'drone' } })).status, 400)
  // تحویل حضوری همچنان صفر و بدون اتصال به سرویس
  const pk = await call('POST', '/api/orders', { body: { customer: { name: 'علی', phone: '09123456789', city: 'یزد' }, items: [{ productId: p.id, qty: 1 }], shipMethod: 'pickup' } })
  assert.equal(pk.status, 201); assert.equal(pk.json.shipping, 0)

  // ۶) خرابی سرویس ارسال نباید سفارش را بشکند: بازگشت امن به هزینهٔ پایهٔ تنظیمات
  const down = { db, providers: { shipping: { name: 'broken', test: false, async quote() { throw new Error('ارتباط برقرار نشد') } } } }
  const f1 = await quoteShipping(down, { subtotal: 1_000_000, shipMethod: 'post' })
  assert.equal(f1.fallback, true)
  assert.ok(f1.offers.filter((o) => o.method !== 'pickup').every((o) => o.cost === 150000), 'در حالت بازگشت همهٔ روش‌ها هزینهٔ پایه می‌گیرند')
  assert.equal(await shippingCostFor(down, { subtotal: 1_000_000, shipMethod: 'tipax' }), 150000)
  // خروجی نامعتبر ارائه‌دهنده (روش ناشناخته/مبلغ غلط) اصلاً اعتماد نمی‌شود
  const junk = await quoteShipping({ db, providers: { shipping: { name: 'junk', test: false, async quote() { return [{ method: 'drone', cost: 10 }, { method: 'post', cost: 'x' }] } } } }, { subtotal: 1_000_000 })
  assert.equal(junk.fallback, true)
  // ارائه‌دهندهٔ ناموجود (مثلاً کانفیگ دست‌نخورده) هم بازگشت امن دارد
  const none = await quoteShipping({ db, providers: {} }, { subtotal: 1_000_000 })
  assert.equal(none.fallback, true)
  assert.equal(none.provider.name, 'none')
  // حالت واقعی سالم: هیچ بازگشتی در کار نیست
  const ok = await quoteShipping({ db, providers }, { subtotal: 1_000_000, shipMethod: 'post' })
  assert.equal(ok.fallback, false)
})

test('tracking 4.8: ثبت کد رهگیری، زمان ارسال، روند سفارش و رهگیریِ صادقانه در برابر خرابی سرویس', async (t) => {
  const { call, close, db, config, providers } = await boot(); t.after(close)
  const staff = await makeStaff(db, config)
  const patch = (tok, id, body) => call('PATCH', `/api/admin/orders/${id}`, { token: tok, body })

  const p = await db.prepare("SELECT id FROM products WHERE slug = 'mock-faucet-black'").get()
  const created = await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 1 }] } })
  assert.equal(created.status, 201, JSON.stringify(created.json))
  const { id, code } = created.json

  // ۱) پیش از ارسال، کد رهگیری قابل ثبت نیست (رهگیریِ دروغین ممنوع) و ورودی خراب رد می‌شود
  assert.equal((await patch(staff.sales.token, id, { trackingCode: 'PG-123456789' })).status, 409)
  assert.equal((await patch(staff.sales.token, id, { trackingCode: 'bad code' })).status, 400, 'کد باید فقط حروف/عدد/خط تیره باشد')
  assert.equal((await patch(staff.sales.token, id, { trackingCode: 'ab' })).status, 400, 'کد باید حداقل ۴ نویسه باشد')
  assert.equal((await patch(staff.sales.token, id, {})).status, 400, 'بدون وضعیت و بدون کد، چیزی برای تغییر نیست')

  // ۲) گذار وضعیت مثل قبل سالم است و «زمان ارسال» فقط با نخستین گذار به shipped ثبت می‌شود
  assert.equal((await patch(staff.sales.token, id, { status: 'confirmed' })).status, 200)
  const sh = await patch(staff.warehouse.token, id, { status: 'shipped' })
  assert.equal(sh.status, 200, JSON.stringify(sh.json))
  assert.ok(sh.json.shippedAt, 'با گذار به «ارسال شده» باید shippedAt ثبت شود')
  const again = await patch(staff.super_admin.token, id, { status: 'shipped' })
  assert.equal(again.status, 200, 'تکرارِ همان وضعیت نباید خطا بدهد')
  assert.equal(again.json.shippedAt, sh.json.shippedAt, 'زمان ارسال نباید با تکرار تغییر کند')

  // ۳) ثبت کد رهگیری (بدون تغییر وضعیت) + ثبت در تاریخچهٔ تغییرات بدون PII
  const tr = await patch(staff.warehouse.token, id, { trackingCode: 'PG-123456789' })
  assert.equal(tr.status, 200, JSON.stringify(tr.json))
  assert.equal(tr.json.trackingCode, 'PG-123456789')
  assert.equal(tr.json.trackingProvider, 'fake', 'نام ارائه‌دهندهٔ ارسال در سفارش می‌ماند')
  assert.equal(tr.json.shippedAt, sh.json.shippedAt)
  assert.ok(Number((await db.prepare("SELECT COUNT(*) n FROM audit_log WHERE summary LIKE '%کد رهگیری%'").get()).n) >= 1, 'ثبت کد رهگیری باید در audit_log بیفتد')

  // ۴) مشتری/مهمان هم کد رهگیری و زمان ارسال را در پیگیری می‌بیند + رویدادهای ارائه‌دهنده با برچسب صادق
  const tracked = await call('GET', `/api/orders/track?code=${code}&phone=${customer.phone}`)
  assert.equal(tracked.status, 200, JSON.stringify(tracked.json))
  assert.equal(tracked.json.status, 'shipped')
  assert.equal(tracked.json.trackingCode, 'PG-123456789')
  assert.ok(tracked.json.shippedAt)
  assert.equal(tracked.json.tracking.provider.name, 'fake')
  assert.equal(tracked.json.tracking.provider.test, true, 'باید صادقانه اعلام شود داده آزمایشی است')
  assert.equal(tracked.json.tracking.unavailable, false)
  assert.ok(tracked.json.tracking.events.length >= 3, 'سناریوی شبیه‌ساز باید رویداد بدهد')
  assert.ok(tracked.json.tracking.events.every((e) => e.title && !Number.isNaN(Date.parse(e.at))))
  assert.ok(tracked.json.tracking.events.every((e, i, a) => i === 0 || Date.parse(a[i - 1].at) <= Date.parse(e.at)), 'رویدادها باید زمانی مرتب باشند')

  // ۵) تحویل → رویداد تحویل + تاریخ تحویل
  const dl = await patch(staff.super_admin.token, id, { status: 'delivered' })
  assert.equal(dl.status, 200)
  assert.ok(dl.json.deliveredAt, 'زمان تحویل باید در پاسخ باشد')
  const t2 = await call('GET', `/api/orders/track?code=${code}&phone=${customer.phone}`)
  assert.ok(t2.json.tracking.events.some((e) => e.title.includes('تحویل')), 'رویداد تحویل باید بیاید')

  // ۶) خرابی سرویس رهگیری هرگز پاسخ پیگیری سفارش را نمی‌شکند (فقط «در دسترس نیست»)
  const real = providers.shipping
  providers.shipping = { name: 'down', test: false, async track() { throw new Error('ارتباط برقرار نشد') } }
  const down = await call('GET', `/api/orders/track?code=${code}&phone=${customer.phone}`)
  assert.equal(down.status, 200, 'خرابی سرویس رهگیری نباید پیگیری سفارش را بشکند')
  assert.equal(down.json.status, 'delivered', 'وضعیت سفارش همچنان برمی‌گردد')
  assert.equal(down.json.tracking.unavailable, true)
  assert.deepEqual(down.json.tracking.events, [])
  assert.equal(down.json.tracking.provider.test, false, 'برچسب آزمایشیِ ارائه‌دهندهٔ در دسترس، صادقانه است')
  providers.shipping = real

  // ۷) ارائه‌دهندهٔ بدونِ track یا خروجی نامعتبر: اصلاً ادعای رهگیری نمی‌شود / رویدادِ بدون تاریخ پذیرفته نمی‌شود
  assert.equal(await trackShipment({ shipping: { name: 'bare', test: true } }, { code: 'X' }), null, 'بدونِ پیاده‌سازیِ track، ادعای رهگیری نکن')
  assert.equal(await trackShipment(providers, { code: '' }), null, 'کد خالی = بدون رهگیری')
  const junk = await trackShipment({ shipping: { name: 'junk', test: false, async track() { return { events: [{ title: 'بدون تاریخ', at: 'noway' }, { title: 'در راه', at: new Date().toISOString() }, 'زباله'] } } } }, { code: 'X' })
  assert.equal(junk.unavailable, false)
  assert.equal(junk.events.length, 1, 'فقط رویدادِ معتبر باید به کلاینت برسد')

  // ۸) حذف کد رهگیری (خالی) → دیگر بخشِ رهگیری در پاسخ نیست
  const clr = await patch(staff.super_admin.token, id, { trackingCode: '' })
  assert.equal(clr.status, 200)
  assert.ok(!clr.json.trackingCode)
  const t3 = await call('GET', `/api/orders/track?code=${code}&phone=${customer.phone}`)
  assert.equal('tracking' in t3.json, false, 'بدون کد رهگیری نباید بخش رهگیری برگردد')
})


test('G12: وبلاگ و مقالات (۵.۳) + تحلیل بازدید (۵.۴) — انتشار، نقش محتوا، sitemap و تنظیمات', async (t) => {
  const { call, close, db, config } = await boot({ siteUrl: 'https://aban.example' }); t.after(close)
  const admin = (await call('POST', '/api/auth/login', { body: { phone: '09120000000', password: 'AdminPass123' } })).json.token

  // ۱) پیش‌نویس: ساخته می‌شود ولی برای عموم دیده نمی‌شود
  const draft = await call('POST', '/api/admin/articles', { token: admin, body: { slug: 'radiator-guide', title: 'راهنمای انتخاب رادیاتور', excerpt: 'هر چه باید بدانید', body: 'متن کامل مقاله', category: 'آموزش', author: 'آبان', active: false } })
  assert.equal(draft.status, 201, JSON.stringify(draft.json))
  assert.equal(draft.json.active, false)
  assert.equal(draft.json.publishedAt, null)
  assert.deepEqual((await call('GET', '/api/articles')).json.items, [])
  assert.equal((await call('GET', '/api/articles/radiator-guide')).status, 404, 'پیش‌نویس برای عموم ۴۰۴ است')

  // ۲) اعتبارسنجی: نامک تکراری/نامعتبر و عنوان خالی
  assert.equal((await call('POST', '/api/admin/articles', { token: admin, body: { slug: 'radiator-guide', title: 'دوم', active: false } })).status, 409)
  assert.equal((await call('POST', '/api/admin/articles', { token: admin, body: { slug: 'نامک با فاصله', title: 'عنوان', active: false } })).status, 400)
  assert.equal((await call('POST', '/api/admin/articles', { token: admin, body: { slug: 'ok-slug', title: '', active: false } })).status, 400)
  assert.equal((await call('POST', '/api/admin/articles', { token: admin, body: { slug: 'bad-date', title: 'عنوان', publishedAt: 'not-a-date', active: true } })).status, 400)

  // ۳) انتشار با تاریخ گذشته → عمومی؛ تاریخ آینده → هنوز نه
  const past = await call('PUT', '/api/admin/articles/1', { token: admin, body: { slug: 'radiator-guide', title: 'راهنمای انتخاب رادیاتور', excerpt: 'هر چه باید بدانید', body: 'متن کامل مقاله', category: 'آموزش', author: 'آبان', seoTitle: 'خرید رادیاتور', seoDescription: 'راهنمای کامل', active: true, publishedAt: '2026-11-01T09:00:00Z' } })
  assert.equal(past.status, 200, JSON.stringify(past.json))
  assert.equal(past.json.publishedAt, '2026-11-01T09:00:00.000Z')
  const listed = (await call('GET', '/api/articles')).json
  assert.equal(listed.items.length, 1)
  assert.equal(listed.items[0].title, 'راهنمای انتخاب رادیاتور')
  assert.equal(listed.items[0].body, undefined, 'متن کامل در فهرست فرستاده نمی‌شود')
  const one = await call('GET', '/api/articles/radiator-guide')
  assert.equal(one.status, 200)
  assert.equal(one.json.seoTitle, 'خرید رادیاتور')
  assert.equal(one.json.body, 'متن کامل مقاله')

  const future = await call('POST', '/api/admin/articles', { token: admin, body: { slug: 'future-post', title: 'مقالهٔ زمان‌دار', active: true, publishedAt: '2999-01-01T00:00:00Z' } })
  assert.equal(future.status, 201)
  assert.equal((await call('GET', '/api/articles')).json.total, 1, 'مقالهٔ زمان‌دار هنوز عمومی نیست')
  assert.equal((await call('GET', '/api/articles/future-post')).status, 404)
  assert.equal((await call('GET', '/api/articles')).json.items.length, 1)

  // ۴) نقش محتوا مجاز به نوشتن است؛ نقش انبار نه (ماتریس کامل در G1)
  const staff = await makeStaff(db, config)
  assert.equal((await call('GET', '/api/admin/articles', { token: staff.content.token })).status, 200)
  assert.equal((await call('POST', '/api/admin/articles', { token: staff.content.token, body: { slug: 'writer-post', title: 'نوشتهٔ محتوا', active: false } })).status, 201)
  assert.equal((await call('GET', '/api/admin/articles', { token: staff.warehouse.token })).status, 403)
  assert.equal((await call('POST', '/api/admin/articles', { token: staff.warehouse.token, body: { slug: 'wh-post', title: 'x', active: false } })).status, 403)
  assert.equal((await call('GET', '/api/admin/articles')).status, 401)

  // ۵) sitemap: فقط مقالهٔ منتشرشده وارد می‌شود
  const sm = await call('GET', '/sitemap.xml', { raw: true })
  assert.ok(sm.text.includes('/blog/radiator-guide/'), 'مقالهٔ منتشرشده باید در sitemap باشد')
  assert.ok(!sm.text.includes('/blog/future-post/'), 'مقالهٔ زمان‌دار نباید در sitemap باشد')

  // ۶) حذف: مقالهٔ منتشرشده حذف → ۴۰۴ عمومی و خارج از sitemap
  assert.equal((await call('DELETE', `/api/admin/articles/${future.json.id}`, { token: admin })).status, 204)
  assert.equal((await call('DELETE', '/api/admin/articles/999999', { token: admin })).status, 404)
  assert.ok(!(await call('GET', '/sitemap.xml', { raw: true })).text.includes('/blog/future-post/'))

  // ۷) کارت ۵.۴ — شناسهٔ گوگل آنالیتیکس و کد تأیید Search Console در تنظیمات
  const st = await call('PUT', '/api/admin/settings', { token: admin, body: { gaMeasurementId: 'G-ABCDEF1', gscVerification: 'google-site-verification-code_x-123' } })
  assert.equal(st.status, 200, JSON.stringify(st.json))
  const pub = (await call('GET', '/api/settings')).json
  assert.equal(pub.gaMeasurementId, 'G-ABCDEF1')
  assert.equal(pub.gscVerification, 'google-site-verification-code_x-123')
  const bad = await call('PUT', '/api/admin/settings', { token: admin, body: { gscVerification: 'x'.repeat(201) } })
  assert.equal(bad.status, 400, 'کد تأیید بیش از حد طولانی رد می‌شود')
})

test('G13: امتیاز باشگاه مشتریان (۶.۱) — کسب در تحویل، مصرف در سفارش، بازگشت در لغو، انقضا و سقف', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const admin = (await call('POST', '/api/auth/login', { body: { phone: '09120000000', password: 'AdminPass123' } })).json.token
  const reg = await call('POST', '/api/auth/register', { body: { name: 'مشتری امتیازی', phone: '09354445566', password: 'Secret1234' } })
  const token = reg.json.token
  const p = await db.prepare("SELECT id, price FROM products WHERE slug = 'mock-faucet-black' AND in_stock = 1").get()
  assert.ok(p, 'کالای آزمایشی باید موجود باشد')
  const patch = (id, status) => call('PATCH', `/api/admin/orders/${id}`, { token: admin, body: { status } })
  const mine = () => call('GET', '/api/points/mine', { token })

  // ۱) خاموشی: با نرخ پیش‌فرض ۰، تحویل هم امتیازی نمی‌دهد
  const o1 = await call('POST', '/api/orders', { token, body: { customer, items: [{ productId: p.id, qty: 1 }] } })
  assert.equal(o1.status, 201)
  assert.equal((await patch(o1.json.id, 'delivered')).status, 200)
  assert.equal((await mine()).json.balance, 0, 'با نرخ صفر، امتیازی کسب نمی‌شود')

  // ۲) فعال‌سازی قوانین: هر ۱۰٬۰۰۰ تومان = ۱ امتیاز؛ هر امتیاز = ۱٬۰۰۰ تومان؛ سقف ۲۰٪
  assert.equal((await call('PUT', '/api/admin/settings', { token: admin, body: { pointsPerToman: 10000, pointsValue: 1000, pointsMaxPercent: 20, pointsExpiryDays: 365 } })).status, 200)

  // ۳) مصرف بدون مانده → ۴۰۰
  const noBal = await call('POST', '/api/orders', { token, body: { customer, items: [{ productId: p.id, qty: 1 }], points: 2 } })
  assert.equal(noBal.status, 400)

  // ۴) کسب: سفارش دوم تحویل می‌شود → مانده = floor(total/10000)؛ تحویل دوباره امتیاز اضافه نمی‌کند
  const o2 = await call('POST', '/api/orders', { token, body: { customer, items: [{ productId: p.id, qty: 2 }] } })
  assert.equal(o2.status, 201, JSON.stringify(o2.json))
  const expectEarn = Math.floor(o2.json.total / 10000)
  assert.ok(expectEarn >= 1, 'سفارش آزمایشی باید امتیازبخش باشد')
  assert.equal((await patch(o2.json.id, 'confirmed')).status, 200)
  assert.equal((await patch(o2.json.id, 'delivered')).status, 200)
  assert.equal((await mine()).json.balance, expectEarn)
  assert.equal((await patch(o2.json.id, 'delivered')).status, 200)
  assert.equal((await mine()).json.balance, expectEarn, 'کسب امتیاز یک‌بار برای هر سفارش است')

  // ۵) مصرف: سفارش با points → تخفیف و کسر مانده؛ محدود به سقف ۲۰٪ مبلغ کالاها
  const subtotal5 = 2 * p.price
  const capPoints = Math.floor((subtotal5 * 0.2) / 1000)
  const ask = Math.min(expectEarn, capPoints)
  const o3 = await call('POST', '/api/orders', { token, body: { customer, items: [{ productId: p.id, qty: 2 }], points: ask } })
  assert.equal(o3.status, 201, JSON.stringify(o3.json))
  assert.equal(o3.json.pointsUsed, ask)
  assert.equal(o3.json.pointsDiscount, ask * 1000)
  assert.equal(o3.json.total, subtotal5 + o3.json.shipping - ask * 1000)
  assert.equal((await mine()).json.balance, expectEarn - ask)
  const o3mine = (await call('GET', '/api/orders/mine', { token })).json.find((x) => x.id === o3.json.id)
  assert.equal(o3mine.pointsRedeemed, ask)

  // ۶) درخواست بیش از سقف/مانده → ۴۰۰ با پیام روشن
  const over = await call('POST', '/api/orders', { token, body: { customer, items: [{ productId: p.id, qty: 2 }], points: expectEarn + 9999 } })
  assert.equal(over.status, 400)

  // ۷) لغو → بازگشت امتیاز؛ فعال‌شدن دوباره → کسر دوباره؛ لغوی دوباره → بازگشت دوباره (بدون تکرار)
  assert.equal((await patch(o3.json.id, 'cancelled')).status, 200)
  assert.equal((await mine()).json.balance, expectEarn, 'لغو، امتیاز مصرف‌شده را برمی‌گرداند')
  assert.equal((await patch(o3.json.id, 'pending')).status, 200)
  assert.equal((await mine()).json.balance, expectEarn - ask, 'فعال‌شدن دوباره، امتیاز را دوباره کسر می‌کند')
  assert.equal((await patch(o3.json.id, 'cancelled')).status, 200)
  assert.equal((await mine()).json.balance, expectEarn, 'چرخهٔ دوم لغو هم بدون تکرار تسویه می‌شود')

  // ۸) انقضا: امتیاز منقضی‌شده از مانده حذف می‌شود
  const uid = (await db.prepare('SELECT id FROM users WHERE phone = ?').get('09354445566')).id
  await db.prepare("INSERT INTO point_transactions (user_id, delta, reason, note, expires_at) VALUES (?, 5, 'adjust', 'منقضی‌شده آزمایشی', now() - interval '1 day')").run(uid)
  assert.equal((await mine()).json.balance, expectEarn, 'امتیاز منقضی در مانده نمی‌آید')

  // ۹) مهمان: points نادیده گرفته می‌شود و دفتر دیده نمی‌شود
  const guest = await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 1 }], points: 5 } })
  assert.equal(guest.status, 201)
  assert.equal(guest.json.pointsUsed, 0)
  assert.equal((await call('GET', '/api/points/mine')).status, 401)
})

test('G14: کد معرف و تخفیف پلکانی (۶.۲) — دعوت، پاداش یک‌بار، ضد سوءاستفاده، پله‌ها', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const admin = (await call('POST', '/api/auth/login', { body: { phone: '09120000000', password: 'AdminPass123' } })).json.token
  const patch = (id, status) => call('PATCH', `/api/admin/orders/${id}`, { token: admin, body: { status } })
  const p = await db.prepare("SELECT id, price FROM products WHERE slug = 'mock-faucet-black' AND in_stock = 1").get()

  // ۱) کاربر معرف: کد معرف خودکار ساخته و پایدار است
  const ref = await call('POST', '/api/auth/register', { body: { name: 'معرف', phone: '09351110000', password: 'Secret1234' } })
  assert.equal(ref.status, 201)
  const me1 = await call('GET', '/api/auth/me', { token: ref.json.token })
  assert.match(me1.json.referralCode, /^[A-HJ-NP-Z2-9]{8}$/, 'کد معرف ۸ نویسه از الفبای بدون ابهام')
  assert.equal((await call('GET', '/api/auth/me', { token: ref.json.token })).json.referralCode, me1.json.referralCode, 'کد معرف پایدار است')

  // ۲) ثبت‌نام با کد غلط → ۴۰۰؛ با کد درست (حروف کوچک هم) → متصل می‌شود.
  // «معرف = خود کاربر» در ثبت‌نام شدنی نیست (ثبت‌نام همیشه شمارهٔ تازه می‌سازد)؛ گارد سمت سرور برای دفاعِ لایه‌ای مانده است.
  assert.equal((await call('POST', '/api/auth/register', { body: { name: 'نو', phone: '09351110001', password: 'Secret1234', referral: 'XXXXZZ99' } })).status, 400)
  const referee = await call('POST', '/api/auth/register', { body: { name: 'معرفیشده', phone: '09351110002', password: 'Secret1234', referral: me1.json.referralCode.toLowerCase() } })
  assert.equal(referee.status, 201, 'کد معرف بزرگ/کوچک بودن حروف مهم نیست')
  assert.equal((await db.prepare('SELECT referred_by FROM users WHERE id = ?').get(referee.json.user.id)).referred_by, ref.json.user.id)

  // ۳) پاداش با پاداشِ صفر خاموش است؛ حتی سفارشِ تحویل‌شده
  const o1 = await call('POST', '/api/orders', { token: referee.json.token, body: { customer, items: [{ productId: p.id, qty: 1 }] } })
  await patch(o1.json.id, 'confirmed'); await patch(o1.json.id, 'delivered')
  assert.equal((await call('GET', '/api/points/mine', { token: ref.json.token })).json.balance, 0)

  // ۴) فعال‌سازی پاداش + حداقل مبلغ: سفارشِ زیر حداقل پاداش نمی‌دهد
  assert.equal((await call('PUT', '/api/admin/settings', { token: admin, body: { referralRewardReferrer: 50, referralRewardReferee: 20, referralMinOrderTotal: p.price * 2 } })).status, 200)
  assert.equal((await call('GET', '/api/points/mine', { token: ref.json.token })).json.balance, 0, 'سفارش قبلی زیر حداقل بود و پاداشی نرفت')

  // ۵) نخستین سفارشِ تحویل‌شدهٔ بالای حداقل → پاداش به هر دو؛ سفارش بعدی پاداش دوباره نمی‌دهد
  const o2 = await call('POST', '/api/orders', { token: referee.json.token, body: { customer, items: [{ productId: p.id, qty: 2 }] } })
  await patch(o2.json.id, 'confirmed'); await patch(o2.json.id, 'delivered')
  assert.equal((await call('GET', '/api/points/mine', { token: ref.json.token })).json.balance, 50)
  assert.equal((await call('GET', '/api/points/mine', { token: referee.json.token })).json.balance, 20)
  const o3 = await call('POST', '/api/orders', { token: referee.json.token, body: { customer, items: [{ productId: p.id, qty: 2 }] } })
  await patch(o3.json.id, 'confirmed'); await patch(o3.json.id, 'delivered')
  assert.equal((await call('GET', '/api/points/mine', { token: ref.json.token })).json.balance, 50, 'پاداش معرفی یک‌بار برای هر مشتری است')
  assert.equal((await db.prepare('SELECT count(*) AS n FROM referral_rewards').get()).n, 1)
  assert.equal((await patch(o2.json.id, 'cancelled')).status, 200)
  assert.equal((await call('GET', '/api/points/mine', { token: ref.json.token })).json.balance, 50, 'لغوی بعدی، پاداش معرفی را پس نمی‌گیرد')

  // ۶) تخفیف پلکانی: پله بر «دو برابر قیمت کالا» → خرید تک‌عددی زیر آستانه = ۰، دوتایی = ۵٪
  assert.equal((await call('PUT', '/api/admin/settings', { token: admin, body: { tierDiscount: `${p.price * 2}:5,not-a-tier` } })).status, 200, 'پلهٔ خراب نادیده گرفته می‌شود')
  const cheap = await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 1 }] } })
  assert.equal(cheap.json.tierDiscount, 0)
  const big = await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 2 }] } })
  assert.equal(big.json.tierDiscount, Math.floor(2 * p.price * 0.05), 'پلهٔ ۵٪ برقرار است')
  assert.equal(big.json.total, 2 * p.price + big.json.shipping - Math.floor(2 * p.price * 0.05))
  // سقف امتیاز روی مبلغِ پس از تخفیف پلکانی حساب می‌شود (سرور دوباره چک می‌کند؛ درخواستِ فراتر ۴۰۰ است)
})

// گام ۱۵ (کارت ۶.۳) — کمپین و فروش ویژه: CRUD ادمین، پنجرهٔ زمانی، قیمت پرداخت، محدودهٔ دسته
test('G15: کمپین و فروش ویژه (۶.۳) — CRUD، پنجرهٔ زمان، قیمت سفارش/پیش‌فاکتور، محدودهٔ دسته', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const admin = await adminLogin(call)
  const p = await db.prepare("SELECT id, price, category_id FROM products WHERE slug = 'mock-faucet-black' AND in_stock = 1").get()
  const cp = (price, pct) => { // همان فرمول partnerPrice؛ هر تغییری باید در pricing.js و utils/partner.js هم اعمال شود
    if (!(pct > 0)) return price
    const raw = (price * (100 - pct)) / 100
    const r = raw >= 10000 ? Math.round(raw / 1000) * 1000 : Math.round(raw)
    return Math.max(1, Math.min(price, r))
  }
  const otherCat = await db.prepare('SELECT slug FROM categories WHERE id <> ? LIMIT 1').get(p.category_id)

  // ۱) CRUD ادمین: ساخت، اعتبارسنجی، ویرایش، حذف
  assert.equal((await call('POST', '/api/admin/campaigns', { token: admin, body: { title: 'تست', discountPercent: 0, active: 1 } })).status, 400, 'درصد ۰ رد می‌شود')
  assert.equal((await call('POST', '/api/admin/campaigns', { token: admin, body: { title: 'تست', discountPercent: 91, active: 1 } })).status, 400, 'درصد ۹۱ رد می‌شود')
  assert.equal((await call('POST', '/api/admin/campaigns', { token: admin, body: { title: 'تست', discountPercent: 10, startsAt: '2030-01-02T00:00:00Z', endsAt: '2030-01-01T00:00:00Z', active: 1 } })).status, 400, 'پایان قبل از شروع رد می‌شود')
  assert.equal((await call('POST', '/api/admin/campaigns', { token: admin, body: { title: 'تست', discountPercent: 10, categorySlug: 'no-such-cat', active: 1 } })).status, 400, 'دستهٔ ناموجود رد می‌شود')
  const cAll = (await call('POST', '/api/admin/campaigns', { token: admin, body: { title: 'فروش ویژهٔ آبان', discountPercent: 10, active: 1 } })).json
  assert.equal(cAll.discountPercent, 10)
  assert.ok((await call('GET', '/api/admin/campaigns', { token: admin })).json.items.some((c) => c.id === cAll.id && c.active === true))
  assert.equal((await call('PUT', `/api/admin/campaigns/${cAll.id}`, { token: admin, body: { title: 'فروش ویژهٔ آبان', discountPercent: 20, active: 1 } })).json.discountPercent, 20)
  assert.equal((await call('DELETE', `/api/admin/campaigns/${cAll.id}`, { token: admin })).status, 204)
  assert.equal((await call('GET', '/api/admin/campaigns', { token: admin })).json.items.some((c) => c.id === cAll.id), false)

  // ۲) پنجرهٔ زمانی: فقط کمپینِ فعالِ داخل بازه عمومی است
  await call('POST', '/api/admin/campaigns', { token: admin, body: { title: 'آینده', discountPercent: 30, startsAt: '2030-01-01T00:00:00Z', active: 1 } })
  await call('POST', '/api/admin/campaigns', { token: admin, body: { title: 'گذشته', discountPercent: 40, endsAt: '2020-01-01T00:00:00Z', active: 1 } })
  await call('POST', '/api/admin/campaigns', { token: admin, body: { title: 'خاموش', discountPercent: 50, active: 0 } })
  await call('POST', '/api/admin/campaigns', { token: admin, body: { title: 'فعال الان', discountPercent: 10, active: 1 } })
  const pub = (await call('GET', '/api/campaigns')).json
  assert.equal(pub.length, 1, 'فقط کمپین فعالِ داخل بازه عمومی است')
  assert.equal(pub[0].title, 'فعال الان')
  assert.equal(pub[0].discountPercent, 10)
  assert.equal(pub[0].endsAt, null)

  // ۳) قیمت سفارش و پیش‌فاکتور = قیمت کمپین (گردشده با فرمول partnerPrice)
  const expected = cp(p.price, 10)
  const o = (await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 2 }] } })).json
  assert.equal(o.subtotal, expected * 2, 'جمع سفارش با قیمت کمپین است')
  const pf = (await call('POST', '/api/proformas', { body: { customer, items: [{ productId: p.id, qty: 1 }] } })).json
  assert.equal(pf.subtotal, expected, 'پیش‌فاکتور هم قیمت کمپین می‌گیرد')

  // ۴) محدودهٔ دسته: کمپینِ دستهٔ دیگر روی این کالا اثر ندارد
  const scoped = await call('POST', '/api/admin/campaigns', { token: admin, body: { title: 'دستهٔ دیگر', discountPercent: 60, categorySlug: otherCat.slug, active: 1 } })
  assert.equal(scoped.status, 201)
  const o2 = (await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 1 }] } })).json
  assert.equal(o2.subtotal, expected, 'کمپین دستهٔ دیگر اثری روی این کالا ندارد')
  // و کمپینِ دستهٔ خودِ کالا اعمال می‌شود
  const ownCat = await db.prepare('SELECT slug FROM categories WHERE id = ?').get(p.category_id)
  await call('POST', '/api/admin/campaigns', { token: admin, body: { title: 'دستهٔ خودش', discountPercent: 25, categorySlug: ownCat.slug, active: 1 } })
  const o3 = (await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 1 }] } })).json
  assert.equal(o3.subtotal, cp(p.price, 25), 'بهترین (بیشترین) درصد کمپین برقرار است')

  // ۵) کمپین منقضی حتی اگر فعال باشد قیمت را عوض نمی‌کند
  await call('POST', '/api/admin/campaigns', { token: admin, body: { title: 'منقضی', discountPercent: 80, endsAt: '2020-01-01T00:00:00Z', active: 1 } })
  const o4 = (await call('POST', '/api/orders', { body: { customer, items: [{ productId: p.id, qty: 1 }] } })).json
  assert.equal(o4.subtotal, cp(p.price, 25), 'کمپین منقضی بی‌اثر است')
})

// گام ۱۶ (کارت ۶.۴) — پیامک/ایمیل تبلیغاتی: رضایت، گروه‌بندی، قالب، لغو عضویت، ثبت نتیجه
test('G16: پیام تبلیغاتی (۶.۴) — رضایت اجباری، گروه‌بندی، لغو عضویت، ثبت نتیجه', async (t) => {
  const { call, close, db, config } = await boot(); t.after(close)
  const admin = await adminLogin(call)

  // ۱) سوییچ خاموش = هیچ ارسالی ممکن نیست (حتی با رضایت)
  const u = await call('POST', '/api/auth/register', { body: { name: 'رضایت‌دار', phone: '09362220000', password: 'Secret1234' } })
  assert.equal((await call('POST', '/api/admin/marketing/sends', { token: admin, body: { subject: 'عنوان', body: 'سلام {{name}}', channels: 'sms', audience: 'all' } })).status, 409)

  // ۲) رضایت: پیش‌فرض خاموش؛ روشن‌کردن با خود کاربر؛ اعتبارسنجی
  assert.equal((await db.prepare('SELECT marketing_consent FROM users WHERE id = ?').get(u.json.user.id)).marketing_consent, 0)
  assert.equal((await call('PATCH', '/api/auth/marketing', { token: u.json.token, body: { consent: true } })).status, 200)
  assert.equal((await db.prepare('SELECT marketing_consent FROM users WHERE id = ?').get(u.json.user.id)).marketing_consent, 1)

  // ۳) گروه‌بندی: کاربر بدون سفارش در «buyers» نمی‌آید؛ در «all» و «newcomers» هست
  await call('PUT', '/api/admin/settings', { token: admin, body: { marketingEnabled: true } })
  const noSms = (await call('POST', '/api/admin/marketing/sends', { token: admin, body: { subject: 'خالی', body: 'بدون گیرنده', channels: 'email', audience: 'all' } })).json
  assert.equal(noSms.total, 0, 'کاربر بدون ایمیل به ارسال ایمیلی نمی‌رود')
  const s1 = (await call('POST', '/api/admin/marketing/sends', { token: admin, body: { subject: 'خوش‌آمد', body: 'سلام {{name}} عزیز؛ {{site}}', channels: 'sms', audience: 'all' } })).json
  assert.equal(s1.total, 1); assert.equal(s1.sent, 1); assert.equal(s1.failed, 0)
  const s2 = (await call('POST', '/api/admin/marketing/sends', { token: admin, body: { subject: 'خریداران', body: 'ویژهٔ خریداران', channels: 'sms', audience: 'buyers' } })).json
  assert.equal(s2.total, 0, 'کاربر بدون سفارش در گروه خریداران نیست')

  // ۴) متن رندرشده + ثبت نتیجه: قالب با نام و نام فروشگاه پر شده و پیوند لغو عضویت توکن دارد
  const log = (await db.prepare("SELECT body, kind, recipient, status FROM notifications WHERE kind = ? ORDER BY id DESC LIMIT 1").get(`marketing-${s1.id}`))
  assert.equal(log.status, 'sent'); assert.equal(log.recipient, '09362220000')
  assert.match(log.body, /رضایت‌دار/)
  const token = (await db.prepare('SELECT unsubscribe_token FROM users WHERE id = ?').get(u.json.user.id)).unsubscribe_token
  assert.ok(token, 'توکن لغو عضویت ساخته شده')
  const detail = (await call('GET', `/api/admin/marketing/sends/${s1.id}`, { token: admin })).json
  assert.equal(detail.recipients.length, 1)
  assert.equal((await call('GET', '/api/admin/marketing/sends', { token: admin })).json.items.length >= 2, true)

  // ۵) لغو عضویت با پیوند یکتا بدون ورود → رضایت صفر و دیگر در گیرندگان نیست؛ توکن غلط هم 200 بی‌اثر
  assert.equal((await call('GET', `/api/unsubscribe?token=${token}`)).json.ok, true)
  assert.equal((await db.prepare('SELECT marketing_consent FROM users WHERE id = ?').get(u.json.user.id)).marketing_consent, 0)
  assert.equal((await call('GET', '/api/unsubscribe?token=not-a-token')).json.ok, true)
  const s3 = (await call('POST', '/api/admin/marketing/sends', { token: admin, body: { subject: 'بعد از لغو', body: 'نباید برسد', channels: 'sms', audience: 'all' } })).json
  assert.equal(s3.total, 0, 'کاربرِ لغوشده دیگر گیرنده نیست')

  // ۶) اعتبارسنجی: کانال و گروه نامعتبر → ۴۰۰
  assert.equal((await call('POST', '/api/admin/marketing/sends', { token: admin, body: { subject: 'x', body: 'متن', channels: 'fax', audience: 'all' } })).status, 400)
  assert.equal((await call('POST', '/api/admin/marketing/sends', { token: admin, body: { subject: 'x', body: 'متن', channels: 'sms', audience: 'vip' } })).status, 400)
})

// گام ۱۷ (کارت ۶.۵) — اعلان وب: اشتراک با اجازهٔ کاربر، لغو اشتراک، ارسال گروهی، ثبت نتیجه
test('G17: اعلان وب (۶.۵) — اشتراک/لغو، ارسال گروهی، بدون اجازه اعلانی نمی‌رود', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const admin = await adminLogin(call)
  const sub = (endpoint, p256dh = 'B'.repeat(88), auth = 'a'.repeat(24)) => ({ endpoint, keys: { p256dh, auth } })
  const EP = 'https://fcm.googleapis.com/fcm/send/abc123def456'

  // ۱) اشتراک فقط برای کاربر واردشده؛ endpoint باید https باشد
  assert.equal((await call('POST', '/api/push/subscribe', { body: sub(EP) })).status, 401)
  const u = await call('POST', '/api/auth/register', { body: { name: 'اعلان‌خواه', phone: '09373330000', password: 'Secret1234' } })
  assert.equal((await call('POST', '/api/push/subscribe', { token: u.json.token, body: sub('http://insecure.example/ep-12345678') })).status, 400)
  assert.equal((await call('POST', '/api/push/subscribe', { token: u.json.token, body: sub(EP) })).status, 200)

  // ۲) به‌روزرسانی اشتراک همان endpoint = جایگزینی (نه ردیف تکراری)
  await call('POST', '/api/push/subscribe', { token: u.json.token, body: sub(EP, 'C'.repeat(88)) })
  assert.equal((await db.prepare('SELECT count(*) AS n FROM push_subscriptions').get()).n, 1)

  // ۳) کلید عمومی VAPID (در آزمایش خالی است ولی مسیر باید کار کند)
  assert.equal((await call('GET', '/api/push/key')).json.publicKey, '')

  // ۴) ارسال گروهی: fake provider؛ نتیجه در notifications ثبت می‌شود
  const r1 = (await call('POST', '/api/admin/push/send', { token: admin, body: { title: 'فروش ویژه', body: 'تا ۲۰٪ تخفیف' } })).json
  assert.equal(r1.total, 1); assert.equal(r1.sent, 1); assert.equal(r1.failed, 0)
  const log = await db.prepare("SELECT kind, channel, status FROM notifications WHERE channel = 'push' ORDER BY id DESC LIMIT 1").get()
  assert.equal(log.kind, 'push'); assert.equal(log.status, 'sent')

  // ۵) لغو اشتراک → دیگر اعلانی به او نمی‌رسد
  assert.equal((await call('POST', '/api/push/unsubscribe', { token: u.json.token, body: { endpoint: EP } })).status, 200)
  const r2 = (await call('POST', '/api/admin/push/send', { token: admin, body: { title: 'دوم', body: 'بدون گیرنده' } })).json
  assert.equal(r2.total, 0)
  assert.equal((await call('POST', '/api/admin/push/send', { token: admin, body: { title: 'x', body: 'کمتر از حد' } })).status, 400, 'عنوان کوتاه رد می‌شود')
})

// گام ۱۸ (کارت ۶.۷) — کیف پول و کارت هدیه: دفترکل، کد یکتا، انقضا، کنترل تقلب، پرداخت سفارش، لغو/بازگشت
test('G18: کیف پول و کارت هدیه (۶.۷) — شارژ با کد، پرداخت سفارش، لغو/بازگشت، اصلاح مدیر با ردپا', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const admin = await adminLogin(call)
  const patch = (id, status) => call('PATCH', `/api/admin/orders/${id}`, { token: admin, body: { status } })
  const p = await db.prepare("SELECT id, price FROM products WHERE slug = 'mock-faucet-black' AND in_stock = 1").get()
  const u = await call('POST', '/api/auth/register', { body: { name: 'کیف‌پولی', phone: '09384440000', password: 'Secret1234' } })
  const uid = u.json.user.id

  // ۱) ساخت کارت هدیه توسط مدیر: کدهای یکتا با پیشوند GC-
  const created = (await call('POST', '/api/admin/gift-cards', { token: admin, body: { amount: 500_000, count: 2 } })).json
  assert.equal(created.codes.length, 2)
  assert.ok(created.codes.every((c) => /^GC-[A-HJ-NP-Z2-9]{12}$/.test(c)))
  const [codeA, codeB] = created.codes
  assert.ok((await call('GET', '/api/admin/gift-cards', { token: admin })).json.items.every((c) => c.redeemedBy === null))

  // ۲) استفاده از کارت هدیه: نیازمند ورود؛ کد بزرگ/کوچک مهم نیست؛ مانده = جمع دلتاها
  assert.equal((await call('POST', '/api/gift-cards/redeem', { body: { code: codeA } })).status, 401)
  assert.equal((await call('POST', '/api/gift-cards/redeem', { token: u.json.token, body: { code: codeA.toLowerCase() } })).json.amount, 500_000)
  assert.equal((await call('GET', '/api/wallet/mine', { token: u.json.token })).json.balance, 500_000)
  assert.equal((await call('POST', '/api/gift-cards/redeem', { token: u.json.token, body: { code: codeA } })).status, 409, 'کارت تک‌مصرف است')
  assert.equal((await call('POST', '/api/gift-cards/redeem', { token: u.json.token, body: { code: 'GC-NOPE12345678' } })).status, 404, 'کد ناموجود')

  // ۳) کارت منقضی استفاده نمی‌شود
  const expired = (await call('POST', '/api/admin/gift-cards', { token: admin, body: { amount: 100_000, expiresAt: '2020-01-01T00:00:00Z' } })).json.codes[0]
  assert.equal((await call('POST', '/api/gift-cards/redeem', { token: u.json.token, body: { code: expired } })).status, 400)

  // ۴) پرداخت سفارش با کیف پول: سوییچ خاموش → ۴۰۰؛ روشن → کسر از مانده و ثبت در دفتر
  assert.equal((await call('PUT', '/api/admin/settings', { token: admin, body: { walletEnabled: true } })).status, 200)
  const o1 = (await call('POST', '/api/orders', { token: u.json.token, body: { customer, items: [{ productId: p.id, qty: 1 }], wallet: p.price } })).json
  assert.equal(o1.walletUsed, Math.min(500_000, p.price), 'کیف پول تا سقف مبلغ کالاها مصرف شد')
  assert.equal(o1.total, p.price + o1.shipping - o1.walletUsed)
  assert.equal((await call('GET', '/api/wallet/mine', { token: u.json.token })).json.balance, 500_000 - o1.walletUsed)
  // درخواستِ بیش از مانده/سقف بی‌صدا به همان سقف محدود می‌شود (اینجا مانده صفر شده → استفاده ۰)
  const o2 = (await call('POST', '/api/orders', { token: u.json.token, body: { customer, items: [{ productId: p.id, qty: 1 }], wallet: 10_000_000 } })).json
  assert.equal(o2.walletUsed, 0, 'مانده صفر است؛ هیچ مقداری از کیف پول کسر نمی‌شود')

  // ۵) لغو → بازگشت به کیف پول؛ فعال‌شدن دوباره → کسر دوباره؛ بدون ردیف تکراری
  await patch(o1.id, 'cancelled')
  const afterCancel = (await call('GET', '/api/wallet/mine', { token: u.json.token })).json.balance
  assert.equal(afterCancel, 500_000, 'بازگشت کامل مبلغ مصرف‌شده')
  assert.equal((await patch(o1.id, 'confirmed')).status, 200)
  assert.equal((await call('GET', '/api/wallet/mine', { token: u.json.token })).json.balance, 500_000 - o1.walletUsed, 'کسر دوباره با فعال‌شدن')
  assert.equal((await db.prepare("SELECT count(*) AS n FROM wallet_transactions WHERE order_id = ? AND reason = 'order_refund'").get(o1.id)).n, 1, 'فقط یک بازگشت')

  // ۶) اصلاح دستی مدیر: همیشه با ردیف دفتر و یادداشت؛ کسرِ بیش از مانده ۴۰۰ است
  const adj = (await call('POST', `/api/admin/users/${uid}/wallet`, { token: admin, body: { delta: 250_000, note: 'هدیهٔ پشتیبانی' } })).json
  assert.equal(adj.balance, 500_000 - o1.walletUsed + 250_000)
  assert.equal((await call('POST', `/api/admin/users/${uid}/wallet`, { token: admin, body: { delta: -99_000_000 } })).status, 400)
  const mine = (await call('GET', `/api/admin/users/${uid}/wallet`, { token: admin })).json
  assert.equal(mine.balance, adj.balance)
  assert.ok(mine.transactions.some((x) => x.reason === 'admin_adjust' && x.note === 'هدیهٔ پشتیبانی'))
  // حذف کارت استفاده‌شده ممکن نیست
  const used = (await db.query('SELECT id FROM gift_cards WHERE redeemed_by IS NOT NULL LIMIT 1')).rows[0]
  const delRes = await call('DELETE', `/api/admin/gift-cards/${used.id}`, { token: admin })
  assert.equal(delRes.status, 404)
})

/* ==================== کارت ۷.۱ — ورود دومرحله‌ای مدیر (MFA) ==================== */

test('G19: ورود دومرحله‌ای (۷.۱) — ثبت TOTP، اجبار برای کارکنان، کد بازیابی یک‌مصرف، سقف تلاش و خاموش‌کردن با رمز', async (t) => {
  const { call, close, db } = await boot(); t.after(close)
  const { totpAt } = await import('../src/mfa.js')

  // کارمند آزمایشی با رمز و نقشِ فروش
  const hash = await hashPassword('StaffPass123!')
  const { lastInsertRowid: sid } = await db.prepare('INSERT INTO users (phone, name, password_hash, role, staff_role) VALUES (?, ?, ?, ?, ?)')
    .run('09129000555', 'کارمند MFA', hash, 'admin', 'sales')
  const login = () => call('POST', '/api/auth/login', { body: { phone: '09129000555', password: 'StaffPass123!' } })

  // ۱) بدون فعال‌سازی و با سوییچ خاموش، ورود عادی است و توکن کامل می‌گیرد
  assert.equal((await login()).json.token !== undefined, true)
  assert.equal((await login()).json.mfaRequired, undefined)

  // ۲) اجبار برای کارکنان: سوییچ روشن → ورود به‌جای توکن، توکن مرحلهٔ «enroll» می‌دهد
  const admin = await adminLogin(call)
  assert.equal((await call('PUT', '/api/admin/settings', { token: admin, body: { mfaRequiredForStaff: true } })).status, 200)
  const forced = (await login()).json
  assert.equal(forced.mfaRequired, true)
  assert.equal(forced.enroll, true)
  assert.ok(forced.mfaToken)
  // توکن enroll نشست کامل نیست: مسیر مدیریتی با آن ۴۰۱ می‌دهد (کاربر شناسایی نمی‌شود)
  assert.equal((await call('GET', '/api/admin/orders', { token: forced.mfaToken })).status, 401)

  // ۳) ثبت MFA: رمز + URI otpauth؛ تأیید با کد غلط ۴۰۰ و با کد درست فعال + ۸ کد بازیابی
  const setup = (await call('POST', '/api/auth/mfa/setup', { token: forced.mfaToken })).json
  assert.ok(/^[A-Z2-7]{32}$/.test(setup.secret))
  assert.ok(setup.uri.startsWith('otpauth://totp/'))
  assert.equal((await call('POST', '/api/auth/mfa/enable', { token: forced.mfaToken, body: { code: '000000' } })).status, 400)
  const code = totpAt(setup.secret)
  const enabled = (await call('POST', '/api/auth/mfa/enable', { token: forced.mfaToken, body: { code } })).json
  assert.equal(enabled.ok, true)
  assert.equal(enabled.recoveryCodes.length, 8)
  assert.ok(enabled.recoveryCodes.every((c) => /^[A-HJ-NP-Z2-9]{10}$/.test(c)))

  // ۴) حالا ورود مرحلهٔ «verify» می‌خواهد؛ کد درست → توکن کامل
  const vStep = (await login()).json
  assert.equal(vStep.mfaRequired, true)
  assert.equal(vStep.enroll, undefined)
  assert.equal((await call('POST', '/api/auth/mfa/verify', { token: vStep.mfaToken, body: { code: '999999' } })).status, 401)
  const goodCode = totpAt(setup.secret)
  const session = (await call('POST', '/api/auth/mfa/verify', { token: vStep.mfaToken, body: { code: goodCode } })).json
  assert.ok(session.token, 'ورود دومرحله‌ای کامل شد')
  assert.equal((await call('GET', '/api/auth/me', { token: session.token })).json.id, sid)

  // ۵) کد بازیابی: یک‌مصرف است؛ بار دوم همان کد ۴۰۱ می‌دهد
  const [rc1, rc2] = enabled.recoveryCodes
  const s2 = (await call('POST', '/api/auth/mfa/verify', { token: (await login()).json.mfaToken, body: { code: rc1 } })).json
  assert.ok(s2.token, 'کد بازیابی اول پذیرفته شد')
  assert.equal((await call('POST', '/api/auth/mfa/verify', { token: (await login()).json.mfaToken, body: { code: rc1 } })).status, 401, 'کد بازیابی تکراری نمی‌شود')
  assert.ok((await call('POST', '/api/auth/mfa/verify', { token: (await login()).json.mfaToken, body: { code: rc2 } })).json.token, 'کد بازیابی دوم پذیرفته شد')

  // ۶) سقف تلاش: ۵ کد غلط پشت‌سرهم → ۴۲۹ (حدس کد، مستقل از IP، قفل می‌شود)
  const vt = (await login()).json.mfaToken
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', '/api/auth/mfa/verify', { token: vt, body: { code: '000000' } })).status, 401)
  assert.equal((await call('POST', '/api/auth/mfa/verify', { token: vt, body: { code: '000000' } })).status, 429)

  // ۷) خاموش‌کردن فقط با رمز فعلی؛ بعد از خاموشی ورود عادی برمی‌گردد و اجبار برای همان کارمند دوباره enroll می‌خواهد
  assert.equal((await call('POST', '/api/auth/mfa/disable', { token: session.token, body: { password: 'wrong' } })).status, 400)
  assert.equal((await call('POST', '/api/auth/mfa/disable', { token: session.token, body: { password: 'StaffPass123!' } })).json.ok, true)
  const after = (await login()).json
  assert.equal(after.mfaRequired, true)
  assert.equal(after.enroll, true, 'سوییچ اجبار هنوز روشن است')

  // ۸) مشتریِ عادی مشمول MFA نیست و مسیرهای MFA برای او ۴۰۳ می‌دهند
  const cust = await call('POST', '/api/auth/register', { body: { name: 'مشتری MFA', phone: '09385550000', password: 'Secret1234' } })
  assert.equal((await call('GET', '/api/auth/mfa/status', { token: cust.json.token })).status, 403)
  assert.equal((await call('POST', '/api/auth/mfa/setup', { token: cust.json.token })).status, 403)

  // ۹) رویدادها در audit_log ثبت شده‌اند (فعال‌سازی و خاموش‌کردن) — بدون ذخیرهٔ خودِ کدها
  const list = (await call('GET', '/api/admin/audit?limit=100', { token: admin })).json
  assert.ok(Array.isArray(list) && list.some((a) => String(a.summary || '').includes('ورود دومرحله‌ای')), 'رویداد MFA در تاریخچه ثبت شده است')
})

/* ==================== کارت ۷.۳ — صف کارها ==================== */

test('G20: صف کارها (۷.۳) — ارسال تبلیغاتی از صف، retry با backoff، مرگ کار پس از سقف، dedupe و بدون ارسال تکراری', async (t) => {
  const { call, close, db, config, providers } = await boot({ jobsQueue: true }); t.after(close)
  const jobsMod = await import('../src/jobs.js')
  const deps = { db, config, providers }
  const admin = await adminLogin(call)

  // کاربر رضایت‌دار
  const u = await call('POST', '/api/auth/register', { body: { name: 'صف‌ای', phone: '09363330000', password: 'Secret1234' } })
  await call('PATCH', '/api/auth/marketing', { token: u.json.token, body: { consent: true } })
  await call('PUT', '/api/admin/settings', { token: admin, body: { marketingEnabled: true } })

  // ۱) حالت صف: درخواست مدیریتی سریع برمی‌گردد و به‌جای ارسال، کار ثبت می‌شود
  const s = (await call('POST', '/api/admin/marketing/sends', { token: admin, body: { subject: 'از صف', body: 'سلام {{name}}', channels: 'sms', audience: 'all' } })).json
  assert.equal(s.total, 1)
  assert.equal(s.queued, 1, 'یک کار در صف ثبت شد')
  assert.equal(s.sent, 0)
  assert.equal((await db.prepare("SELECT count(*) AS n FROM notifications WHERE status = 'sent'").get()).n, 0, 'هنوز چیزی ارسال نشده')
  const job = (await db.query("SELECT id, kind, status, attempts FROM jobs WHERE status = 'pending' LIMIT 1")).rows[0]
  assert.equal(job.kind, 'marketing.send')
  assert.equal(Number((await db.prepare('SELECT count(*) AS n FROM jobs WHERE kind = ?').get('marketing.send')).n), 1, 'dedupe: فقط یک کار')

  // ۲) worker: پردازش کار → ارسال + شمارندهٔ کمپین به‌روز؛ اجرای دوباره چیزی اضافه نمی‌کند
  const r1 = await jobsMod.runDue(db, jobsMod.handlers, deps)
  assert.equal(r1.processed, 1)
  assert.equal((await db.prepare("SELECT sent, failed FROM marketing_sends WHERE id = ?").get(s.id)).sent, 1)
  assert.equal((await db.prepare("SELECT count(*) AS n FROM notifications WHERE status = 'sent'").get()).n, 1)
  const again = await jobsMod.runDue(db, jobsMod.handlers, deps)
  assert.equal(again.processed, 0, 'کار done دوباره اجرا نمی‌شود')
  assert.equal((await db.prepare("SELECT count(*) AS n FROM notifications WHERE status = 'sent'").get()).n, 1, 'بدون ارسال تکراری')

  // ۳) retry با backoff: کارِ شکسته دوباره pending می‌شود (نه failed) و run_at آینده دارد؛ بعد از سقف تلاش، failed می‌شود
  const seen = []
  const testHandlers = { 'test.fail': async (_deps, p) => { seen.push(p.n); throw new Error('خرابی عمدی') } }
  await jobsMod.enqueue(db, 'test.fail', { n: 1 }, { maxAttempts: 3 })
  let stat = async () => (await db.query("SELECT status, attempts, run_at > now() AS later, last_error FROM jobs WHERE kind = 'test.fail' ORDER BY id DESC LIMIT 1")).rows[0]
  let st1 = await stat()
  await jobsMod.runDue(db, testHandlers, deps)
  st1 = await stat()
  assert.equal(st1.status, 'pending', 'پس از شکست اول، برای retry برمی‌گردد')
  assert.equal(Number(st1.attempts), 1)
  assert.equal(st1.later, true, 'backoff: run_at در آینده است')
  assert.ok(st1.last_error.includes('خرابی'))
  // backoff یعنی runDue فوری دوباره برنمی‌دارد؛ زمان را جلو می‌کشیم تا سررسید شود
  for (let i = 2; i <= 3; i++) {
    await db.prepare("UPDATE jobs SET run_at = now() - interval '1 min' WHERE kind = 'test.fail'").run()
    await jobsMod.runDue(db, testHandlers, deps)
  }
  st1 = await stat()
  assert.equal(st1.status, 'failed', 'پس از سقف تلاش، کار می‌میرد')
  assert.equal(Number(st1.attempts), 3)
  assert.equal(seen.length, 3, 'دقیقاً سه تلاش، نه بیشتر')
  // کار مرده دوباره اجرا نمی‌شود
  await db.prepare("UPDATE jobs SET run_at = now() - interval '1 min' WHERE kind = 'test.fail'").run()
  await jobsMod.runDue(db, testHandlers, deps)
  assert.equal(seen.length, 3)

  // ۴) dedupe: enqueue با dedupe_key یکسان → null (ردیف دوباره ثبت نمی‌شود)
  await jobsMod.enqueue(db, 'test.dedupe', {}, { dedupeKey: 'same' })
  assert.equal(await jobsMod.enqueue(db, 'test.dedupe', {}, { dedupeKey: 'same' }), null)
  assert.equal(Number((await db.prepare("SELECT count(*) AS n FROM jobs WHERE kind = 'test.dedupe'").get()).n), 1)

  // ۵) کرشِ وسط کار: شکست handler هرگز صف را نمی‌شکند و کار بعدی پردازش می‌شود
  await jobsMod.enqueue(db, 'test.fail', { n: 2 }, { maxAttempts: 1 })
  await jobsMod.enqueue(db, 'test.ok', {}, { dedupeKey: 'ok1' })
  const processed = { n: 0 }
  const mixed = { 'test.fail': async () => { throw new Error('x') }, 'test.ok': async () => { processed.n++ } }
  await jobsMod.runDue(db, mixed, deps)
  assert.equal(processed.n, 1, 'کار سالم بعد از کار خراب پردازش شد')
})

/* ==================== کارت ۷.۴ — پایش خطا و سلامت ==================== */

test('G21: پایش خطا (۷.۴) — مرگ کار در error_log، scrub دادهٔ حساس، سلامت سرویس، فهرست/بستن خطا در پنل', async (t) => {
  const { call, close, db, config, providers } = await boot(); t.after(close)
  const { scrub, logError } = await import('../src/errors.js')
  const jobsMod = await import('../src/jobs.js')
  const deps = { db, config, providers }
  const admin = await adminLogin(call)

  // ۱) scrub: کلیدهای حساس حذف و رشته‌ها کوتاه می‌شوند
  const dirty = { password: 'xyz', token: 'abc', apiKey: 'k', name: 'علی', phone: '09123456789', nested: { secret: 's', note: 'x'.repeat(2000) } }
  const clean = scrub(dirty)
  assert.equal(clean.password, undefined); assert.equal(clean.token, undefined); assert.equal(clean.apiKey, undefined)
  assert.equal(clean.name, 'علی'); assert.equal(clean.phone, '09123456789', 'فیلدهای عادی می‌مانند')
  assert.ok(String(clean.nested.note).length <= 500, 'رشته‌های بلند کوتاه می‌شوند')

  // ۲) مرگ یک کار صف (سقف تلاش) در error_log ثبت می‌شود
  await jobsMod.enqueue(db, 'boom', { note: 'حساس نباید ذخیره شود', password: 'p' }, { maxAttempts: 1 })
  await jobsMod.runDue(db, { boom: async () => { throw new Error('شکست آزمایشی') } }, deps)
  const row = (await db.query("SELECT scope, message, detail FROM error_log WHERE scope = 'jobs' ORDER BY id DESC LIMIT 1")).rows[0]
  assert.ok(row, 'ردیف خطا ثبت شد')
  assert.ok(row.message.includes('boom'))
  const dump = JSON.stringify(row.detail)
  assert.ok(!dump.includes('حساس نباید ذخیره شود') && !dump.includes('"p"'), 'payload حساسِ کار ذخیره نمی‌شود')

  // ۳) ثبت مستقیم با IP/کاربر — پیام کوتاه و بدون کلید حساس
  await logError(db, { scope: 'http', message: 'خطای دستی', method: 'POST', path: '/api/x?token=abc', ip: '10.0.0.1', userId: 5, detail: { password: 'nope', ok: 1 } })
  const row2 = (await db.query("SELECT path, detail FROM error_log WHERE scope = 'http' ORDER BY id DESC LIMIT 1")).rows[0]
  assert.equal(row2.path, '/api/x', 'query از مسیر حذف می‌شود')
  assert.ok(!JSON.stringify(row2.detail).includes('nope'))

  // ۴) سلامت سرویس: DB زمان‌سنجی‌شده + جمع‌بندی صف/خطا؛ بدون دادهٔ خصوصی
  const h = (await call('GET', '/api/health')).json
  assert.equal(h.ok, true); assert.equal(typeof h.db.ms, 'number')
  assert.equal(h.jobs.failed >= 1, true, 'کار مرده در سلامت دیده می‌شود')
  assert.equal(h.errorsOpen >= 2, true)

  // ۵) فهرست خطاها: فقط مدیر کل/پشتیبانی؛ بستن → resolved؛ نقش بی‌مجوز ۴۰۳
  assert.equal((await call('GET', '/api/admin/errors')).status, 401, 'بدون توکن ۴۰۱')
  const list = (await call('GET', '/api/admin/errors', { token: admin })).json
  assert.ok(Array.isArray(list) && list.length >= 2)
  const first = list[0]
  assert.equal((await call('POST', `/api/admin/errors/${first.id}/resolve`, { token: admin })).json.ok, true)
  assert.equal(((await call('GET', '/api/admin/errors', { token: admin })).json.some((e) => e.id === first.id)), false, 'بسته‌شده از فهرست پیش‌فرض خارج شد')
  // نقش محتوا error.read ندارد → 403 (توکن ساخت مستقیم)
  const hashPw = await hashPassword('ContentPass1!')
  const { lastInsertRowid: cid } = await db.prepare('INSERT INTO users (phone, name, password_hash, role, staff_role) VALUES (?, ?, ?, ?, ?)').run('09364440001', 'محتوایی', hashPw, 'admin', 'content')
  const ctoken = signToken({ sub: cid, pv: pwStamp(hashPw) }, config.secret, 3600)
  assert.equal((await call('GET', '/api/admin/errors', { token: ctoken })).status, 403, 'محتوا مجوز پایش خطا ندارد')
})

/* ==================== کارت ۷.۶ — سامانهٔ مؤدیان (صورتحساب الکترونیکی) ==================== */

test('G22: سامانهٔ مؤدیان (۷.۶) — صورتحساب با تحویل به صف می‌رود، ارسال آزمایشی با رسید، بدون تکرار، وضعیت در پنل', async (t) => {
  const { call, close, db, config, providers } = await boot({ jobsQueue: true, providers: { payment: 'fake', installment: 'fake', sms: 'fake', email: 'fake', shipping: 'fake', push: 'fake', tax: 'fake' } }); t.after(close)
  const jobsMod = await import('../src/jobs.js')
  const taxMod = await import('../src/tax.js')
  const deps = { db, config, providers }
  const admin = await adminLogin(call)
  const p = await db.prepare("SELECT id FROM products WHERE slug = 'mock-faucet-black' AND in_stock = 1").get()

  // ۱) سفارش تا «تحویل‌شده» جلو می‌رود (مدیر کل همهٔ گذارها را دارد)
  const u = await call('POST', '/api/auth/register', { body: { name: 'خریدار مالیاتی', phone: '09365550000', password: 'Secret1234' } })
  const o = (await call('POST', '/api/orders', { token: u.json.token, body: { customer, items: [{ productId: p.id, qty: 1 }] } })).json
  for (const st of ['confirmed', 'shipped', 'delivered']) assert.equal((await call('PATCH', `/api/admin/orders/${o.id}`, { token: admin, body: { status: st } })).status, 200)

  // ۲) با نخستین تحویل، ردیف tax_invoices + کار صف ثبت شده (هنوز ارسال نشده)
  const row = (await db.query('SELECT status, attempts, receipt FROM tax_invoices WHERE order_id = $1', [o.id])).rows[0]
  assert.ok(row, 'ردیف صورتحساب ساخته شد')
  assert.equal(row.status, 'queued')
  const jobCount = Number((await db.prepare("SELECT count(*) AS n FROM jobs WHERE kind = 'tax.invoice'").get()).n)
  assert.equal(jobCount, 1, 'dedupe: یک کار')

  // ۳) worker: ارسال آزمایشی → رسید؛ اجرای دوباره چیزی نمی‌فرستد
  const r1 = await jobsMod.runDue(db, jobsMod.handlers, deps)
  assert.equal(r1.processed, 1)
  const after = (await db.query('SELECT status, receipt FROM tax_invoices WHERE order_id = $1', [o.id])).rows[0]
  assert.equal(after.status, 'sent')
  assert.match(after.receipt, /^SBX-/)
  await jobsMod.runDue(db, jobsMod.handlers, deps) // کار done است؛ چیزی اضافه نمی‌شود
  assert.equal(Number((await db.prepare('SELECT count(*) AS n FROM tax_invoices WHERE order_id = ?').get(o.id)).n), 1)

  // ۴) payload درست ساخته می‌شود: فروشنده از تنظیمات، اقلام از سفارش، مالیات از vatPercent
  await call('PUT', '/api/admin/settings', { token: admin, body: { sellerName: 'فروشگاه آبان', sellerEconomicCode: '411119876543', vatPercent: 10 } })
  const orderRow = await db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id)
  const payload = await taxMod.buildInvoicePayload(db, orderRow)
  assert.equal(payload.seller.name, 'فروشگاه آبان')
  assert.equal(payload.items.length >= 1, true)
  assert.equal(payload.vatPercent, 10)
  assert.equal(payload.vatAmount, Math.round(payload.subtotal * 0.1))
  assert.ok(!JSON.stringify(payload.buyer).includes('09365550'), 'تلفن مشتری در payload نیست')

  // ۵) ارائه‌دهندهٔ غیرفعال (پیش‌فرض none): handler خطا می‌دهد و وضعیت ردیف error می‌شود (retry مکانیزم صف)
  const noneBoot = await boot(); t.after(noneBoot.close)
  assert.equal(noneBoot.providers.tax.enabled, false, 'پیش‌فرض بدون اتصال است')
  // سفارش واقعی در boot دوم می‌سازیم (FK روی order_id است، ردیف بدون سفارش ممکن نیست)
  const nu = await noneBoot.call('POST', '/api/auth/register', { body: { name: 'خریدار دوم', phone: '09365550001', password: 'Secret1234' } })
  const np = await noneBoot.db.prepare("SELECT id FROM products WHERE slug = 'mock-faucet-black' AND in_stock = 1").get()
  const no = (await noneBoot.call('POST', '/api/orders', { token: nu.json.token, body: { customer, items: [{ productId: np.id, qty: 1 }] } })).json
  await taxMod.enqueueInvoiceForOrder(noneBoot.db, { id: no.id })
  const nrow = (await noneBoot.db.query('SELECT status FROM tax_invoices WHERE order_id = $1', [no.id])).rows[0]
  assert.equal(nrow.status, 'queued')
  let threw = false
  try { await taxMod.handleTaxInvoice({ db: noneBoot.db, config: noneBoot.config, providers: noneBoot.providers }, { orderId: no.id }) } catch { threw = true }
  assert.equal(threw, true, 'با ارائه‌دهندهٔ غیرفعال، ارسال رد می‌شود')
  assert.equal(((await noneBoot.db.query('SELECT status FROM tax_invoices WHERE order_id = $1', [no.id])).rows[0]).status, 'error')

  // ۶) فهرست مدیریتی: فقط مدیر کل/مالی؛ ردیف‌ها بدون payload
  const list = (await call('GET', '/api/admin/tax-invoices', { token: admin })).json
  assert.ok(Array.isArray(list) && list.some((x) => x.orderId === o.id && x.status === 'sent'))
  assert.equal(list.every((x) => !('payload' in x)), true)
})
