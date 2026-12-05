import { api, assetUrl } from '../api/client.js'
import { Pill } from './kit.jsx'

const opt = (s) => (s === '' || s == null ? undefined : s)
const act = (it) => <Pill tone={it.active ? 'green' : 'gray'}>{it.active ? 'فعال' : 'غیرفعال'}</Pill>
const thumb = (src) => (src ? <img src={assetUrl(src)} alt="" className="h-10 w-20 rounded object-cover" /> : <span className="block h-10 w-20 rounded bg-snow" />)

export const slideCfg = {
  title: 'اسلایدر صفحه اصلی (آنونس‌ها)', single: 'اسلاید', path: '/api/admin/slides',
  note: 'اسلایدها به ترتیب «ترتیب» (کوچک‌تر = اول) در هیرو صفحه اصلی نمایش داده می‌شوند. پیشنهاد اندازه تصویر: ۱۴۴۰×۴۴۰.',
  columns: [{ h: 'تصویر', cell: (s) => thumb(s.image) }, { h: 'عنوان', cell: (s) => s.title || s.alt }, { h: 'لینک', cell: (s) => <span dir="ltr">{s.to || '—'}</span> }, { h: 'ترتیب', cell: (s) => s.sort }, { h: 'وضعیت', cell: (s) => <>{act(s)} {s.mock && <Pill tone="gold">نمایشی</Pill>}</> }],
  blank: { image: '', mobileImage: '', alt: '', title: '', text: '', cta: '', to: '', countdownEnd: '', mock: false, active: true, sort: 0 },
  fromItem: (s) => ({ image: s.image, mobileImage: s.mobileImage || '', alt: s.alt, title: s.title || '', text: s.text || '', cta: s.cta || '', to: s.to || '', countdownEnd: s.countdownEnd ? s.countdownEnd.slice(0, 16) : '', mock: !!s.mock, active: s.active !== false, sort: s.sort ?? 0 }),
  toBody: (f) => ({ image: f.image, mobileImage: opt(f.mobileImage), alt: f.alt, title: opt(f.title), text: opt(f.text), cta: opt(f.cta), to: opt(f.to), countdownEnd: f.countdownEnd ? new Date(f.countdownEnd).toISOString() : undefined, mock: f.mock, active: f.active, sort: Number(f.sort) || 0 }),
  fields: [
    { key: 'image', label: 'تصویر اسلاید', type: 'image' }, { key: 'mobileImage', label: 'تصویر موبایل (اختیاری)', type: 'image' },
    { key: 'alt', label: 'متن جایگزین تصویر', wide: true }, { key: 'title', label: 'عنوان' }, { key: 'cta', label: 'متن دکمه' },
    { key: 'text', label: 'توضیح', wide: true }, { key: 'to', label: 'لینک مقصد', ltr: true, hint: 'مثلاً /shop/' },
    { key: 'countdownEnd', label: 'پایان شمارش معکوس', type: 'datetime-local', hint: 'خالی = بدون شمارش' },
    { key: 'sort', label: 'ترتیب', type: 'number' }, { key: 'active', label: 'فعال (نمایش در سایت)', type: 'check' }, { key: 'mock', label: 'نمایشی (فیک)', type: 'check' },
  ],
}

