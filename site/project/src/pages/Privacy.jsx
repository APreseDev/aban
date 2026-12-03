import { Container, PageTitle } from '../components/ui/index.jsx'
import { useData } from '../context/DataContext.jsx'
import { DEFAULT_PRIVACY, parseLines } from '../utils/content.js'
import { NumberedList } from './Rules.jsx'

export default function Privacy() {
  const { site } = useData()
  const custom = parseLines(site.privacyText)
  return (
    <>
      <PageTitle>حریم خصوصی</PageTitle>
      <Container className="max-w-3xl py-8"><NumberedList items={custom.length ? custom : DEFAULT_PRIVACY} /></Container>
    </>
  )
}
