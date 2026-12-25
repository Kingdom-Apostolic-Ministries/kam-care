'use client'
import { useState } from 'react'

type Month = { key: string; label: string; flagged: number; met: number; pending: number }

const SERIES = [
  { key: 'met', label: 'Closed within 72h', color: 'var(--color-navy-800)' },
  { key: 'late', label: 'Took longer or still open', color: '#7ea7d1' },
  { key: 'pending', label: 'Under 72h old', color: 'var(--color-track)' },
] as const

const split = (m: Month) => ({ met: m.met, pending: m.pending, late: m.flagged - m.met - m.pending })
const share = (m: Month) => (m.flagged > m.pending ? `${Math.round((m.met / (m.flagged - m.pending)) * 100)}%` : '—')

/** Each month's needs, split by how fast they were closed. Totals and shares are written out, and there is a table. */
export function NeedsChart({ months }: { months: Month[] }) {
  const [hover, setHover] = useState<string | null>(null)
  const max = Math.max(1, ...months.map((m) => m.flagged))
  const h = 190
  const shown = SERIES.filter((s) => s.key !== 'pending' || months.some((m) => m.pending))

  return (
    <div>
      <div className="px-5 pt-5 pb-4">
        <h2 className="text-lg font-semibold">How quickly needs are closed</h2>
        <p className="mt-0.5 text-sm text-ink-muted">Needs flagged each month, last 6 months</p>
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted" aria-label="Legend">
          {shown.map((s) => <li key={s.key} className="flex items-center gap-1.5"><span className="size-2.5 rounded" style={{ background: s.color }} /> {s.label}</li>)}
        </ul>
      </div>

      <div className="px-5" role="img" aria-label={`Column chart. ${months.map((m) => `${m.label}: ${m.flagged} flagged, ${share(m)} closed within 72 hours`).join('. ')}`}>
        <div className="flex items-end border-b border-line" style={{ height: h + 24 }}>
          {months.map((m, i) => {
            const parts = split(m)
            const active = hover === m.key
            return (
              <div key={m.key} className="relative flex h-full flex-1 flex-col items-center justify-end" onPointerEnter={() => setHover(m.key)} onPointerLeave={() => setHover(null)}>
                {active && (
                  <div className={`pointer-events-none absolute top-0 z-10 rounded-lg border border-line bg-white px-3 py-2 text-xs whitespace-nowrap shadow-md ${i < months.length / 2 ? 'left-1/2' : 'right-1/2'}`}>
                    <p className="font-semibold text-ink">{m.label}: {m.flagged} flagged</p>
                    {shown.filter((s) => parts[s.key]).map((s) => <p key={s.key} className="text-ink-muted">{parts[s.key]} {s.label.toLowerCase()}</p>)}
                  </div>
                )}
                <span className="mb-1 text-xs font-semibold text-ink tabular-nums">{m.flagged}</span>
                <div className="flex w-9 flex-col gap-0.5 overflow-hidden rounded-t" style={{ opacity: hover && !active ? 0.55 : 1 }}>
                  {(['pending', 'late', 'met'] as const).filter((k) => parts[k] > 0).map((k) => (
                    <div key={k} style={{ height: (parts[k] / max) * h, background: SERIES.find((s) => s.key === k)!.color }} />
                  ))}
                </div>
              </div>
            )
          })}
        </div>
        <div className="flex pt-2">
          {months.map((m, i) => (
            <span key={m.key} className="flex-1 text-center text-xs text-ink-muted">
              {m.label}
              <span className="block text-sm font-semibold text-ink tabular-nums">{share(m)}</span>
              {i === months.length - 1 && <span className="block">so far</span>}
            </span>
          ))}
        </div>
        <p className="mt-2 text-xs text-ink-muted">Percentages are the share closed within 72 hours.</p>
      </div>

      <details className="mt-2 px-5 text-sm">
        <summary className="cursor-pointer py-3 text-navy-800 lg:py-1.5">Show as table</summary>
        <table className="mt-2 w-full text-left">
          <thead className="text-xs text-ink-muted"><tr><th scope="col" className="py-1">Month</th><th scope="col">Flagged</th><th scope="col">Closed within 72h</th><th scope="col">Share</th></tr></thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.key} className="border-t border-line"><th scope="row" className="py-1 font-normal">{m.label}</th><td className="tabular-nums">{m.flagged}</td><td className="tabular-nums">{m.met}</td><td className="tabular-nums">{share(m)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  )
}
