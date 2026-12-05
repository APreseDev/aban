// شبیه‌ساز سندباکس سامانهٔ مؤدیان: رسید ساختگی برمی‌گرداند تا مسیر کد/صف/خطا بدون دسترسی رسمی آزمایش شود.
// روی سرور واقعی فقط با ALLOW_FAKE_PROVIDERS بالا می‌آید و در UI هم «آزمایشی» برچسب می‌خورد.
const outbox = []
export const receipts = outbox

export default {
  test: true,
  enabled: true,
  async submitInvoice(payload) {
    const receipt = `SBX-${String(outbox.length + 1).padStart(6, '0')}`
    outbox.push({ receipt, taxId: payload?.taxId, total: payload?.total, at: Date.now() })
    if (outbox.length > 100) outbox.shift()
    console.log(`[tax:fake] → فاکتور ${payload?.orderCode}: رسید ${receipt}`)
    return { ok: true, receipt, submittedAt: new Date().toISOString() }
  },
}
