// کارت ۴.۴ — کنترل‌های UI پنل مدیریت: آینهٔ کوچکِ src/permissions.js سمت سرور.
// فقط برای نمایش/پنهان‌کردن منو و دکمه‌هاست؛ اعمال واقعی مجوز همیشه سمت سرور انجام می‌شود
// (هر درخواستِ ردشده از سرور 403 برمی‌گرداند، حتی اگه دکمه‌ها پنهان نباشند).

export const ROLE_NAMES = {
  super_admin: 'مدیر کل', sales: 'فروش', warehouse: 'انبار', support: 'پشتیبانی', finance: 'مالی', content: 'محتوا',
}

export function can(perms, key) {
  return Array.isArray(perms) && perms.includes(key)
}

// مسیر منو → مجوزِ لازم (باید با ROUTE_PERMISSIONS سمت سرور هم‌خوان باشد)
export const NAV_PERM = {
  '': 'report.dashboard', products: 'product.read', inventory: 'report.inventory',
  categories: 'catalog.read', brands: 'catalog.read', slides: 'catalog.read', banners: 'catalog.read', campaigns: 'campaign.read', marketing: 'marketing.read', push: 'push.send', wallet: 'wallet.read', errors: 'error.read',
  rate: 'rate.read', instagram: 'instagram.read', articles: 'article.read', orders: 'order.read', returns: 'return.read',
  partners: 'partner.read', rfqs: 'rfq.read', warranties: 'warranty.read', services: 'service.read',
  questions: 'question.read', files: 'file.read', notifications: 'notification.read', coupons: 'coupon.read',
  messages: 'message.read', reviews: 'review.read', users: 'user.read', settings: 'settings.read',
  audit: 'audit.read', tickets: 'ticket.read',
}

export const STATUS_FA = { pending: 'در انتظار تأیید', confirmed: 'تأیید شده', shipped: 'ارسال شده', delivered: 'تحویل شده', cancelled: 'لغو شده' }

// گزینه‌های «تغییر وضعیت سفارش» بر اساس نقش (آینهٔ canTransition سمت سرور)
export function statusOptions(staffRole, order) {
  const from = order.status
  if (staffRole === 'super_admin') return Object.keys(STATUS_FA)
  const ok = (to) => {
    if (to === from) return true
    if (staffRole === 'sales') return from === 'pending' && to === 'confirmed'
    if (staffRole === 'warehouse') return from === 'confirmed' && to === 'shipped'
    if (staffRole === 'finance') return to === 'cancelled' && order.paymentStatus === 'paid' && from !== 'delivered'
    return false // پشتیبانی و محتوا: تغییر وضعیت ندارند
  }
  return Object.keys(STATUS_FA).filter(ok)
}
