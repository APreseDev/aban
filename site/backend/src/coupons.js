import { HttpError } from './http.js'
import { normDigits } from './validate.js'

export const normCode = (s) => normDigits(String(s ?? '')).trim().toUpperCase().replace(/\s+/g, '')

// بررسی کد تخفیف روی جمع کالاها؛ همیشه سمت سرور محاسبه می‌شود.
export async function checkCoupon(db, rawCode, subtotal) {
  const code = normCode(rawCode)
  if (!code) throw new HttpError(400, 'کد تخفیف را وارد کنید.')
  const c = await db.prepare('SELECT * FROM coupons WHERE code = ?').get(code)
  if (!c || !c.active) throw new HttpError(400, 'کد تخفیف معتبر نیست.', { coupon: 'کد تخفیف معتبر نیست.' })
  if (c.expires_at && new Date(c.expires_at).getTime() < Date.now()) throw new HttpError(400, 'مهلت این کد تخفیف تمام شده است.', { coupon: 'کد منقضی شده است.' })
  if (c.max_uses != null && c.used >= c.max_uses) throw new HttpError(400, 'ظرفیت استفاده از این کد تمام شده است.', { coupon: 'ظرفیت کد تمام شده است.' })
  if (subtotal < c.min_total) throw new HttpError(400, `حداقل مبلغ خرید برای این کد ${c.min_total.toLocaleString('fa-IR')} تومان است.`, { coupon: 'مبلغ سبد کمتر از حداقل است.' })
  const discount = c.type === 'percent' ? Math.floor((subtotal * Math.min(c.value, 100)) / 100) : Math.min(c.value, subtotal)
  return { id: c.id, code: c.code, type: c.type, value: c.value, discount }
}

// مصرف یک نوبت کد (اتمی): اگر هم‌زمان چند سفارش آخرین ظرفیت را بخواهند، فقط یکی موفق می‌شود.
export async function useCoupon(db, id) {
  const r = await db.prepare('UPDATE coupons SET used = used + 1 WHERE id = ? AND (max_uses IS NULL OR used < max_uses)').run(id)
  if (!r.changes) throw new HttpError(400, 'ظرفیت استفاده از این کد تمام شده است.', { coupon: 'ظرفیت کد تمام شده است.' })
}
