import Link from 'next/link'
import { ChevronRight, Lock } from 'lucide-react'
import { dueLabel } from '@/lib/dates'
import { Pill, cx } from './ui'

export type Assignment = {
  id: string; href: string; name: string; title: string; subtitle: string | null; dueOn: string; sensitive: boolean; outcome: string | null
}

/** Open assignments as short rows, grouped by when they're due. Each row opens its details. */
export function AssignmentList({ items, today }: { items: Assignment[]; today: string }) {
  const groups = [
    { label: 'Overdue', late: true, rows: items.filter((i) => i.dueOn < today) },
    { label: 'Today', late: false, rows: items.filter((i) => i.dueOn === today) },
    { label: 'Coming up', late: false, rows: items.filter((i) => i.dueOn > today) },
  ].filter((g) => g.rows.length)
  return (
    <div className="space-y-6">
      {groups.map((g) => (
        <section key={g.label}>
          <h2 className={cx('mb-2 px-1 text-lg font-semibold', g.late && 'text-urgent')}>{g.label} · {g.rows.length}</h2>
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
            {g.rows.map((t) => (
              <li key={t.id}>
                <Link href={t.href} className="flex min-h-16 items-center gap-3 px-5 py-4 hover:bg-canvas focus-visible:-outline-offset-2">
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-lg font-semibold">{t.name}</span>
                      {t.sensitive && <Lock className="size-4 text-navy-800" aria-label="Private" />}
                      {t.outcome === 'left_message' && <Pill tone="warn">Left a message</Pill>}
                      {t.outcome === 'needs_pastor' && <Pill tone="bad">With a pastor</Pill>}
                    </span>
                    <span className="block text-[16px] text-ink-muted">{t.title}{t.subtitle ? ` · ${t.subtitle}` : ''}</span>
                  </span>
                  <span className={cx('shrink-0 text-right text-[15px]', g.late ? 'font-semibold text-urgent' : 'text-ink-muted')}>{dueLabel(t.dueOn, today)}</span>
                  <ChevronRight className="size-5 shrink-0 text-ink-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
