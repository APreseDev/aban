// پیامک آزمایشی: به‌جای ارسال، متن را در لاگ سرور چاپ می‌کند.
// outbox آخرین پیام‌ها را برای تست‌ها نگه می‌دارد (حداکثر ۱۰۰ مورد، فقط در حافظه).
export const outbox = []

export default {
  async sendSms({ to, text }) {
    outbox.push({ to, text, at: Date.now() })
    if (outbox.length > 100) outbox.shift()
    console.log(`[sms:fake] → ${to}: ${text}`)
    return { ok: true, id: `fake-${outbox.length}` }
  },
}
