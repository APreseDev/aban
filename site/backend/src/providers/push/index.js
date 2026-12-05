import { loadProvider } from '../loader.js'

/**
 * رابط ارائه‌دهندهٔ «اعلان وب (Push)»:
 *
 *   sendWebPush({ subscription, title, body })
 *     → { ok: true }
 *     • subscription: { endpoint, keys: { p256dh, auth } } — از دیتابیس (push_subscriptions)
 *     • در خطا throw کنید (خطا در notifications با status=failed ثبت می‌شود).
 *     • ارائه‌دهندهٔ واقعی (web-push با کلیدهای VAPID) همین رابط را پیاده می‌کند؛
 *       کلیدها با PUSH_VAPID_PUBLIC_KEY / PUSH_VAPID_PRIVATE_KEY در .env به سایت داده می‌شوند.
 */
export const loadPush = (name) => loadProvider('push', name)
