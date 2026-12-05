import { hashPassword } from './auth.js'
import { tx } from './db.js'

// داده نمایشی (فیک) برای دیدن پنل و بخش‌های سایت: کاربران، نظرها، سفارش‌ها و پیام‌های تماس.
// فقط یک‌بار اجرا می‌شود (اگر سفارشی وجود داشته باشد، کاری نمی‌کند).
const names = ['علی رضایی', 'مریم احمدی', 'حسین کریمی', 'زهرا موسوی', 'رضا نوری', 'سارا محمدی', 'امیر حسینی', 'نیلوفر کاظمی']
const cities = ['یزد', 'تهران', 'اصفهان', 'شیراز', 'مشهد', 'کرمان', 'اردکان', 'میبد']
const reviewText = ['کیفیت عالی و ارسال سریع بود.', 'مطابق توضیحات بود؛ راضی‌ام.', 'قیمت مناسب و بسته‌بندی خوب.', 'نصبش ساده بود و کار می‌کند.', 'کمی دیر رسید ولی محصول سالم بود.', 'برای مصرف خانگی کاملاً مناسب است.', 'پیشنهاد می‌کنم.']
const messages = ['سلام، آیا امکان خرید اقساطی هست؟', 'برای نصب بخاری در یزد هزینه نصب چقدر است؟', 'قیمت عمده شیرآلات را می‌خواستم.', 'سفارشم را کی ارسال می‌کنید؟', 'محصول رسیده کمی آسیب دیده است.', 'ساعت کاری فروشگاه حضوری چیست؟']
const statuses = ['pending', 'pending', 'confirmed', 'confirmed', 'shipped', 'shipped', 'delivered', 'delivered', 'delivered', 'cancelled', 'pending', 'confirmed']

