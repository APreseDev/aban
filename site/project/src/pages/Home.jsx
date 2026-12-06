import HeroSlider from '../components/home/HeroSlider.jsx'
import CampaignBanner from '../components/home/CampaignBanner.jsx'
import { CategoryStrip, PromoStrip, ProductPanel, FeaturedBox, BannerPair, BrandStrip, ContactBanner, InstagramBanner, TopSellers, byCategory } from '../components/home/sections.jsx'
import Reveal from '../components/anim/Reveal.jsx'
import { categoryPath } from '../data/categories.js'
import { useData } from '../context/DataContext.jsx'

// ترتیب مطابق صفحه مرجع:
// هیرو ← دسته‌ها ← ارسال/تخفیف ← گرمایشی(تیره) ← جعبه قرمز ← بنرها ← پنل خاکستری ←
// برندها ← پنل خاکستری ← بنر گرادیانی ← پنل تیره ← پرطرفدار
export default function Home() {
  const { products, site } = useData()
  const by = (slug) => byCategory(products, slug)
  return (
    <>
      <h1 className="sr-only">آبان؛ فروشگاه اینترنتی تجهیزات ساختمانی و تأسیساتی</h1>
      <HeroSlider />
      <Reveal><CategoryStrip /></Reveal>
      <Reveal><CampaignBanner /></Reveal>
      <Reveal><PromoStrip /></Reveal>
      <Reveal><ProductPanel title="محصولات گرمایشی" to={categoryPath('heating')} tone="dark" items={by('heating')} /></Reveal>
      <Reveal><FeaturedBox /></Reveal>
      <Reveal><BannerPair /></Reveal>
      <Reveal><ProductPanel title="لوله و اتصالات" to={categoryPath('pipes-fittings')} tone="gray" items={by('pipes-fittings')} /></Reveal>
      <Reveal><BrandStrip /></Reveal>
      <Reveal><ProductPanel title="لوازم بهداشتی" to={categoryPath('sanitary')} tone="gray" items={by('sanitary')} /></Reveal>
      <Reveal>{site.instagram?.url ? <InstagramBanner /> : <ContactBanner />}</Reveal>
      <Reveal><ProductPanel title="شیرآلات" to={categoryPath('faucets')} tone="dark" items={by('faucets')} cta /></Reveal>
      <Reveal><TopSellers /></Reveal>
    </>
  )
}
