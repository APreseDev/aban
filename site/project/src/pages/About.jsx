import { faDigits } from '../utils/format.js'
import { Container, PageTitle } from '../components/ui/index.jsx'
import { Link } from '../router.jsx'
import { useData } from '../context/DataContext.jsx'

export default function About() {
  const { site } = useData()
  return (
    <>
      <PageTitle>درباره {site.name}</PageTitle>
      <Container className="py-6"><div className="grid gap-5 md:grid-cols-[1fr_300px]"><div className="space-y-5 rounded-xl bg-white p-6 text-[15px] leading-8 text-muted shadow-raised">
        {site.aboutText ? site.aboutText.split(/\n+/).map((t, i) => <p key={i}>{t}</p>) : <>
        <p>{site.name} فعالیت خود را{site.founded ? ` در سال ${site.founded}` : ''} با هدف عرضه برندهای برتر تجهیزات تأسیسات و ساختمانی آغاز کرد.</p>
        <p>با گذشت زمان، حوزه فعالیت به چینی بهداشتی، هود، سینک، اجاق گاز و سیستم‌های گرمایشی و سرمایشی گسترش یافت. نمایشگاه تخصصی آشپزخانه و بهداشتی و فروشگاه لوله و اتصالات نیز بخشی از این مجموعه است.</p>
        <p>تأکید ما بر کیفیت، اصالت کالا و رضایت مشتری است؛ با ارسال سریع، پشتیبانی پاسخ‌گو و خدمات صادقانه. محصولات از سوی شرکت‌های سازنده یا تأمین‌کننده و با مدت‌های متفاوت ضمانت دارند.</p>
        <p>خرید به‌صورت نقدی و اقساطی امکان‌پذیر است و سفارش خود را از طریق تلفن یا سایت می‌توانید پیگیری کنید.</p></>}
      </div>
      <aside className="h-fit space-y-3 rounded-xl bg-charcoal p-5 text-[13px] text-white">
        <h2 className="text-[15px] font-semibold">ارتباط با ما</h2>
        {site.address && <p className="leading-7 text-white/80">{site.address}</p>}
        {site.phones?.map((p) => <p key={p}><a dir="ltr" href={`tel:${p}`} className="hover:underline">{faDigits(p)}</a></p>)}
        <Link to="/contact/" className="mt-2 inline-flex h-[38px] items-center rounded-md bg-gold px-4 font-medium text-ink">تماس با ما</Link>
      </aside></div></Container>
    </>
  )
}
