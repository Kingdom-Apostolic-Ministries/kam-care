import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ChevronRight } from 'lucide-react'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadAccountability, loadNeedDetails, loadTaskDetails, NEED_VIEWS, TASK_VIEWS, type NeedView, type TaskView, type View } from '@/lib/data/accountability'
import { FIRST_TOUCH_GOAL_H, GRIEF_FROM, GRIEF_TO, loadGrief, loadMembers, parseCampus, parseRange, RANGE_LABEL } from '@/lib/data/insights'
import { CAMPUS_LABELS } from '@/lib/types'
import { daysBetween, dueLabel, fmtShort, todayISO } from '@/lib/dates'
import { Card, cx, Empty, PageTitle, Pill, UrgencyPill } from '@/components/ui'

export const metadata: Metadata = { title: 'Accountability details' }

/** `now` lists are what's open today; the others cover the chosen time range. */
const GRIEF = 'missed-grief'
const VIEWS: Record<View | typeof GRIEF, { title: string; about: string; now?: boolean }> = {
  overdue: { title: 'Overdue tasks', about: 'Past their due date and not finished', now: true },
  unassigned: { title: 'Unassigned tasks', about: 'No leader has these yet', now: true },
  'with-pastor': { title: 'Waiting on a pastor', about: 'A leader asked for a pastor to step in', now: true },
  escalated: { title: 'Escalated tasks', about: 'Moved up a level after going overdue' },
  late: { title: 'Not done on time', about: 'Finished after the due date, or still overdue' },
  'not-logged': { title: 'Not logged by the leader', about: 'Marked done by someone else' },
  'no-first-touch': { title: 'No first touch', about: `Open over ${FIRST_TOUCH_GOAL_H} hours with no contact logged`, now: true },
  'no-next-step': { title: 'No next step', about: 'Open needs with no open task', now: true },
  'no-leader': { title: 'Never given to a leader', about: 'Needs with no owner and no assigned task' },
  'slow-first-touch': { title: 'First touch took too long', about: `No contact within ${FIRST_TOUCH_GOAL_H} hours of being flagged` },
  [GRIEF]: { title: 'Missed 90-day grief contact', about: `No contact logged between ${GRIEF_FROM} and ${GRIEF_TO} days after a loss was flagged, in the last 15 months` },
  'open-past-72h': { title: 'Not closed within 72 hours', about: 'Closed later than three days, or still open' },
}
const SHOW = 200

type Item = { id: string; personId: string; name: string; what: string; tag: React.ReactNode; note: string; bad: boolean; sort: string }
const nameOf = (x: unknown) => x as { display_name?: string; name?: string } | null
const day = (ts: string) => fmtShort(ts)
const has = <T extends string>(list: readonly T[], v: string): v is T => (list as readonly string[]).includes(v)

