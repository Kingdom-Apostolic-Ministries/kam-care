import Link from 'next/link'
import { RANGE_LABEL, type Range } from '@/lib/data/insights'
import { cx, linkButtonClass } from '@/components/ui'

const TABS = {
  week: { href: '/admin/insights/week', label: 'This week' },
  overview: { href: '/admin/insights', label: 'Overview' },
  accountability: { href: '/admin/insights/accountability', label: 'Accountability' },
  youth: { href: '/admin/insights/youth', label: 'Youth & young adults' },
}

const RANGES: { value: Range; label: string }[] = [
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '365', label: 'Year' },
]

/** Title, tabs and time range shared by the Insights pages. The range carries over between tabs. */
export function InsightsHeader({ tab, range, subtitle, right, campus }: { tab: keyof typeof TABS; range: Range; subtitle: string; right?: React.ReactNode; campus?: string | null }) {
  // Only these two tabs can be narrowed to a campus.
  const keep = (key: string) => (campus && (key === 'overview' || key === 'week') ? `&campus=${campus}` : '')
  return (
    <>
      <Link href="/admin" className={linkButtonClass()}>← Care queue</Link>
      <header className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight">Insights</h1>
          <p className="mt-1 text-base text-ink-muted">{subtitle}{tab !== 'week' && ` · ${RANGE_LABEL[range]}`}</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
        {right}
        {tab !== 'week' && <nav className="flex gap-2" aria-label="Time range">
          {RANGES.map((r) => (
            <Link
              key={r.value}
              href={`${TABS[tab].href}?range=${r.value}${keep(tab)}`}
              aria-current={r.value === range ? 'page' : undefined}
              className={cx(
                'rounded-full border px-4 py-1.5 text-sm font-medium',
                r.value === range ? 'border-navy-800 bg-navy-800 text-white' : 'border-line bg-white text-ink hover:bg-canvas',
              )}
            >
              {r.label}
            </Link>
          ))}
        </nav>}
        </div>
      </header>
      <nav className="mt-5 mb-6 flex gap-6 overflow-x-auto border-b border-line" aria-label="Insights sections">
        {Object.entries(TABS).map(([key, t]) => (
          <Link
            key={key}
            href={`${t.href}?range=${range}${keep(key)}`}
            aria-current={key === tab ? 'page' : undefined}
            className={cx('-mb-px border-b-2 pb-2.5 text-sm font-semibold whitespace-nowrap', key === tab ? 'border-navy-800 text-navy-800' : 'border-transparent text-ink-muted hover:text-ink')}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </>
  )
}
