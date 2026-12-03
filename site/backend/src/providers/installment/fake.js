// «دانا»ی آزمایشی: جدول اقساط نمونه + صفحهٔ شبیه‌ساز تأیید یا رد اعتبار (/pay/dana-fake/).
// مبلغ‌ها و کارمزدها فقط نمونه‌اند و ربطی به شرایط واقعی دانا ندارند. جایگزین واقعی: installment/dana.js.
import { fakeAuthority, fakeRef, readData, registerFakeRoutes } from '../fake-shared.js'

const MIN_AMOUNT = 1_000_000 // تومان
const MAX_AMOUNT = 200_000_000
const DOWN_PERCENT = 20
const FEE_PER_MONTH = 1.5 // درصد کارمزد ماهانه روی مبلغ اقساطی (نمونه)
const MONTHS = [3, 6, 12]
const THOUSAND = (n) => Math.round(n / 1000) * 1000
const CEIL_THOUSAND = (n) => Math.ceil(n / 1000) * 1000

function plan(amount, months) {
  const down = THOUSAND((amount * DOWN_PERCENT) / 100)
  const financed = amount - down
  const fee = THOUSAND((financed * FEE_PER_MONTH * months) / 100)
  const owed = financed + fee
  const installment = CEIL_THOUSAND(owed / months)
  const schedule = Array.from({ length: months }, (_, i) => ({ n: i + 1, dueDays: 30 * (i + 1), amount: i < months - 1 ? installment : owed - installment * (months - 1) }))
  return { months, count: months, downPercent: DOWN_PERCENT, down, feePercent: Math.round(FEE_PER_MONTH * months * 10) / 10, fee, installment, total: down + owed, schedule }
}

export default {
  async getPlans({ amount }) {
    const eligible = Number.isInteger(amount) && amount >= MIN_AMOUNT && amount <= MAX_AMOUNT
    return { eligible, minAmount: MIN_AMOUNT, maxAmount: MAX_AMOUNT, sample: true, plans: eligible ? MONTHS.map((m) => plan(amount, m)) : [] }
  },

  async createRequest({ callbackUrl }) {
    const authority = fakeAuthority('FDANA')
    return { authority, redirectUrl: `/pay/dana-fake/?authority=${authority}`, data: { callbackUrl } }
  },

  async verifyRequest({ payment }) {
    const decision = readData(payment).decision
    if (decision === 'success') return { ok: true, refId: fakeRef() }
    if (decision === 'fail') return { ok: false, message: 'اعتبار در شبیه‌ساز رد شد.' }
    return { ok: false, message: 'درخواست اعتبار در شبیه‌ساز تکمیل نشد.' }
  },

  routes(r, ctx) { registerFakeRoutes(r, ctx, { kind: 'installment', segment: 'installment' }) },
}
