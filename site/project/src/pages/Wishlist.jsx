import { Container, PageTitle, Button } from '../components/ui/index.jsx'
import ShopCard from '../components/shop/ShopCard.jsx'
import { useData } from '../context/DataContext.jsx'
import { useWishlist } from '../context/WishlistContext.jsx'

export default function Wishlist() {
  const { products } = useData()
  const { ids, recent } = useWishlist()
  const liked = ids.map((id) => products.find((p) => p.id === id)).filter(Boolean)
  const seen = recent.map((id) => products.find((p) => p.id === id)).filter(Boolean)
  return (
    <>
      <PageTitle>علاقه‌مندی‌ها</PageTitle>
      <Container className="py-8">
        {liked.length ? (
          <div className="grid grid-cols-2 gap-[10px] md:grid-cols-3 xl:grid-cols-4">{liked.map((p) => <ShopCard key={p.id} p={p} />)}</div>
        ) : (
          <div className="rounded-xl bg-snow p-10 text-center text-muted">
            <p>هنوز محصولی به علاقه‌مندی‌ها اضافه نکرده‌اید. روی نماد قلب هر محصول بزنید.</p>
            <div className="mt-4"><Button to="/shop/">مشاهده محصولات</Button></div>
          </div>
        )}
        <p className="mt-3 text-center text-[12px] text-subtle">فهرست علاقه‌مندی‌ها فقط در همین مرورگر ذخیره می‌شود.</p>
        {seen.length > 0 && (
          <section className="mt-10" aria-labelledby="rc">
            <h2 id="rc" className="mb-3 border-s-4 border-ink ps-2 text-[16px] font-semibold">بازدیدهای اخیر</h2>
            <div className="grid grid-cols-2 gap-[10px] md:grid-cols-3 xl:grid-cols-4">{seen.slice(0, 8).map((p) => <ShopCard key={p.id} p={p} />)}</div>
          </section>
        )}
      </Container>
    </>
  )
}
