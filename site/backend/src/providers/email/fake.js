// ایمیل آزمایشی: چیزی ارسال نمی‌شود؛ متن در لاگ سرور و پنل مدیر (اعلان‌ها) دیده می‌شود. جایگزین واقعی: email/smtp.js
export const outbox = []
export default {
  async sendEmail({ to, subject, text }) {
    outbox.push({ to, subject, text, at: Date.now() })
    if (outbox.length > 100) outbox.shift()
    console.log(`[email:fake] → ${to}: ${subject}`)
    return { ok: true }
  },
}
