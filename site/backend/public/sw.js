// کارت ۶.۵ + ۶.۶ — سرویس‌ورکر: اعلان‌های وب + رفتار آفلاین محدود + به‌روزرسانی امن.
// استراتژی: API همیشه شبکه؛ صفحه‌ها network-first با برگشت به نسخهٔ کش؛ فایل‌های استاتیک (نام هش‌دار)
// cache-first. با هر تغییر این فایل، CACHE_VERSION یکی بالا برود تا کش‌های قدیمی در activate پاک شوند.
const CACHE_VERSION = 'aban-v2'
const PAGE_CACHE = `${CACHE_VERSION}-pages`
const ASSET_CACHE = `${CACHE_VERSION}-assets`
// مسیرهای نسبی (./) نسبت به خود سرویس‌ورکر حل می‌شوند (ریشهٔ scope)؛ پس با هر پایهٔ استقرار (/ یا /aban/) درست است.
const PRECACHE = ['./', './offline/', './icon-192.png', './manifest.webmanifest']

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(PAGE_CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  // به‌روزرسانی امن: نسخه‌های قبلی کش پاک و نسخهٔ جدید بلافاصله فعال می‌شود
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(CACHE_VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting()
})

const isStaticAsset = (path) => /^\/(assets\/|products\/|brands\/|slides\/|icons?[-/]|favicon|apple-touch-icon|logo\.|font)/.test(path) || /\.(js|css|png|jpg|jpeg|svg|webp|woff2?)$/.test(path)

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/')) return // دادهٔ فروشگاه همیشه تازه؛ آفلاین را خود برنامه مدیریت می‌کند
  // مسیر را نسبت به scope می‌سنجیم تا زیرپوشه (مثلاً /aban/) هم تشخیص داده شود
  const scope = new URL(self.registration.scope).pathname
  const path = scope !== '/' && url.pathname.startsWith(scope) ? url.pathname.slice(scope.length - 1) : url.pathname

  // صفحه‌ها (ناوبری): شبکه اول؛ خطا → آخرین نسخهٔ کش‌شده یا صفحهٔ آفلاین
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone()
          caches.open(PAGE_CACHE).then((c) => c.put(req, copy)).catch(() => {})
          return res
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match('./offline/'))),
    )
    return
  }

  // استاتیک: کش اول؛ نبود → شبکه و ذخیره برای دفعات بعد
  if (isStaticAsset(path)) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        const copy = res.clone()
        caches.open(ASSET_CACHE).then((c) => c.put(req, copy)).catch(() => {})
        return res
      })),
    )
  }
})

/* ---- اعلان‌های وب (کارت ۶.۵) ---- */
self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch { data = { body: event.data && event.data.text() } }
  const title = data.title || 'آبان'
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    icon: './icon-192.png',
    badge: './icon-192.png',
    dir: 'rtl',
    lang: 'fa',
    data: { url: data.url || './account/' },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || './account/'
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ('focus' in c) { c.navigate && c.navigate(url); return c.focus() } }
    return self.clients.openWindow(url)
  }))
})
