const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const seg = (s) => encodeURIComponent(s)

export async function buildSitemap(db, siteUrl) {
  const base = siteUrl.replace(/\/$/, '')
  const urls = ['/', '/shop/', '/blog/', '/brand/', '/about-us/', '/contact/', '/faq/', '/rules/', '/privacy/', '/track-order/']
  const cats = await db.prepare('SELECT c.slug, p.slug AS parent FROM categories c LEFT JOIN categories p ON p.id = c.parent_id ORDER BY c.sort, c.id').all()
  for (const c of cats) urls.push(c.parent ? `/product-category/${seg(c.parent)}/${seg(c.slug)}/` : `/product-category/${seg(c.slug)}/`)
  for (const p of await db.prepare('SELECT slug FROM products ORDER BY id').all()) urls.push(`/product/${seg(p.slug)}/`)
  // کارت ۵.۳ — فقط مقاله‌های منتشرشده وارد نقشهٔ سایت می‌شوند
  for (const a of await db.prepare("SELECT slug FROM articles WHERE active = 1 AND published_at IS NOT NULL AND published_at <= now() ORDER BY published_at DESC").all()) urls.push(`/blog/${seg(a.slug)}/`)
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${esc(base + u)}</loc></url>`).join('\n')}\n</urlset>\n`
}

export function buildRobots(siteUrl) {
  return `User-agent: *\nAllow: /\nDisallow: /admin/\nDisallow: /cart/\nDisallow: /account/\nDisallow: /track-order/\nSitemap: ${siteUrl.replace(/\/$/, '')}/sitemap.xml\n`
}
