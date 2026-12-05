// ورود ۲۴ محصول «یونیورست» از فاکتور کارفرما به فروشگاه (به درخواست کارفرما — «همینا را فعلا تو سایت بزار»).
// فقط دادهٔ فروش: نام، کد کالا (sku)، موجودی، قیمت فروش نقدی. قیمت خرید عمداً وارد نمی‌شود.
// قیمت منبع ریال است؛ سایت تومان است ⇒ تقسیم بر ۱۰ (فرض اعلام‌شده).
// دسته: شیرآلات (faucets) — برند: Younivers. بدون تصویر؛ بدون توضیحات ساختگی.
// idempotent: slug یکتا (younivers-<کد>)؛ اجرای دوباره چیزی تکراری نمی‌سازد.
import { loadConfig } from '../src/config.js'
import { openDb, tx } from '../src/db.js'
import { logStockMove } from '../src/stock.js'
import { applyWarehouseDelta } from '../src/warehouses.js'

try { process.loadEnvFile?.('.env') } catch { /* ignore */ }
const config = loadConfig()
const db = await openDb(config.databaseUrl, { poolMax: 3, ssl: config.dbSsl })

// [کد کالا, عنوان, موجودی, فروش نقدی (ریال)] — از invoice_products.xlsx (بدون ستون خرید)
const ROWS = [
  [2477, 'یونیورست هانی طلایی مات ب', 2, 28000000],
  [2476, 'یونیورست هانی سفید طلایی ب', 0, 36000000],
  [2475, 'یونیورست زنگوله\u200cای مشکی ب', 3, 26000000],
  [2474, 'یونیورست زنگوله\u200cای کروم ب', 1, 24500000],
  [2092, 'یونیورست زنگوله\u200cای طلایی ب', 3, 46800000],
  [2093, 'یونیورست زنگوله\u200cای سفید طلا ب', 3, 42000000],
  [2091, 'یونیورست زنگوله\u200cای استیل مات ب', 3, 31000000],
  [133, 'یونیورست رسوبگیر مشکی', 2, 37500000],
  [741, 'یونیورست رسوبگیر کروم', 0, 95000000],
  [1784, 'یونیورست رسوبگیر طلایی', 4, 43700000],
  [2281, 'یونیورست رسوبگیر طلایی مات', 2, 46900000],
  [230, 'یونیورست رسوبگیر سفید', 2, 50100000],
  [215, 'یونیورست رسوبگیر آنتیک کروم', 3, 46250000],
  [242, 'یونیورست رسوبگیر آنتیک طلایی', 2, 46700000],
  [848, 'یونیورست رسوبگیر استیل مات', 2, 100000000],
  [203, 'یونیورست ارسین کروم', 3, 59000000],
  [3020, 'یونیورست اترین کروم', 0, 28500000],
  [192, 'یونیورست اترین طلایی', 2, 32000000],
  [465, 'یونیورست آب و هوا اونیکس کروم', 1, 21000000],
  [2469, 'یونیورست آب و هوا اونیکس طلایی', 2, 39000000],
  [2467, 'یونیورست آب و هوا اونیکس سفید', 2, 30750000],
  [1749, 'یونیورست هانی کروم', 2, 20500000],
  [1750, 'یونیورست هانی طلایی', 5, 26000000],
  [212, 'یونیورست ارسین طلایی', 1, 54000000],
]

const cat = (await db.prepare("SELECT id FROM categories WHERE slug = 'faucets'").get())
if (!cat) { console.error('دستهٔ faucets نیست؛ اول seed را اجرا کنید.'); process.exit(1) }
await db.prepare("INSERT INTO brands (name) VALUES ('Younivers') ON CONFLICT (name) DO NOTHING")
const brand = (await db.prepare("SELECT id FROM brands WHERE name = 'Younivers'").get())

let created = 0, skipped = 0
for (const [code, name, stock, rial] of ROWS) {
  const slug = `younivers-${code}`
  if (await db.prepare('SELECT 1 AS x FROM products WHERE slug = ?').get(slug)) { skipped++; continue }
  const price = Math.round(rial / 10) // ریال → تومان
  await tx(db, async () => {
    const id = Number((await db.prepare(`INSERT INTO products (slug, name, category_id, brand_id, price, in_stock, short, specs, images, description, sku, stock, is_mock) VALUES (?, ?, ?, ?, ?, ?, '', '[]', '[]', '', ?, ?, 0)`)
      .run(slug, name, cat.id, brand.id, price, stock > 0 ? 1 : 0, String(code), stock)).lastInsertRowid)
    await logStockMove(db, { productId: id, from: null, to: stock, reason: 'manual', note: 'ورود از فاکتور کارفرما' })
    await applyWarehouseDelta(db, { productId: id, variantId: 0, delta: Number(stock), before: 0 })
  })
  created++
}
console.log(`انجام شد: ${created} محصول ساخته شد، ${skipped} قبلاً بود. (قیمت‌ها تومان؛ ریال ÷ ۱۰)`)
process.exit(0)
