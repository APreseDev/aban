import { Container, PageTitle } from '../components/ui/index.jsx'
import { Link } from '../router.jsx'

// کارت ۶.۶ — صفحهٔ آفلاین: وقتی شبکه در دسترس نیست و نسخهٔ کش‌شدهٔ صفحه هم پیدا نشود
export default function Offline() {
  return (
    <Container className="pb-16">
      <PageTitle>اتصال برقرار نیست</PageTitle>
      <div className="mx-auto max-w-xl rounded-xl bg-white p-8 text-center shadow-raised">
        <p className="mb-4 text-[15px] leading-8">در حال حاضر به اینترنت دسترسی ندارید. صفحه‌های قبلاً دیده‌شده از حافظهٔ دستگاه باز می‌شوند؛ بقیهٔ بخش‌ها به محض وصل‌شدن در دسترس قرار می‌گیرند.</p>
        <Link to="/" className="text-[14px] font-semibold text-primary hover:underline">تلاش دوباره — رفتن به صفحهٔ اصلی</Link>
      </div>
    </Container>
  )
}
