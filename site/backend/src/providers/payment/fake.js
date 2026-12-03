// درگاه پرداخت آزمایشی: کاربر به صفحهٔ شبیه‌ساز (/pay/fake/) می‌رود و «پرداخت موفق» یا «ناموفق» را می‌زند.
// هیچ پولی جابه‌جا نمی‌شود. جایگزین واقعی: payment/zarinpal.js با همین رابط (راهنما در payment/index.js).
import { fakeAuthority, fakeRef, readData, registerFakeRoutes } from '../fake-shared.js'

export default {
  async createPayment({ callbackUrl }) {
    const authority = fakeAuthority('FPAY')
    return { authority, redirectUrl: `/pay/fake/?authority=${authority}`, data: { callbackUrl } }
  },

  async verifyPayment({ payment }) {
    const decision = readData(payment).decision
    if (decision === 'success') return { ok: true, refId: fakeRef() }
    if (decision === 'fail') return { ok: false, message: 'پرداخت در شبیه‌ساز ناموفق اعلام شد.' }
    return { ok: false, message: 'پرداخت در شبیه‌ساز تکمیل نشد.' }
  },

  routes(r, ctx) { registerFakeRoutes(r, ctx, { kind: 'online', segment: 'payment' }) },
}
