// بدون ایمیل: هیچ ایمیلی ارسال نمی‌شود (پیامک همچنان کار می‌کند). آزمایشی حساب نمی‌شود.
export default { test: false, async sendEmail() { return { ok: true, skipped: true } } }
