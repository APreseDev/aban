// اعلان وب آزمایشی: به‌جای ارسال واقعی، اعلان را در لاگ سرور چاپ می‌کند و outbox برای تست‌ها نگه می‌دارد.
export const outbox = []

export default {
  async sendWebPush({ subscription, title, body }) {
    outbox.push({ endpoint: subscription?.endpoint, title, body, at: Date.now() })
    if (outbox.length > 100) outbox.shift()
    console.log(`[push:fake] → ${subscription?.endpoint?.slice(0, 60)}…: ${title} — ${body}`)
    return { ok: true, id: `fake-${outbox.length}` }
  },
}
