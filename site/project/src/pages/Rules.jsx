import { Container, PageTitle } from '../components/ui/index.jsx'
import { useData } from '../context/DataContext.jsx'
import { DEFAULT_RULES, parseLines } from '../utils/content.js'

export function NumberedList({ items }) {
  return (
    <ol className="space-y-3">
      {items.map((r, i) => (
        <li key={i} className="flex gap-3 rounded-xl bg-white shadow-raised p-4 text-[14px] leading-7">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary text-[13px] text-white">{(i + 1).toLocaleString('fa-IR')}</span>{r}
        </li>
      ))}
    </ol>
  )
}

export default function Rules() {
  const { site } = useData()
  const custom = parseLines(site.rulesText)
  return (
    <>
      <PageTitle>قوانین و مقررات</PageTitle>
      <Container className="max-w-3xl py-8"><NumberedList items={custom.length ? custom : DEFAULT_RULES} /></Container>
    </>
  )
}
