// داده‌های نمایشی فرانت را به seed/seed.json تبدیل می‌کند.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const dir = path.resolve(import.meta.dirname, '../../project/src/data')
const load = (f) => import(pathToFileURL(path.join(dir, f)).href)
const { categories } = await load('categories.js')
const { brands } = await load('brands.js')
const { products } = await load('products.js')
const { slides } = await load('slides.js')
const { banners } = await load('banners.js')
const { site } = await load('site.js')

const seed = {
  categories: categories.map((c, i) => ({ slug: c.slug, name: c.name, confirmed: !!c.confirmed, sort: i, children: (c.children || []).map((x) => ({ slug: x.slug, name: x.name, confirmed: !!x.confirmed })) })),
  brands,
  products: products.map((p) => ({ slug: p.slug, name: p.name, category: p.category, brand: p.brand, price: p.price, oldPrice: p.oldPrice ?? null, inStock: p.inStock, short: p.short, specs: p.specs, variants: p.variants || [] })),
  settings: { name: site.name, tagline: site.tagline, founded: site.founded, address: site.address, hours: site.hours, phone1: site.phones[0], phone2: site.phones[1] || '', footerText: '', aboutText: '', logo: '', showMockNotice: !!site.showMockNotice },
  banners: banners.map((b, i) => ({ title: b.title, text: b.text, cta: b.cta, link: b.to, tone: b.tone, sort: i })),
  slides: slides.map((s, i) => ({ image: s.image, alt: s.alt, title: s.title || null, text: s.text || null, cta: s.cta || null, link: s.to || null, countdown: !!s.countdown, mock: !!s.mock, sort: i })),
}
fs.writeFileSync(path.resolve(import.meta.dirname, '../seed/seed.json'), JSON.stringify(seed, null, 1))
console.log(`seed.json: ${seed.categories.length} categories, ${seed.brands.length} brands, ${seed.products.length} products, ${seed.slides.length} slides, ${seed.banners.length} banners`)