export default async function AccountabilityList({ params, searchParams }: { params: Promise<{ view: string }>; searchParams: Promise<{ range?: string; team?: string; campus?: string }> }) {
  await requireStaff()
  const [{ view }, sp] = await Promise.all([params, searchParams])
  if (view !== GRIEF && !has(TASK_VIEWS, view) && !has(NEED_VIEWS, view)) notFound()
  const range = parseRange(sp.range)
  const campus = parseCampus(sp.campus)
  const admin = createAdminClient()
  const [d, grief, sb, members] = await Promise.all([view === GRIEF ? null : loadAccountability(admin, range), view === GRIEF ? loadGrief(admin) : [], createClient(), campus ? loadMembers(admin) : null])
  const inCampus = members && new Set(members.filter((m) => m.campus_id === campus).map((m) => m.id))
  const here = (x: { person_id: string }) => !inCampus || inCampus.has(x.person_id)
  const isTask = has(TASK_VIEWS, view)
  const team = isTask && sp.team ? d?.leaders.find((l) => l.id === sp.team) : undefined
  if (isTask && sp.team && !team) notFound()

  const missed = grief.filter((g) => !g.called && here(g))
  const ids = !d ? missed.map((g) => g.id) : isTask
    ? d.taskLists[view as TaskView].filter((t) => here(t) && (!team || t.assignee_team_id === team.id)).map((t) => t.id)
    : d.needLists[view as NeedView].filter(here).map((c) => c.id)
  const items = (!d ? await griefItems(sb, missed) : isTask ? await taskItems(sb, ids) : await needItems(sb, ids, view as NeedView)).sort((a, b) => a.sort.localeCompare(b.sort))
  // Finished work reads best newest first; anything still waiting, oldest first.
  if (!VIEWS[view].now && d) items.reverse()
  const hidden = ids.length - items.length
  const v = VIEWS[view]

  return (
    <div className="mx-auto max-w-4xl">
      {campus || !d
        ? <Link href={`/admin/insights?range=${range}${campus ? `&campus=${campus}` : ''}`} className="mb-3 inline-block py-2 text-sm text-navy-800 hover:underline">← Insights{campus && ` for ${CAMPUS_LABELS[campus]}`}</Link>
        : <Link href={`/admin/insights/accountability?range=${range}`} className="mb-3 inline-block py-2 text-sm text-navy-800 hover:underline">← Accountability</Link>}
      <PageTitle title={v.title} subtitle={d ? `${v.about} · ${v.now ? 'right now' : RANGE_LABEL[range]}` : v.about} />
      {campus && (
        <p className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-base">
          <span>Showing <strong className="font-semibold">{CAMPUS_LABELS[campus]}</strong></span>
          <Link href={`/admin/insights/accountability/${view}?range=${range}`} className="text-navy-800 hover:underline">Show every campus</Link>
        </p>
      )}
      {team && (
        <p className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-base">
          <span>Showing <Link href={`/admin/teams/${team.id}`} className="font-semibold text-navy-800 underline underline-offset-2">{team.name}</Link></span>
          <Link href={`/admin/insights/accountability/${view}?range=${range}`} className="text-navy-800 hover:underline">Show everyone</Link>
        </p>
      )}
      {hidden > 0 && (
        <p className="mb-5 rounded-lg bg-navy-100 px-4 py-3 text-base text-navy-900">
          {hidden} of {ids.length} {hidden === 1 ? 'isn’t' : 'aren’t'} listed because only pastors can see {hidden === 1 ? 'it' : 'them'}.
        </p>
      )}
      <Card className="overflow-hidden">
        {items.length ? (
          <ul className="divide-y divide-line">
            {items.slice(0, SHOW).map((i) => (
              <li key={i.id}>
                <Link href={`/admin/members/${i.personId}`} className="flex min-h-16 items-center gap-3 px-5 py-3.5 hover:bg-canvas focus-visible:-outline-offset-2">
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2"><span className="text-lg font-semibold">{i.name}</span>{i.tag}</span>
                    <span className="block text-sm text-ink-muted">{i.what}</span>
                  </span>
                  <span className={cx('max-w-36 shrink-0 text-right text-sm', i.bad ? 'font-semibold text-urgent' : 'text-ink-muted')}>{i.note}</span>
                  <ChevronRight className="size-5 shrink-0 text-ink-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        ) : <Empty>{ids.length ? 'Nothing you can see here.' : 'Nothing here. That’s good news.'}</Empty>}
      </Card>
      {items.length > SHOW && <p className="mt-3 text-sm text-ink-muted">Showing {SHOW} of {items.length}.{VIEWS[view].now ? '' : ' Pick a shorter time range to narrow it down.'}</p>}
    </div>
  )
}

type Sb = Awaited<ReturnType<typeof createClient>>

async function taskItems(sb: Sb, ids: string[]): Promise<Item[]> {
  const today = todayISO()
  return (await loadTaskDetails(sb, ids)).map((t) => {
    const done = t.status === 'done'
    return {
      id: t.id, personId: t.person_id, name: nameOf(t.person)?.display_name ?? 'Member',
      what: `${t.title} · ${nameOf(t.team)?.name ?? 'Unassigned'}`,
      tag: t.escalation_level > 1 && <Pill tone="warn">Step {t.escalation_level}</Pill>,
      note: done ? `Due ${day(t.due_on)}${t.completed_at ? `, done ${day(t.completed_at)}` : ''}` : dueLabel(t.due_on, today),
      bad: !done && t.due_on < today, sort: t.due_on,
    }
  })
}

/** Families still without a later contact come first, then the rest; the longest wait leads each group. */
async function griefItems(sb: Sb, missed: Awaited<ReturnType<typeof loadGrief>>): Promise<Item[]> {
  const byId = new Map(missed.map((g) => [g.id, g]))
  return (await loadNeedDetails(sb, missed.map((g) => g.id))).map((c) => {
    const { lastContact, contactedLate } = byId.get(c.id)!
    return {
      id: c.id, personId: c.person_id, name: nameOf(c.person)?.display_name ?? 'Member',
      // The list spans two calendar years, so the year matters.
      what: `Loss flagged ${day(c.opened_at)}, ${c.opened_at.slice(0, 4)} · ${nameOf(c.team)?.name ?? 'No owner'}`,
      tag: null, note: !lastContact ? 'No contact logged' : `${contactedLate ? 'Contacted later' : 'Last contact'}, ${day(lastContact).replace(' ', '\u00a0')}`, bad: !contactedLate,
      sort: `${contactedLate ? 1 : 0}${c.opened_at}`,
    }
  })
}

async function needItems(sb: Sb, ids: string[], view: NeedView): Promise<Item[]> {
  const today = todayISO()
  return (await loadNeedDetails(sb, ids)).map((c) => {
    const open = c.status === 'open'
    const age = daysBetween(c.opened_at.slice(0, 10), today)
    const note = view === 'slow-first-touch'
      ? c.first_touch_at ? `After ${Math.round((Date.parse(c.first_touch_at) - Date.parse(c.opened_at)) / 3_600_000)} hours` : 'No contact yet'
      : open ? `Open ${age} day${age === 1 ? '' : 's'}` : `Closed ${day(c.closed_at ?? c.opened_at)}`
    return {
      id: c.id, personId: c.person_id, name: nameOf(c.person)?.display_name ?? 'Member',
      what: `${c.action_title} · ${nameOf(c.team)?.name ?? 'No owner'} · Flagged ${day(c.opened_at)}`,
      tag: <UrgencyPill urgency={c.urgency} />, note, bad: open, sort: c.opened_at,
    }
  })
}
