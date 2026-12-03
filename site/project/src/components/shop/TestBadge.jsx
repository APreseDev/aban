// برچسب «حالت آزمایشی»؛ تا وقتی ارائه‌دهندهٔ فیک فعال است نمایش داده می‌شود.
export default function TestBadge({ children = 'حالت آزمایشی', className = '' }) {
  return <span className={`inline-flex items-center rounded-full bg-gold/25 px-2.5 py-0.5 text-[11px] font-semibold text-ink ${className}`}>{children}</span>
}
