import { Container, Button } from '../components/ui/index.jsx'
import { useSeo } from '../utils/seo.js'
import { useData } from '../context/DataContext.jsx'

// سرور برای مسیر ناموجود هم صفحهٔ سایت را برمی‌گرداند؛ پس noindex می‌گذاریم تا موتورهای جستجو آن را ایندکس نکنند.
export default function NotFound() {
  const { site } = useData()
  useSeo({ title: `صفحه یافت نشد | ${site.name}`, description: 'صفحه مورد نظر پیدا نشد.', noindex: true, siteName: site.name })
  return (
    <Container className="py-20 text-center">
      <p className="text-[40px] font-semibold text-primary">۴۰۴</p>
      <h1 className="mt-2 text-[22px]">صفحه مورد نظر پیدا نشد</h1>
      <p className="mx-auto mt-2 max-w-md text-[14px] text-muted">ممکن است نشانی را اشتباه وارد کرده باشید یا محصول از فروشگاه حذف شده باشد.</p>
      <form action="/shop/" role="search" className="mx-auto mt-5 flex max-w-sm gap-2">
        <label htmlFor="nf-q" className="sr-only">جستجو</label>
        <input id="nf-q" name="q" placeholder="جستجو در محصولات…" className="h-10 min-w-0 flex-1 rounded-md border border-silver bg-white px-3 text-[13px] focus:border-primary" />
        <Button type="submit">جستجو</Button>
      </form>
      <div className="mt-4 flex justify-center gap-4 text-[13px]"><Button to="/">صفحه اصلی</Button><Button to="/shop/" variant="outline">همه محصولات</Button></div>
    </Container>
  )
}
