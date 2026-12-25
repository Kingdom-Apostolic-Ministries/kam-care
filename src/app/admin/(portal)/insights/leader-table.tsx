import Link from 'next/link'
import { fmtShort } from '@/lib/dates'
import { CAMPUS_LABELS } from '@/lib/types'
import type { LeaderRow, TaskView } from '@/lib/data/accountability'
import type { Range } from '@/lib/data/insights'
import { cx, Pill } from '@/components/ui'

const STATUS = {
  follow_up: { label: 'Follow up', tone: 'bad' },
  on_track: { label: 'On track', tone: 'ok' },
  no_tasks: { label: 'No tasks', tone: 'neutral' },
} as const

const of = (n: number, total: number) => (total ? `${n} of ${total}` : '—')

/** A number that opens the list behind it. Zero has nothing to open, so it stays plain. */
function Drill({ n, view, row, range, label, children }: { n: number; view: TaskView; row: LeaderRow; range: Range; label: string; children: React.ReactNode }) {
  if (!n) return <>{children}</>
  return (
    <Link href={`/admin/insights/accountability/${view}?range=${range}&team=${row.id}`} aria-label={`${row.name}: ${label}`} className="-my-1 inline-block py-1 underline decoration-1 underline-offset-2 hover:decoration-2">
      {children}
    </Link>
  )
}

/** One row per leader or team, those who need a conversation first. Counts, not just percentages, so small numbers read fairly. */
export function LeaderTable({ rows, range }: { rows: LeaderRow[]; range: Range }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[820px] text-sm">
        <thead className="bg-canvas text-left text-xs tracking-wider text-ink-muted uppercase">
          <tr>
            {['Leader', 'Status', 'Done on time', 'Logged by them', 'Overdue now', 'Escalated', 'Last logged contact'].map((h) => (
              <th key={h} scope="col" className="px-5 py-3 font-medium">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-line align-top">
              <th scope="row" className="px-5 py-3.5 text-left font-normal">
                <Link href={`/admin/teams/${r.id}`} className="font-semibold hover:underline">{r.name}</Link>
                <span className="block text-xs text-ink-muted">{r.campusId ? CAMPUS_LABELS[r.campusId] : 'All campuses'} · {r.open} open</span>
              </th>
              <td className="px-5 py-3.5"><Pill tone={STATUS[r.status].tone} className="whitespace-nowrap">{STATUS[r.status].label}</Pill></td>
              <td className="px-5 py-3.5 tabular-nums"><Drill n={r.due - r.onTime} view="late" row={r} range={range} label={`${r.due - r.onTime} not done on time`}>{of(r.onTime, r.due)}</Drill></td>
              <td className="px-5 py-3.5 tabular-nums"><Drill n={r.done - r.logged} view="not-logged" row={r} range={range} label={`${r.done - r.logged} not logged by them`}>{of(r.logged, r.done)}</Drill></td>
              <td className={cx('px-5 py-3.5 tabular-nums', r.overdue > 0 && 'font-semibold text-urgent')}>
                <Drill n={r.overdue} view="overdue" row={r} range={range} label={`${r.overdue} overdue`}>{r.overdue}</Drill>
                {r.overdue > 0 && <span className="block text-xs font-normal whitespace-nowrap">oldest {r.oldestDays}d</span>}
                {r.withPastor > 0 && <span className="block text-xs font-normal whitespace-nowrap text-ink-muted"><Drill n={r.withPastor} view="with-pastor" row={r} range={range} label={`${r.withPastor} with a pastor`}>{r.withPastor} with a pastor</Drill></span>}
              </td>
              <td className="px-5 py-3.5 tabular-nums"><Drill n={r.escalated} view="escalated" row={r} range={range} label={`${r.escalated} escalated`}>{r.escalated}</Drill></td>
              <td className="px-5 py-3.5 text-ink-muted">{r.lastContact ? fmtShort(r.lastContact) : 'None'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
