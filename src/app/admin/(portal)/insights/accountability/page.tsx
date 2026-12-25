import type { Metadata } from 'next'
import Link from 'next/link'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { LATE_DAYS, loadAccountability, loadStuck, MIN_TASKS, ON_TIME_FLOOR, type View } from '@/lib/data/accountability'
import { FIRST_TOUCH_GOAL_H, parseRange, pct } from '@/lib/data/insights'
import { daysBetween, fmtShort, todayISO } from '@/lib/dates'
import { Bar, Card, CardHeader, cx, Stat, UrgencyPill } from '@/components/ui'
import { InsightsHeader } from '../header'
import { LeaderTable } from '../leader-table'

export const metadata: Metadata = { title: 'Accountability' }

const nameOf = (x: unknown) => (x as { display_name?: string; name?: string } | null)

export default async function AccountabilityPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  await requireStaff()
  const range = parseRange((await searchParams).range)
  const [d, stuck] = await Promise.all([loadAccountability(createAdminClient(), range), loadStuck(await createClient())])
  const today = todayISO()

  const listHref = (view: View) => `/admin/insights/accountability/${view}?range=${range}`
  const { taskLists: tl, needLists: nl } = d
  const gaps: { view: View; label: string; n: number; sub: string }[] = [
    { view: 'overdue', label: 'Overdue tasks', n: tl.overdue.length, sub: 'Past their due date' },
    { view: 'no-first-touch', label: 'No first touch', n: nl['no-first-touch'].length, sub: `Open over ${FIRST_TOUCH_GOAL_H}h` },
    { view: 'no-next-step', label: 'No next step', n: nl['no-next-step'].length, sub: 'Open needs with no open task' },
    { view: 'unassigned', label: 'Unassigned tasks', n: tl.unassigned.length, sub: 'No leader yet' },
    { view: 'with-pastor', label: 'Waiting on a pastor', n: tl['with-pastor'].length, sub: 'Handed over by a leader' },
  ]

  const steps = [
    { key: 'assigned', label: 'Given to a leader', hint: 'Needs with an owner or an assigned task', view: 'no-leader', missed: nl['no-leader'].length },
    { key: 'firstTouch', label: `First touch within ${FIRST_TOUCH_GOAL_H}h`, hint: 'Someone reached out within a day of the need being flagged', view: 'slow-first-touch', missed: nl['slow-first-touch'].length },
    { key: 'onTime', label: 'Tasks done on time', hint: 'Finished on or before the due date', view: 'late', missed: tl.late.length },
    { key: 'logged', label: 'Contact logged by the leader', hint: 'The rest were marked done by someone else from the care queue', view: 'not-logged', missed: tl['not-logged'].length },
    { key: 'closed72', label: 'Closed within 72h', hint: 'Needs fully closed within three days', view: 'open-past-72h', missed: nl['open-past-72h'].length },
  ] as const
  const measured = steps.filter((s) => d.current[s.key] !== null)
  const weakest = measured.length ? measured.reduce((a, b) => (d.current[b.key]! < d.current[a.key]! ? b : a)) : null
  const followUp = d.leaders.filter((l) => l.status === 'follow_up').length

  return (
    <div className="mx-auto max-w-6xl">
      <InsightsHeader tab="accountability" range={range} subtitle="Whether care gets done, by whom, and where it stalls" />

      <h2 className="mb-3 text-sm font-semibold text-ink-muted">Open gaps right now</h2>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
        {gaps.map((g) => <Stat key={g.view} label={g.label} value={g.n} sub={g.sub} tone={g.n ? 'bad' : undefined} href={g.n ? listHref(g.view) : undefined} />)}
      </div>

      <Card className="mt-6 overflow-hidden">
        <CardHeader
          title="Leader follow-through"
          subtitle={followUp ? `${followUp} ${followUp === 1 ? 'leader or team needs' : 'leaders or teams need'} a conversation` : 'No one needs a follow-up right now'}
          right={<Link href="/admin/teams" className="inline-flex min-h-11 items-center text-sm text-navy-800 hover:underline lg:min-h-6">Manage care teams</Link>}
        />
        <LeaderTable rows={d.leaders} range={range} />
        <p className="border-t border-line px-5 py-4 text-xs text-ink-muted">
          <strong>Follow up</strong> means a task is {LATE_DAYS} or more days overdue, or fewer than {pct(ON_TIME_FLOOR)} of at least {MIN_TASKS} tasks were done on time.
          Tasks count for whoever holds them now, and tasks handed to a pastor don&apos;t count as overdue.
        </p>
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card className="pb-5">
          <CardHeader title="Each step of the process" subtitle={weakest ? `Weakest step: ${weakest.label.toLowerCase()} (${pct(d.current[weakest.key])})` : 'Nothing to measure in this period yet'} />
          <ul className="space-y-4 px-5">
            {steps.map((s) => {
              const v = d.current[s.key]
              const p = d.prior[s.key]
              const change = v !== null && p !== null ? Math.round(v * 100) - Math.round(p * 100) : null
              return (
                <li key={s.key}>
                  <div className="flex justify-between gap-3 text-sm">
                    <span className="font-medium">{s.label}</span>
                    <span className="whitespace-nowrap tabular-nums">
                      <strong>{pct(v)}</strong>
                      {change !== null && <span className={cx('ml-2 text-xs', change > 0 ? 'text-ok' : change < 0 ? 'text-urgent' : 'text-ink-muted')}>{change === 0 ? 'no change' : `${change > 0 ? '+' : '−'}${Math.abs(change)} pts`}</span>}
                    </span>
                  </div>
                  {v !== null && <Bar value={v * 100} className="mt-1" />}
                  <p className="mt-1 text-xs text-ink-muted">{s.hint}</p>
                  {s.missed > 0 && <Link href={listHref(s.view)} className="inline-block py-1 text-sm font-semibold text-navy-800 hover:underline">See the {s.missed.toLocaleString()} that missed this →</Link>}
                </li>
              )
            })}
          </ul>
        </Card>

        <div className="space-y-6">
          <Card className="pb-2">
            <CardHeader title="Longest overdue" right={stuck.tasks.length > 0 && <Link href={listHref('overdue')} className="inline-flex min-h-11 items-center text-sm text-navy-800 hover:underline lg:min-h-6">See all</Link>} subtitle={stuck.taskCount > stuck.tasks.length ? `Oldest ${stuck.tasks.length} of ${stuck.taskCount} you can see` : undefined} />
            {stuck.tasks.length === 0 && <p className="px-5 pb-4 text-sm text-ink-muted">No overdue tasks.</p>}
            <ul>
              {stuck.tasks.map((t) => (
                <li key={t.id} className="border-t border-line">
                  <Link href={`/admin/members/${t.person_id}`} className="flex justify-between gap-4 px-5 py-3 text-sm hover:bg-canvas">
                  <span>
                    <span className="font-semibold">{nameOf(t.person)?.display_name ?? 'Member'}</span>
                    <span className="block text-xs text-ink-muted">{t.title} · {nameOf(t.team)?.name ?? 'Unassigned'}</span>
                  </span>
                  <span className="text-right whitespace-nowrap">
                    <span className="font-semibold text-urgent">{daysBetween(t.due_on, today)}d late</span>
                    {t.escalation_level > 1 && <span className="block text-xs text-high">Step {t.escalation_level}</span>}
                  </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
          <Card className="pb-2">
            <CardHeader title="Still waiting for a first touch" right={stuck.needs.length > 0 && <Link href={listHref('no-first-touch')} className="inline-flex min-h-11 items-center text-sm text-navy-800 hover:underline lg:min-h-6">See all</Link>} subtitle={stuck.needCount > stuck.needs.length ? `Oldest ${stuck.needs.length} of ${stuck.needCount} you can see` : undefined} />
            {stuck.needs.length === 0 && <p className="px-5 pb-4 text-sm text-ink-muted">Every need over {FIRST_TOUCH_GOAL_H} hours old has had a first touch.</p>}
            <ul>
              {stuck.needs.map((c) => (
                <li key={c.id} className="border-t border-line">
                  <Link href={`/admin/members/${c.person_id}`} className="flex justify-between gap-4 px-5 py-3 text-sm hover:bg-canvas">
                  <span>
                    <span className="font-semibold">{nameOf(c.person)?.display_name ?? 'Member'}</span>
                    <span className="block text-xs text-ink-muted">Since {fmtShort(c.opened_at)} · {nameOf(c.team)?.name ?? 'No owner'}</span>
                  </span>
                  <span><UrgencyPill urgency={c.urgency} /></span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  )
}
