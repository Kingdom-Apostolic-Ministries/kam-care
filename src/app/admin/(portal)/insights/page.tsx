import type { Metadata } from 'next'
import Link from 'next/link'
import { ChevronRight, CircleAlert, CircleCheck } from 'lucide-react'
import { requireStaff } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadAccountability, type View } from '@/lib/data/accountability'
import { FIRST_TOUCH_GOAL_H, fmtHours, loadInsights, MIN_SAMPLE, parseCampus, parseRange, pct, RANGE_LABEL, type Range } from '@/lib/data/insights'
import { CAMPUS_LABELS, CHANNEL_LABELS } from '@/lib/types'
import { Bar, Card, CardHeader, Pill, Stat } from '@/components/ui'
import { CampusSelect } from '../queue-client'
import { InsightsHeader } from './header'
import { NeedsChart } from './needs-chart'

export const metadata: Metadata = { title: 'Insights' }

const PRIOR: Record<Range, string> = { '30': 'the 30 days before', '90': 'the 90 days before', '365': 'the year before' }
/** A drop smaller than this many points isn't worth raising. */
const DROP_POINTS = 5
const GRIEF_FLOOR = 0.8

type Insights = Awaited<ReturnType<typeof loadInsights>>
type Accountability = Awaited<ReturnType<typeof loadAccountability>>
type Flag = { key: string; title: string; body: string; href?: string; action?: string }

const people = (n: number) => (n === 1 ? '1 person has' : `${n} people have`)

/** What a pastor should look at first, most pressing first. Each links to the list behind it. */
function whatNeedsAttention(d: Insights, acc: Accountability, range: Range, campus: string | null): Flag[] {
  const list = (view: View | 'missed-grief', c = campus) => `/admin/insights/accountability/${view}?range=${range}${c ? `&campus=${c}` : ''}`
  const count = (rows: { person_id: string }[], c = campus) => rows.filter((r) => !c || d.campusOf.get(r.person_id) === c).length
  const out: Flag[] = []

  const waiting = count(acc.needLists['no-first-touch'])
  if (waiting) out.push({ key: 'waiting', title: `${people(waiting)} waited over ${FIRST_TOUCH_GOAL_H} hours for a first touch`, body: 'Their need is open and no one has logged a contact yet.', href: list('no-first-touch'), action: 'See who' })
  const overdue = count(acc.taskLists.overdue)
  if (overdue) out.push({ key: 'overdue', title: `${overdue} ${overdue === 1 ? 'task is' : 'tasks are'} overdue`, body: 'Past the due date and not finished.', href: list('overdue'), action: 'See tasks' })
  const unassigned = count(acc.taskLists.unassigned)
  if (unassigned) out.push({ key: 'unassigned', title: `${unassigned} ${unassigned === 1 ? 'task has' : 'tasks have'} no leader`, body: 'No one will follow up until someone is assigned.', href: list('unassigned'), action: 'See tasks' })

  for (const s of d.scorecard) {
    if ((campus && s.id !== campus) || s.flagged < MIN_SAMPLE || s.firstTouch === null || s.firstTouch <= FIRST_TOUCH_GOAL_H) continue
    const slow = count(acc.needLists['slow-first-touch'], s.id)
    out.push({ key: `slow-${s.id}`, title: `${CAMPUS_LABELS[s.id]} is slower than the ${FIRST_TOUCH_GOAL_H}-hour goal`, body: `A first touch there typically takes ${fmtHours(s.firstTouch)}. ${slow} of ${s.flagged} needs waited longer than ${FIRST_TOUCH_GOAL_H} hours.`, href: list('slow-first-touch', s.id), action: 'See needs' })
  }

  const drop = d.kpis.closed72Delta === null ? 0 : Math.round(d.kpis.closed72Delta * 100)
  if (drop <= -DROP_POINTS) out.push({ key: 'closing', title: `Fewer needs are closed within 72 hours`, body: `${pct(d.kpis.closed72)} now, down ${-drop} points from ${PRIOR[range]}.`, href: list('open-past-72h'), action: 'See needs' })
  const g = d.outcomes.grief
  if (g.of >= MIN_SAMPLE && g.called / g.of < GRIEF_FLOOR) out.push({ key: 'grief', title: 'Some grieving families missed their 90-day contact', body: `${g.of - g.called} of ${g.of} had no contact logged around 90 days after their loss.`, href: list('missed-grief'), action: 'See families' })
  const leaders = campus ? 0 : acc.leaders.filter((l) => l.status === 'follow_up').length
  if (leaders) out.push({ key: 'leaders', title: `${leaders} ${leaders === 1 ? 'leader or team needs' : 'leaders or teams need'} a conversation`, body: 'Tasks are running late or often finished after the due date.', href: `/admin/insights/accountability?range=${range}`, action: 'See leaders' })
  return out
}

