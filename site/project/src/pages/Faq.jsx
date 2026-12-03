import { Container, PageTitle, Accordion } from '../components/ui/index.jsx'
import { useData } from '../context/DataContext.jsx'
import { faDigits } from '../utils/format.js'
import { parseFaq } from '../utils/content.js'

const Phones = ({ list }) => <>{list.map((p, i) => <span key={p}>{i > 0 && ' ، '}<a dir="ltr" className="inline-block text-primary" href={`tel:${p}`}>{faDigits(p)}</a></span>)}</>

const makeItems = (phones, shippingText) => [
  { q: 'ضمانت محصولات چگونه است؟', a: 'ضمانت توسط شرکت‌های تولیدکننده یا تأمین‌کننده ارائه می‌شود و مدت آن بسته به محصول متفاوت است.' },
  { q: 'روش خرید چگونه است؟', a: 'امکان خرید نقدی و اقساطی وجود دارد. هنگام ثبت سفارش روش پرداخت را انتخاب کنید؛ برای شرایط دقیق اقساط با پشتیبانی تماس بگیرید.' },
  { q: 'چگونه سفارشم را پیگیری کنم؟', a: 'با کد سفارش و شماره موبایل از صفحهٔ «پیگیری سفارش» یا از طریق تلفن.' },
  { q: 'برای مشاوره چه کنم؟', a: <>برای مشاوره با شماره‌های <Phones list={phones} /> تماس بگیرید.</> },
  { q: 'آیا فروش عمده دارید؟', a: <>اطلاعاتی درباره قیمت و شرایط همکاری عمده در این سایت ثبت نشده است. لطفاً با شماره‌های <Phones list={phones} /> تماس بگیرید.</> },
  { q: 'زمان ارسال چقدر است؟', a: 'معمولاً ۳ تا ۷ روز کاری؛ بسته به مقصد، نوع محصول و روش ارسال.' },
  { q: 'هزینه ارسال چگونه محاسبه می‌شود؟', a: shippingText || 'هزینه ارسال به وزن، ابعاد، شهر مقصد و روش ارسال بستگی دارد.' },
  { q: 'اگر کالا آسیب دیده یا مغایرت داشت چه کنم؟', a: 'حداکثر تا ۲۴ ساعت پس از تحویل با پشتیبانی تماس بگیرید.' },
  { q: 'آیا خدمات نصب دارید؟', a: 'برای مشتریان ساکن یزد و بسته به نوع محصول، امکان نصب وجود دارد.' },
]

export default function Faq() {
  const { site } = useData()
  const custom = parseFaq(site.faqText)
  return (<><PageTitle>پرسش‌های متداول</PageTitle><Container className="max-w-3xl py-8"><Accordion items={custom.length ? custom : makeItems(site.phones, site.shippingText)} /></Container></>)
}
