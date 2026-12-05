import { useEffect, useState } from 'react'
import { Container, PageTitle } from '../components/ui/index.jsx'
import { api } from '../api/client.js'
import { useData } from '../context/DataContext.jsx'

// کارت ۶.۴ — صفحهٔ لغو عضویت پیام‌های تبلیغاتی (پیوند یکتا از دل پیام؛ بدون نیاز به ورود).
// پاسخ سرور همیشه یکسان است تا وجود یا نبودِ حساب از روی این صفحه لو نرود.
export default function Unsubscribe() {
  const { site } = useData()
  const [state, setState] = useState('working') // working | done
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('token') || ''
    api(`/api/unsubscribe?token=${encodeURIComponent(token)}`).then(() => setState('done')).catch(() => setState('done'))
  }, [])
  return (
    <Container className="pb-16">
      <PageTitle>لغو عضویت پیام‌های تبلیغاتی</PageTitle>
      <div className="mx-auto max-w-xl rounded-xl bg-white p-6 text-center shadow-raised">
        {state === 'working'
          ? <p role="status" className="text-muted">در حال انجام…</p>
          : <p className="text-[15px] leading-8">درخواست شما ثبت شد و دیگر پیام تبلیغاتی از {site.name} دریافت نمی‌کنید.<br />اگر نظرتان عوض شد، از بخش «حساب کاربری → پیام‌های تبلیغاتی» می‌توانید دوباره عضو شوید.</p>}
      </div>
    </Container>
  )
}
