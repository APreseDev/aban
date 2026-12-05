import { useId, useState } from 'react'
import { Link } from '../../router.jsx'

export function Container({ className = '', children }) {
  return <div className={`mx-auto w-full max-w-[1160px] px-4 ${className}`}>{children}</div>
}

const variants = {
  primary: 'bg-gold text-ink hover:brightness-95',
  dark: 'bg-charcoal text-white border border-charcoal hover:bg-ink',
  brand: 'bg-primary text-white hover:bg-primary-dark',
  outlineLight: 'border border-white/65 text-white hover:bg-white/10',
  outline: 'border border-charcoal text-charcoal hover:bg-snow',
}
const sizes = {
  md: 'h-[38px] px-3 text-[14px] font-medium rounded-md',
  sm: 'h-8 px-[13px] text-[12px] font-semibold rounded-[7px]',
}

export function Button({ variant = 'primary', size = 'md', to, className = '', children, ...rest }) {
  const cls = `btn-hover inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors duration-200 ease-[ease] disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${sizes[size]} ${className}`
  if (to) return <Link to={to} className={cls} {...rest}>{children}</Link>
  return <button type="button" className={cls} {...rest}>{children}</button>
}

export function Badge({ tone = 'neutral', children }) {
  const t = { neutral: 'bg-snow text-subtle border border-silver', brand: 'bg-primary text-white', mock: 'bg-gold/25 text-ink border border-gold' }[tone]
  return <span className={`inline-flex items-center rounded-xs px-2 py-0.5 text-[12px] font-medium leading-5 ${t}`}>{children}</span>
}
export const MockBadge = () => <Badge tone="mock">نمایشی</Badge>

export function Breadcrumb({ items }) {
  return (
    <nav aria-label="مسیر" className="py-4 text-[13px]">
      <ol className="flex flex-wrap items-center gap-1.5">
        {items.map(([label, to], i) => (
          <li key={label + i} className="flex items-center gap-1.5">
            {i > 0 && <span aria-hidden className="text-subtle">/</span>}
            {to ? <Link to={to} className="text-primary hover:underline">{label}</Link> : <span aria-current="page" className="text-ink">{label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  )
}

export function PageTitle({ children, sub, crumbs }) {
  return (
    <Container>
      <Breadcrumb items={crumbs || [['خانه', '/'], [children]]} />
      <h1 className="border-s-4 border-ink ps-3 text-[22px] font-semibold leading-9">{children}</h1>
      {sub && <p className="mt-2 max-w-2xl text-[14px] text-muted">{sub}</p>}
    </Container>
  )
}

export const cardCls = 'rounded-xl bg-white shadow-raised'

export function Accordion({ items }) {
  const [open, setOpen] = useState(0)
  const id = useId()
  return (
    <div className="divide-y divide-silver/60 rounded-xl bg-white shadow-raised">
      {items.map((it, i) => (
        <div key={i}>
          <h2>
            <button type="button" aria-expanded={open === i} aria-controls={`${id}-${i}`} onClick={() => setOpen(open === i ? -1 : i)}
              className="flex w-full items-center justify-between gap-4 px-4 py-4 text-start text-[15px] font-semibold hover:bg-snow">
              {it.q}
              <span aria-hidden className={`text-primary transition-transform duration-200 ${open === i ? 'rotate-45' : ''}`}>+</span>
            </button>
          </h2>
          {open === i && <div id={`${id}-${i}`} className="px-4 pb-4 text-[14px] leading-7 text-muted">{it.a}</div>}
        </div>
      ))}
    </div>
  )
}