export const bannerCfg = {
  title: 'بنرهای صفحه اصلی', single: 'بنر', path: '/api/admin/banners',
  note: 'بنرها زیر بخش تخفیف‌ها به‌صورت دوتایی نمایش داده می‌شوند. تصویر اختیاری است (روی رنگ پس‌زمینه می‌نشیند).',
  columns: [{ h: 'عنوان', cell: (b) => b.title }, { h: 'متن', cell: (b) => b.text || '—' }, { h: 'سبک', cell: (b) => ({ light: 'روشن', dark: 'تیره', brand: 'قرمز برند' })[b.tone] }, { h: 'ترتیب', cell: (b) => b.sort }, { h: 'وضعیت', cell: act }],
  blank: { title: '', text: '', cta: '', to: '', image: '', tone: 'light', active: true, sort: 0 },
  fromItem: (b) => ({ title: b.title, text: b.text || '', cta: b.cta || '', to: b.to || '', image: b.image || '', tone: b.tone, active: b.active !== false, sort: b.sort ?? 0 }),
  toBody: (f) => ({ title: f.title, text: opt(f.text), cta: opt(f.cta), to: opt(f.to), image: opt(f.image), tone: f.tone, active: f.active, sort: Number(f.sort) || 0 }),
  fields: [
    { key: 'title', label: 'عنوان', wide: true }, { key: 'text', label: 'توضیح', wide: true }, { key: 'cta', label: 'متن دکمه' }, { key: 'to', label: 'لینک مقصد', ltr: true },
    { key: 'tone', label: 'سبک', type: 'select', options: [['light', 'روشن'], ['dark', 'تیره'], ['brand', 'قرمز برند']] }, { key: 'sort', label: 'ترتیب', type: 'number' },
    { key: 'image', label: 'تصویر (اختیاری)', type: 'image' }, { key: 'active', label: 'فعال', type: 'check' },
  ],
}

export const categoryCfg = {
  title: 'دسته‌بندی‌ها', single: 'دسته', path: '/api/admin/categories',
  note: 'حذف دسته‌ای که محصول دارد ممکن نیست. نامک (slug) پس از ساخت قابل تغییر نیست.',
  load: async () => (await api('/api/categories')).flatMap((c) => [{ ...c, parentName: '' }, ...(c.children || []).map((x) => ({ ...x, parent: c.slug, parentName: c.name }))]),
  columns: [{ h: 'تصویر', cell: (c) => thumb(c.image) }, { h: 'نام', cell: (c) => (c.parentName ? `— ${c.name}` : c.name) }, { h: 'نامک', cell: (c) => <span dir="ltr">{c.slug}</span> }, { h: 'والد', cell: (c) => c.parentName || '—' }],
  blank: { name: '', slug: '', parent: '', sort: 0, image: '' },
  fromItem: (c) => ({ name: c.name, slug: c.slug, parent: c.parent || '', sort: 0, image: c.image || '' }),
  toBody: (f) => ({ name: f.name, slug: f.slug, parent: opt(f.parent), sort: Number(f.sort) || 0, image: opt(f.image) }),
  fields: [{ key: 'name', label: 'نام' }, { key: 'slug', label: 'نامک (لاتین)', ltr: true, createOnly: true }, { key: 'parent', label: 'نامک دسته والد (اختیاری)', ltr: true, createOnly: true }, { key: 'sort', label: 'ترتیب', type: 'number' }, { key: 'image', label: 'تصویر دسته (کارت‌های صفحه اصلی)', type: 'image' }],
}

export const brandCfg = {
  title: 'برندها', single: 'برند', path: '/api/admin/brands',
  load: () => api('/api/brands'),
  columns: [{ h: 'لوگو', cell: (b) => thumb(b.logo) }, { h: 'نام', cell: (b) => b.name }],
  blank: { name: '', logo: '' },
  fromItem: (b) => ({ name: b.name, logo: b.logo || '' }),
  toBody: (f) => ({ name: f.name, logo: opt(f.logo) }),
  fields: [{ key: 'name', label: 'نام برند', wide: true }, { key: 'logo', label: 'لوگو (اختیاری)', type: 'image' }],
}

