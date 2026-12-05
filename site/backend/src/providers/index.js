import { loadPayment } from './payment/index.js'
import { loadInstallment } from './installment/index.js'
import { loadSms } from './sms/index.js'
import { loadEmail } from './email/index.js'
import { loadShipping } from './shipping/index.js'
import { loadPush } from './push/index.js'
import { loadProvider } from './loader.js'

// همهٔ ارائه‌دهنده‌ها را بر اساس config.providers بارگذاری می‌کند؛ خروجی: { payment, installment, sms, email, shipping, push, tax }
export async function loadProviders(config) {
  const p = config.providers
  const providers = {
    payment: await loadPayment(p.payment),
    installment: await loadInstallment(p.installment),
    sms: await loadSms(p.sms),
    email: await loadEmail(p.email ?? 'none'),
    shipping: await loadShipping(p.shipping),
    push: await loadPush(p.push ?? 'fake'),
    tax: await loadProvider('tax', p.tax ?? 'none'),
  }
  // ارائه‌دهندهٔ فیک روی سرور واقعی یعنی هر کسی می‌تواند «پرداخت موفق» را خودش بزند؛ باید آگاهانه روشن شده باشد.
  const fakes = Object.entries(providers).filter(([, x]) => x.test).map(([k]) => k)
  if (config.production && fakes.length && !config.allowFakeProviders) {
    throw new Error(`در production ارائه‌دهندهٔ آزمایشی (${fakes.join('، ')}) فعال است. سرویس واقعی را تنظیم کنید یا فقط برای آزمایش ALLOW_FAKE_PROVIDERS=true بگذارید.`)
  }
  // درگاه واقعی کاربر را با آدرس کامل به سایت برمی‌گرداند
  if (!config.siteUrl && ['payment', 'installment'].some((k) => !providers[k].test)) throw new Error('برای درگاه/اقساط واقعی SITE_URL (مثلاً https://example.ir) باید تنظیم شود.')
  return providers
}
