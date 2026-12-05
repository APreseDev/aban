import { useEffect, useState } from 'react'
import { Container, PageTitle, cardCls } from '../components/ui/index.jsx'
import { Link } from '../router.jsx'
import { api, assetUrl } from '../api/client.js'
import { faDigits } from '../utils/format.js'
import { useSeo } from '../utils/seo.js'
import NotFound from './NotFound.jsx'

const faDate = (iso) => (iso ? faDigits(new Date(iso).toLocaleDateString('fa-IR', { year: 'numeric', month: 'long', day: 'numeric' })) : '')

// کارت ۵.۳ — وبلاگ و مقالات آموزشی؛ فقط مقاله‌های منتشرشده از سرور می‌آیند
export function Blog() {
  const [state, setState] = useState({ loading: true, items: [], categories: [], total: 0 })
  const [category, setCategory] = useState('')
  useSeo({ title: 'وبلاگ و مقالات آموزشی', description: 'مقالات آموزشی خرید، نصب و نگهداری تجهیزات ساختمانی و تأسیساتی', siteName: 'آبان' })
  useEffect(() => {
    let alive = true
    setState((s) => ({ ...s, loading: true }))
    api(`/api/articles?limit=24${category ? `&category=${encodeURIComponent(category)}` : ''}`)
      .then((d) => { if (alive) setState({ loading: false, items: d.items || [], categories: d.categories || [], total: d.total || 0 }) })
      .catch(() => { if (alive) setState({ loading: false, items: [], categories: [], total: 0 }) })
    return () => { alive = false }
  }, [category])
  return (
    <>
      <PageTitle sub="مقالات آموزشی خرید، نصب و نگهداری تجهیزات">وبلاگ</PageTitle>
      <Container className="py-8">
        {state.categories.length > 1 && (
          <nav aria-label="دسته‌های مقالات" className="mb-6 flex flex-wrap gap-2">
            <button type="button" onClick={() => setCategory('')} className={`rounded-full px-3 py-1.5 text-[13px] ${category === '' ? 'bg-primary text-white' : 'bg-snow text-ink hover:bg-primary/10'}`}>همه</button>
            {state.categories.map((c) => (
              <button key={c.name} type="button" onClick={() => setCategory(c.name)} className={`rounded-full px-3 py-1.5 text-[13px] ${category === c.name ? 'bg-primary text-white' : 'bg-snow text-ink hover:bg-primary/10'}`}>{c.name} ({faDigits(c.n)})</button>
            ))}
          </nav>
        )}
        {state.loading ? <p role="status" className="py-16 text-center text-muted">در حال بارگذاری…</p>
          : !state.items.length ? <p className="py-16 text-center text-muted">هنوز مقاله‌ای منتشر نشده است.</p>
            : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {state.items.map((a) => (
                  <article key={a.slug} className={`${cardCls} overflow-hidden`}>
                    <Link to={`/blog/${a.slug}/`} className="block">
                      {a.cover ? <img src={assetUrl(a.cover)} alt="" className="h-40 w-full object-cover" loading="lazy" /> : <div className="h-40 w-full bg-snow" aria-hidden />}
                      <div className="p-4">
                        {a.category && <p className="mb-1 text-[12px] text-muted">{a.category}</p>}
                        <h2 className="text-[15px] font-semibold leading-7">{a.title}</h2>
                        {a.excerpt && <p className="mt-2 line-clamp-3 text-[13px] leading-6 text-muted">{a.excerpt}</p>}
                        <p className="mt-3 text-[12px] text-muted">{faDate(a.publishedAt)}{a.author ? ` · ${a.author}` : ''}</p>
                      </div>
                    </Link>
                  </article>
                ))}
              </div>
            )}
      </Container>
    </>
  )
}

export function Article({ slug }) {
  const [state, setState] = useState({ loading: true, article: null })
  const a = state.article
  const seo = !a
    ? { title: 'مقاله', description: '', noindex: true, siteName: 'آبان' }
    : {
      title: a.seoTitle || a.title, description: a.seoDescription || a.excerpt, siteName: 'آبان', image: a.cover || undefined,
      jsonLd: { '@context': 'https://schema.org', '@type': 'Article', headline: a.title, ...(a.excerpt ? { description: a.excerpt } : {}), ...(a.cover ? { image: assetUrl(a.cover) } : {}), ...(a.publishedAt ? { datePublished: a.publishedAt, dateModified: a.updatedAt || a.publishedAt } : {}), ...(a.author ? { author: { '@type': 'Person', name: a.author } } : {}) },
    }
  useSeo(seo)
  useEffect(() => {
    let alive = true
    setState({ loading: true, article: null })
    api(`/api/articles/${encodeURIComponent(slug)}`)
      .then((d) => { if (alive) setState({ loading: false, article: d }) })
      .catch(() => { if (alive) setState({ loading: false, article: null }) })
    return () => { alive = false }
  }, [slug])
  if (state.loading) return <p role="status" className="py-24 text-center text-muted">در حال بارگذاری…</p>
  if (!a) return <NotFound />
  const paras = String(a.body || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  return (
    <>
      <PageTitle crumbs={[['خانه', '/'], ['وبلاگ', '/blog/'], [a.title]]} />
      <Container className="max-w-3xl py-8">
        <article>
          {a.cover && <img src={assetUrl(a.cover)} alt="" className="mb-6 w-full rounded-xl object-cover" />}
          <h1 className="text-[22px] font-bold leading-9">{a.title}</h1>
          <p className="mt-2 text-[12px] text-muted">
            {faDate(a.publishedAt)}{a.author ? ` · ${a.author}` : ''}{a.category ? ` · ${a.category}` : ''}
          </p>
          {a.excerpt && <p className="mt-4 rounded-lg bg-snow p-4 text-[14px] leading-7">{a.excerpt}</p>}
          <div className="mt-6 space-y-4 text-[15px] leading-8">
            {paras.length ? paras.map((p, i) => <p key={i}>{p}</p>) : <p className="text-muted">متن مقاله ثبت نشده است.</p>}
          </div>
        </article>
        <p className="mt-10"><Link to="/blog/" className="text-[14px] text-primary hover:underline">بازگشت به وبلاگ</Link></p>
      </Container>
    </>
  )
}
