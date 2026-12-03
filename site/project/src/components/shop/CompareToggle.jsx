import { useCompare } from '../../context/CompareContext.jsx'

export default function CompareToggle({ id, name, className = '' }) {
  const { has, toggle } = useCompare()
  const on = has(id)
  return (
    <button type="button" aria-pressed={on} aria-label={`${on ? 'حذف از مقایسه' : 'افزودن به مقایسه'}: ${name}`} onClick={() => toggle(id)}
      className={`inline-flex h-7 items-center gap-1 rounded-sm border px-2 text-[11px] transition-colors duration-200 ${on ? 'border-primary bg-primary/10 text-primary' : 'border-silver text-subtle hover:border-primary hover:text-primary'} ${className}`}>
      <span aria-hidden>⇄</span>{on ? 'در مقایسه' : 'مقایسه'}
    </button>
  )
}