/** "12% more than the 90 days before", or null when there is nothing fair to compare with. */
function versus(now: number, before: number | null, range: Range) {
  if (before === null || !before) return null
  const p = Math.round(((now - before) / before) * 100)
  return p === 0 ? `Same as ${PRIOR[range]}` : `${Math.abs(p)}% ${p > 0 ? 'more' : 'fewer'} than ${PRIOR[range]}`
}

export default async function InsightsPage({ searchParams }: { searchParams: Promise<{ range?: string; campus?: string }> }) {
  await requireStaff()
  const sp = await searchParams
  const range = parseRange(sp.range)
  const campus = parseCampus(sp.campus)
  const db = createAdminClient()
  const [d, acc] = await Promise.all([loadInsights(db, range, campus), loadAccountability(db, range)])
  const k = d.kpis
  const flags = whatNeedsAttention(d, acc, range, campus)
  const maxNeed = Math.max(1, ...d.needs.map(([, n]) => n))
  const where = campus ? CAMPUS_LABELS[campus] : 'the KAM family'

  const ftDelta = k.firstTouchDelta === null ? null : Math.round(k.firstTouchDelta)
  const closedDelta = k.closed72Delta === null ? null : Math.round(k.closed72Delta * 100)
  const o = d.outcomes
  const outcomes: { label: string; value: string; note: string; link?: { href: string; text: string } }[] = [
    { label: 'Members who’d stopped coming and returned', value: o.lapsed.of ? pct(o.lapsed.back / o.lapsed.of) : '—', note: o.lapsed.of ? `${o.lapsed.back} of ${o.lapsed.of} back within 60 days of a first touch` : 'Shows once people have had 60 days to return' },
    { label: 'Grieving families contacted around 90 days', value: o.grief.of ? pct(o.grief.called / o.grief.of) : '—', note: o.grief.of ? `${o.grief.called} of ${o.grief.of} families in the last 15 months` : 'Shows once a family passes 120 days',
      link: o.grief.called < o.grief.of ? { href: `/admin/insights/accountability/missed-grief?range=${range}${campus ? `&campus=${campus}` : ''}`, text: `See the ${o.grief.of - o.grief.called} missed` } : undefined },
    { label: 'Check-in score after a contact', value: o.lift.points === null ? '—' : `${Math.round(o.lift.points) > 0 ? '+' : Math.round(o.lift.points) < 0 ? '−' : ''}${Math.abs(Math.round(o.lift.points))} pts`, note: o.lift.of ? `Average change within two weeks, from ${o.lift.of} contacts` : 'Needs a check-in before and after a contact' },
    { label: 'Members’ rating of their care', value: o.rating.average === null ? '—' : `${o.rating.average.toFixed(1)} / 5`, note: o.rating.of ? `From ${o.rating.of} ${o.rating.of === 1 ? 'rating' : 'ratings'}` : 'No ratings in this period' },
    { label: 'People with a practical help request handled', value: String(o.helped), note: 'Requests approved or closed, such as food, bills or a ride' },
  ]

  return (
    <div className="mx-auto max-w-6xl">
      <InsightsHeader
        tab="overview" range={range} campus={campus} subtitle={`How well we’re caring for ${where}`}
        right={<CampusSelect key={campus ?? 'all'} value={campus ?? ''} range={range} campuses={Object.entries(CAMPUS_LABELS).map(([id, name]) => ({ id, name }))} />}
      />

      <Card className="overflow-hidden">
        <CardHeader title="Needs attention" subtitle={flags.length ? 'Most pressing first' : undefined} />
        {flags.length ? (
          <ul>
            {flags.map((f) => <li key={f.key} className="border-t border-line"><FlagRow flag={f} /></li>)}
          </ul>
        ) : (
          <p className="flex items-center gap-2 px-5 pb-5 text-base"><CircleCheck className="size-5 shrink-0 text-ok" aria-hidden /> Nothing is overdue, unassigned or past its goal right now.</p>
        )}
      </Card>

      <h2 className="mt-8 mb-3 text-lg font-semibold">The {RANGE_LABEL[range]}</h2>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Needs flagged" value={k.needs.toLocaleString()} sub={versus(k.needs, k.needsPrior, range) ?? 'No earlier period to compare yet'} />
        <Stat
          label="Typical first touch" value={fmtHours(k.firstTouch)}
          tone={k.firstTouch === null ? undefined : k.firstTouch <= FIRST_TOUCH_GOAL_H ? 'good' : 'bad'}
          sub={k.firstTouch === null ? 'No contacts yet' : <>{k.firstTouch <= FIRST_TOUCH_GOAL_H ? 'Within' : 'Over'} the {FIRST_TOUCH_GOAL_H}h goal{ftDelta !== null && ftDelta !== 0 && `, ${Math.abs(ftDelta)}h ${ftDelta < 0 ? 'faster' : 'slower'} than before`}</>}
        />
        <Stat
          label="Closed within 72h" value={pct(k.closed72)}
          tone={closedDelta ? (closedDelta > 0 ? 'good' : 'bad') : undefined}
          sub={k.closed72 === null ? 'No needs to judge yet' : closedDelta === null ? 'No earlier period to compare yet' : closedDelta === 0 ? `Same as ${PRIOR[range]}` : `${closedDelta > 0 ? 'Up' : 'Down'} ${Math.abs(closedDelta)} ${Math.abs(closedDelta) === 1 ? 'point' : 'points'} from ${PRIOR[range]}`}
        />
        <Stat label="Members contacted" value={k.contacted.toLocaleString()} sub={`${pct(k.contactedShare)} of members. ${k.responded.toLocaleString()} responded.`} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card className="pb-4"><NeedsChart months={d.months} /></Card>
        <Card className="pb-5">
          <CardHeader title="What people need" subtitle={`Needs by type, ${RANGE_LABEL[range]}`} />
          {d.needs.length === 0 && <p className="px-5 text-sm text-ink-muted">No needs flagged in this period.</p>}
          <ul className="space-y-2.5 px-5">
            {d.needs.map(([label, n]) => (
              <li key={label}>
                <div className="flex justify-between text-sm"><span>{label}</span><span className="font-semibold tabular-nums">{n}</span></div>
                <Bar value={n} max={maxNeed} className="mt-1" />
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card className="mt-6 overflow-hidden">
        <CardHeader title="Campus by campus" subtitle={`Choose a campus to see only its numbers. First touch and closing cover the ${RANGE_LABEL[range]}.`} />
        <ul className="lg:hidden">
          {d.scorecard.map((s) => (
            <li key={s.id} className="border-t border-line px-5 py-4">
              <div className="flex items-center justify-between gap-3"><CampusLink id={s.id} range={range} current={campus} /><OverGoal hours={s.firstTouch} /></div>
              <dl className="mt-1 grid grid-cols-3 gap-x-3 gap-y-3 text-sm">
                {campusCells(s).map(([label, value]) => <div key={label}><dt className="text-xs text-ink-muted">{label}</dt><dd className="font-semibold tabular-nums">{value}</dd></div>)}
              </dl>
            </li>
          ))}
        </ul>
        <table className="hidden w-full text-sm lg:table">
          <thead className="bg-canvas text-left text-xs text-ink-muted">
            <tr><th scope="col" className="px-5 py-3 font-medium">Campus</th>{campusCells(d.scorecard[0]).map(([label]) => <th key={label} scope="col" className="px-5 py-3 font-medium">{label}</th>)}</tr>
          </thead>
          <tbody>
            {d.scorecard.map((s) => (
              <tr key={s.id} className={s.id === campus ? 'border-t border-line bg-navy-50' : 'border-t border-line'}>
                <th scope="row" className="px-5 py-2.5 text-left"><CampusLink id={s.id} range={range} current={campus} /></th>
                {campusCells(s).map(([label, value]) => <td key={label} className="px-5 tabular-nums">{value}{label === 'First touch' && <> <OverGoal hours={s.firstTouch} /></>}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="border-t border-line px-5 py-3 text-xs text-ink-muted">Check-in score is the average weekly check-in over the last 4 weeks, from 0 to 100.</p>
      </Card>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
        <Card className="pb-5">
          <CardHeader title="What gets a response" subtitle="Share of contacts where someone responded" />
          {d.channelRates.length === 0 && <p className="px-5 text-sm text-ink-muted">No contacts logged in this period.</p>}
          <ul className="space-y-4 px-5">
            {d.channelRates.map((c) => (
              <li key={c.channel}>
                <div className="flex justify-between gap-3 text-sm">
                  <span>{CHANNEL_LABELS[c.channel]} <span className="text-xs text-ink-muted">{Math.round(c.rate! * c.total)} of {c.total}</span></span>
                  <span className="font-semibold tabular-nums">{pct(c.rate)}</span>
                </div>
                <Bar value={c.rate! * 100} className="mt-1" />
              </li>
            ))}
          </ul>
        </Card>
        <Card className="pb-2">
          <CardHeader title="What happens after care" />
          <dl>
            {outcomes.map((x) => (
              <div key={x.label} className="flex items-center justify-between gap-4 border-t border-line px-5 py-3">
                <dt className="text-sm font-medium">{x.label}<span className="block text-xs font-normal text-ink-muted">{x.note}</span>
                  {x.link && <Link href={x.link.href} className="inline-flex min-h-11 items-center font-semibold text-navy-800 hover:underline lg:min-h-7">{x.link.text} →</Link>}
                </dt>
                <dd className="text-xl font-semibold whitespace-nowrap tabular-nums">{x.value}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </div>
  )
}

function FlagRow({ flag: f }: { flag: Flag }) {
  const row = 'flex items-center gap-3 px-5 py-3.5'
  const text = (
    <>
      <CircleAlert className="size-5 shrink-0 self-start text-urgent" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{f.title}</span>
        <span className="block text-sm text-ink-muted">{f.body}</span>
      </span>
    </>
  )
  if (!f.href) return <div className={row}>{text}</div>
  return (
    <Link href={f.href} className={`${row} hover:bg-canvas focus-visible:-outline-offset-2`}>
      {text}
      <span className="hidden text-sm font-semibold whitespace-nowrap text-navy-800 sm:inline">{f.action}</span>
      <ChevronRight className="size-5 shrink-0 text-ink-muted" aria-hidden />
    </Link>
  )
}

function CampusLink({ id, range, current }: { id: string; range: Range; current: string | null }) {
  if (id === current) return <span className="inline-flex min-h-11 items-center font-semibold lg:min-h-7">{CAMPUS_LABELS[id]}</span>
  return <Link href={`/admin/insights?range=${range}&campus=${id}`} className="inline-flex min-h-11 items-center font-semibold text-navy-800 hover:underline lg:min-h-7">{CAMPUS_LABELS[id]}</Link>
}

function OverGoal({ hours }: { hours: number | null }) {
  return hours !== null && hours > FIRST_TOUCH_GOAL_H ? <Pill tone="bad">Over {FIRST_TOUCH_GOAL_H}h goal</Pill> : null
}

const campusCells = (s: Insights['scorecard'][number]): [string, string][] => [
  ['Members', s.members.toLocaleString()],
  ['Open needs', String(s.openNeeds)],
  ['First touch', fmtHours(s.firstTouch)],
  ['Closed in 72h', pct(s.closed72)],
  ['Check-in score', s.pulse === null ? '—' : String(s.pulse)],
  ['Get check-ins', pct(s.optedIn)],
]
