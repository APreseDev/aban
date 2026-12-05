import HeroSlider from '../components/home/HeroSlider.jsx'
import CampaignBanner from '../components/home/CampaignBanner.jsx'
import { CategoryStrip, PromoStrip, ProductPanel, FeaturedBox, BannerPair, BrandStrip, ContactBanner, InstagramBanner, TopSellers, byCategory } from '../components/home/sections.jsx'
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
      <CategoryStrip />
      <CampaignBanner />
      <PromoStrip />
      <ProductPanel title="محصولات گرمایشی" to={categoryPath('heating')} tone="dark" items={by('heating')} />
      <FeaturedBox />
      <BannerPair />
      <ProductPanel title="لوله و اتصالات" to={categoryPath('pipes-fittings')} tone="gray" items={by('pipes-fittings')} />
      <BrandStrip />
      <ProductPanel title="لوازم بهداشتی" to={categoryPath('sanitary')} tone="gray" items={by('sanitary')} />
      {site.instagram?.url ? <InstagramBanner /> : <ContactBanner />}
      <ProductPanel title="شیرآلات" to={categoryPath('faucets')} tone="dark" items={by('faucets')} cta />
      <TopSellers />
    </>
  )
}