export async function seedDemo(db) {
  // مقاله‌های نمایشی وبلاگ (کارت ۵.۳): یک منتشرشده، یک پیش‌نویس، یک زمان‌دار — مستقل از گارد سفارش‌ها
  if (!(await db.prepare('SELECT 1 AS x FROM articles LIMIT 1').get())) {
    const insA = db.prepare('INSERT INTO articles (slug, title, excerpt, body, category, author, active, published_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    const body = 'این یک مقالهٔ نمایشی (دادهٔ فیک) است تا صفحهٔ وبلاگ و جزئیات مقاله قابل دیدن باشد.\n\nپاراگراف دوم نمونه؛ متن واقعی بعداً از پنل مدیریت، بخش «وبلاگ» نوشته می‌شود.'
    await insA.run('demo-buying-guide', 'راهنمای خرید تجهیزات تأسیساتی (نمایشی)', 'خلاصهٔ نمایشی برای دیدن صفحهٔ فهرست وبلاگ.', body, 'آموزش', 'آبان (نمایشی)', 1, new Date(Date.now() - 7 * 86400_000).toISOString())
    await insA.run('demo-draft', 'مقالهٔ پیش‌نویس (نمایشی)', 'این مقاله فقط در پنل دیده می‌شود و برای عموم ۴۰۴ است.', body, 'آموزش', 'آبان (نمایشی)', 0, null)
    await insA.run('demo-scheduled', 'مقالهٔ زمان‌دار (نمایشی)', 'تاریخ انتشارش آینده است؛ تا آن موقع برای عموم ۴۰۴ است.', body, 'اخبار', 'آبان (نمایشی)', 1, new Date(Date.now() + 30 * 86400_000).toISOString())
  }
  if (await db.prepare('SELECT 1 AS x FROM orders LIMIT 1').get()) return false
  // تصویر فیک محصولات (سه شکل مختلف برای هر دسته) و لوگوی فیک برندها (فایل‌های public/products و public/brands)
  await db.prepare("UPDATE products SET image = '/products/' || COALESCE((SELECT pc.slug FROM categories c JOIN categories pc ON pc.id = c.parent_id WHERE c.id = products.category_id), (SELECT c.slug FROM categories c WHERE c.id = products.category_id)) || '-' || (id % 3 + 1)::text || '.svg' WHERE image IS NULL").run()
  const setLogo = db.prepare('UPDATE brands SET logo = ? WHERE id = ? AND logo IS NULL')
  for (const b of await db.prepare('SELECT id, name FROM brands').all()) await setLogo.run(`/brands/${b.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'brand'}.svg`, b.id)
  const hash = await hashPassword('Demo12345')
  await tx(db, async () => {
    const insU = db.prepare('INSERT INTO users (phone, name, password_hash) VALUES (?, ?, ?) ON CONFLICT (phone) DO NOTHING')
    for (const [i, n] of names.entries()) await insU.run(`0935000000${i}`, n, hash)
    const users = await db.prepare("SELECT id FROM users WHERE role = 'customer' ORDER BY id").all()
    const products = await db.prepare('SELECT id, name, price, in_stock FROM products WHERE in_stock = 1 ORDER BY id').all()
    const days = (n) => new Date(Date.now() - n * 86400_000).toISOString()

    // نظرها: بیشتر تأییدشده، تعدادی در انتظار تأیید
    const insR = db.prepare('INSERT INTO reviews (product_id, user_id, rating, body, approved, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
    for (const [i, p] of products.slice(0, 18).entries()) {
      for (let k = 0; k < 1 + (i % 3); k++) await insR.run(p.id, users[(i + k) % users.length].id, 3 + ((i + k) % 3), reviewText[(i + k) % reviewText.length], (i + k) % 4 === 0 ? 0 : 1, days(i + k))
    }

    // سفارش‌ها
    const insO = db.prepare('INSERT INTO orders (user_id, name, phone, city, address, note, status, total, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    const insI = db.prepare('INSERT INTO order_items (order_id, product_id, name, price, qty) VALUES (?, ?, ?, ?, ?)')
    for (const [i, st] of statuses.entries()) {
      const u = users[i % users.length]
      const lines = [products[(i * 5) % products.length], products[(i * 5 + 7) % products.length]].slice(0, 1 + (i % 2)).map((p, k) => ({ p, qty: 1 + ((i + k) % 3) }))
      const total = lines.reduce((s, l) => s + l.p.price * l.qty, 0)
      const createdAt = days(12 - i)
      const id = Number((await insO.run(i % 4 === 3 ? null : u.id, names[i % names.length], `0935000000${i % names.length}`, cities[i % cities.length], `${cities[i % cities.length]}، خیابان نمونه، پلاک ${10 + i}`, i % 3 === 0 ? 'لطفاً قبل از ارسال تماس بگیرید.' : '', st, total, createdAt)).lastInsertRowid)
      await db.prepare('UPDATE orders SET code = ? WHERE id = ?').run(`AB${100000 + id}`, id)
      // زمان‌های وضعیت همساز با وضعیت اولیهٔ دادهٔ نمایشی (مشخص بودن تاریخ، نه ساختن رخداد ساختگی): ارسال = ثبت + ۱ روز، تحویل = ثبت + ۲ روز
      if (st === 'shipped' || st === 'delivered') await db.prepare('UPDATE orders SET shipped_at = ? WHERE id = ? AND shipped_at IS NULL').run(days(12 - i - 1), id)
      if (st === 'delivered') await db.prepare('UPDATE orders SET delivered_at = ? WHERE id = ? AND delivered_at IS NULL').run(days(12 - i - 2), id)
      for (const l of lines) await insI.run(id, l.p.id, l.p.name, l.p.price, l.qty)
    }

    // پیام‌های تماس
    const insM = db.prepare('INSERT INTO contact_messages (name, phone, message, handled, created_at) VALUES (?, ?, ?, ?, ?)')
    for (const [i, m] of messages.entries()) await insM.run(names[(i + 2) % names.length], `0935000000${(i + 2) % names.length}`, m, i % 3 === 0 ? 1 : 0, days(6 - i))
  })
  return true
}
