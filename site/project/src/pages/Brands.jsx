import { Container, PageTitle } from '../components/ui/index.jsx'
import { Link } from '../router.jsx'
import { assetUrl } from '../api/client.js'
import { useData } from '../context/DataContext.jsx'

export default function Brands() {
  const { brandList } = useData()
  return (
    <>
      <PageTitle sub="برندهای زیر در مجموعه ما عرضه می‌شوند. فهرست ممکن است کامل نباشد.">برندها</PageTitle>
      <Container className="py-8">
        <ul className="grid grid-cols-2 gap-[10px] sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {brandList.map((b) => (
            <li key={b.name}><Link to={`/shop/?brand=${encodeURIComponent(b.name)}`} dir="ltr" aria-label={b.name} className="flex h-20 items-center justify-center rounded-xl bg-white px-2 text-center text-[13px] font-medium shadow-raised transition-colors duration-200 hover:text-primary">
              {b.logo ? <img src={assetUrl(b.logo)} alt={b.name} loading="lazy" className="max-h-[64px] w-full object-contain" /> : b.name}</Link></li>
          ))}
        </ul>
      </Container>
    </>
  )
}
