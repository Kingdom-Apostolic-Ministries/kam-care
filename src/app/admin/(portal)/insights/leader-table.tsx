import Link from 'next/link'
import { fmtShort } from '@/lib/dates'
import { CAMPUS_LABELS } from '@/lib/types'
import type { LeaderRow } from '@/lib/data/accountability'
import { cx, Pill } from '@/components/ui'

const STATUS = {
  follow_up: { label: 'Follow up', tone: 'bad' },
  on_track: { label: 'On track', tone: 'ok' },
  no_tasks: { label: 'No tasks', tone: 'neutral' },
} as const

const of = (n: number, total: number) => (total ? `${n} of ${total}` : '—')

/** One row per leader or team, those who need a conversation first. Counts, not just percentages, so small numbers read fairly. */
export function LeaderTable({ rows }: { rows: LeaderRow[] }) {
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
                {r.personId
                  ? <Link href={`/admin/members/${r.personId}`} className="font-semibold hover:underline">{r.name}</Link>
                  : <span className="font-semibold">{r.name}</span>}
                <span className="block text-xs text-ink-muted">{r.campusId ? CAMPUS_LABELS[r.campusId] : 'All campuses'} · {r.open} open</span>
              </th>
              <td className="px-5 py-3.5"><Pill tone={STATUS[r.status].tone} className="whitespace-nowrap">{STATUS[r.status].label}</Pill></td>
              <td className="px-5 py-3.5 tabular-nums">{of(r.onTime, r.due)}</td>
              <td className="px-5 py-3.5 tabular-nums">{of(r.logged, r.done)}</td>
              <td className={cx('px-5 py-3.5 tabular-nums', r.overdue > 0 && 'font-semibold text-urgent')}>
                {r.overdue}
                {r.overdue > 0 && <span className="block text-xs font-normal whitespace-nowrap">oldest {r.oldestDays}d</span>}
                {r.withPastor > 0 && <span className="block text-xs font-normal whitespace-nowrap text-ink-muted">{r.withPastor} with a pastor</span>}
              </td>
              <td className="px-5 py-3.5 tabular-nums">{r.escalated}</td>
              <td className="px-5 py-3.5 text-ink-muted">{r.lastContact ? fmtShort(r.lastContact) : 'None'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