const money = (n) => Number(n).toLocaleString('fa-IR')
export const couponCfg = {
  title: 'کدهای تخفیف', single: 'کد تخفیف', path: '/api/admin/coupons',
  note: 'کد را انگلیسی/عدد بنویسید (بزرگی و کوچکی حروف مهم نیست). «درصدی» حداکثر ۱۰۰ و «مبلغ ثابت» به تومان است. تخفیف همیشه روی جمع کالاها (بدون هزینه ارسال) حساب می‌شود.',
  columns: [
    { h: 'کد', cell: (c) => <span dir="ltr" className="font-medium">{c.code}</span> },
    { h: 'تخفیف', cell: (c) => (c.type === 'percent' ? `${money(c.value)}٪` : `${money(c.value)} تومان`) },
    { h: 'حداقل خرید', cell: (c) => (c.minTotal ? money(c.minTotal) : '—') },
    { h: 'استفاده', cell: (c) => `${money(c.used)}${c.maxUses ? ' از ' + money(c.maxUses) : ''}` },
    { h: 'انقضا', cell: (c) => (c.expiresAt ? new Date(c.expiresAt).toLocaleDateString('fa-IR') : '—') },
    { h: 'وضعیت', cell: act },
  ],
  blank: { code: '', type: 'percent', value: '', minTotal: '', maxUses: '', expiresAt: '', active: true },
  fromItem: (c) => ({ code: c.code, type: c.type, value: c.value, minTotal: c.minTotal || '', maxUses: c.maxUses ?? '', expiresAt: c.expiresAt ? c.expiresAt.slice(0, 10) : '', active: c.active !== false }),
  toBody: (f) => ({ code: f.code, type: f.type, value: Number(f.value), minTotal: f.minTotal === '' ? 0 : Number(f.minTotal), maxUses: f.maxUses === '' ? null : Number(f.maxUses), expiresAt: f.expiresAt ? new Date(`${f.expiresAt}T23:59:59`).toISOString() : null, active: f.active }),
  fields: [
    { key: 'code', label: 'کد (انگلیسی/عدد)', ltr: true }, { key: 'type', label: 'نوع تخفیف', type: 'select', options: [['percent', 'درصدی'], ['fixed', 'مبلغ ثابت (تومان)']] },
    { key: 'value', label: 'مقدار (درصد یا تومان)', type: 'number' }, { key: 'minTotal', label: 'حداقل مبلغ خرید (تومان)', type: 'number', hint: 'خالی = بدون حداقل' },
    { key: 'maxUses', label: 'سقف تعداد استفاده', type: 'number', hint: 'خالی = نامحدود' }, { key: 'expiresAt', label: 'تاریخ انقضا', type: 'date', hint: 'خالی = بدون انقضا' },
    { key: 'active', label: 'فعال', type: 'check' },
  ],
}

export const articleCfg = {
  title: 'وبلاگ و مقالات آموزشی', single: 'مقاله', path: '/api/admin/articles',
  note: 'مقاله فقط وقتی «فعال» باشد و تاریخ انتشارش گذشته باشد برای عموم نمایش داده می‌شود و به نقشهٔ سایت اضافه می‌گردد. تاریخ آینده = انتشار زمان‌دار. متن مقاله را با یک خط خالی پاراگراف‌بندی کنید.',
  columns: [{ h: 'عنوان', cell: (a) => a.title }, { h: 'نامک', cell: (a) => <span dir="ltr">{a.slug}</span> }, { h: 'دسته', cell: (a) => a.category || '—' }, { h: 'انتشار', cell: (a) => (a.publishedAt ? new Date(a.publishedAt).toLocaleDateString('fa-IR') : '—') }, { h: 'وضعیت', cell: act }],
  blank: { slug: '', title: '', excerpt: '', body: '', cover: '', category: '', author: '', seoTitle: '', seoDescription: '', publishedAt: '', active: false },
  fromItem: (a) => ({ slug: a.slug, title: a.title, excerpt: a.excerpt || '', body: a.body || '', cover: a.cover || '', category: a.category || '', author: a.author || '', seoTitle: a.seoTitle || '', seoDescription: a.seoDescription || '', publishedAt: a.publishedAt ? a.publishedAt.slice(0, 16) : '', active: a.active !== false }),
  toBody: (f) => ({ slug: f.slug, title: f.title, excerpt: opt(f.excerpt), body: opt(f.body), cover: opt(f.cover), category: opt(f.category), author: opt(f.author), seoTitle: opt(f.seoTitle), seoDescription: opt(f.seoDescription), publishedAt: f.publishedAt ? new Date(f.publishedAt).toISOString() : undefined, active: f.active }),
  fields: [
    { key: 'title', label: 'عنوان', wide: true }, { key: 'slug', label: 'نامک (لاتین، بدون فاصله)', ltr: true },
    { key: 'category', label: 'دسته' }, { key: 'author', label: 'نویسنده' },
    { key: 'excerpt', label: 'خلاصه', type: 'textarea', wide: true },
    { key: 'body', label: 'متن مقاله', type: 'textarea', wide: true },
    { key: 'cover', label: 'تصویر شاخص (اختیاری)', type: 'image' },
    { key: 'publishedAt', label: 'تاریخ و ساعت انتشار', type: 'datetime-local', hint: 'خالی = بدون انتشار (پیش‌نویس)' },
    { key: 'active', label: 'فعال', type: 'check' },
    { key: 'seoTitle', label: 'عنوان سئو (اختیاری)' }, { key: 'seoDescription', label: 'توضیح سئو (اختیاری)', wide: true },
  ],
}

// کارت ۶.۳ — کمپین و فروش ویژه. دستهٔ خالی = همهٔ کالاها؛ بازهٔ زمانی اختیاری.
export const campaignCfg = {
  title: 'کمپین و فروش ویژه', single: 'کمپین', path: '/api/admin/campaigns',
  note: 'کمپینِ فعالِ داخل بازهٔ زمانی روی قیمت کالاها اعمال می‌شود (قیمت پرداخت در سبد و پیش‌فاکتور). دستهٔ خالی یعنی همهٔ کالاها؛ وگرنه فقط آن دسته و زیردسته‌هایش. گرد کردن قیمت مثل تخفیف همکار است.',
  columns: [{ h: 'عنوان', cell: (c) => c.title }, { h: 'تخفیف', cell: (c) => `${c.discountPercent}٪` }, { h: 'دسته', cell: (c) => c.categorySlug || 'همه کالاها' }, { h: 'شروع', cell: (c) => (c.startsAt ? new Date(c.startsAt).toLocaleString('fa-IR') : '—') }, { h: 'پایان', cell: (c) => (c.endsAt ? new Date(c.endsAt).toLocaleString('fa-IR') : '—') }, { h: 'وضعیت', cell: act }],
  blank: { title: '', discountPercent: 10, categorySlug: '', startsAt: '', endsAt: '', active: false },
  fromItem: (c) => ({ title: c.title, discountPercent: c.discountPercent, categorySlug: c.categorySlug || '', startsAt: c.startsAt ? c.startsAt.slice(0, 16) : '', endsAt: c.endsAt ? c.endsAt.slice(0, 16) : '', active: c.active !== false }),
  toBody: (f) => ({ title: f.title, discountPercent: Number(f.discountPercent), categorySlug: opt(f.categorySlug), startsAt: f.startsAt ? new Date(f.startsAt).toISOString() : undefined, endsAt: f.endsAt ? new Date(f.endsAt).toISOString() : undefined, active: f.active }),
  fields: [
    { key: 'title', label: 'عنوان کمپین', wide: true },
    { key: 'discountPercent', label: 'درصد تخفیف (۱ تا ۹۰)', type: 'number' },
    { key: 'categorySlug', label: 'نامک دسته (خالی = همه کالاها)', ltr: true, hint: 'مثال: faucets' },
    { key: 'startsAt', label: 'زمان شروع (اختیاری)', type: 'datetime-local' },
    { key: 'endsAt', label: 'زمان پایان (اختیاری)', type: 'datetime-local' },
    { key: 'active', label: 'فعال', type: 'check' },
  ],
}
