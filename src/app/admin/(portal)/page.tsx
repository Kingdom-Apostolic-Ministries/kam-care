import Link from 'next/link'
import type { Metadata } from 'next'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { dueLabel, fmtLong, fmtShort, todayISO } from '@/lib/dates'
import { Bar, Card, CardHeader, Empty, PageTitle, PastorsOnly, Pill, SensitivePill, Stat, UrgencyPill, buttonClass, cx } from '@/components/ui'
import {
  DONE_DAYS, MOMENT_TILES, applyFilter, loadGiving, loadKpis, loadMoments, loadOutcomes, loadPulse, loadQueue, loadSources, type QueueFilter,
} from '@/lib/data/queue'
import { CampusSelect, DoItButtons, OwnerSelect, QuerySelect, ReopenButton, RunOutreachButton, UnsnoozeButton } from './queue-client'

export const metadata: Metadata = { title: 'Care queue' }

const FILTERS: { key: QueueFilter; label: string }[] = [
  { key: 'all', label: 'All open' },
  { key: 'mine', label: 'Mine' },
  { key: 'sensitive', label: 'Sensitive' },
  { key: 'snoozed', label: 'Snoozed' },
  { key: 'done', label: 'Done' },
]

/** What needs a person first. Each opens the queue filtered to it. */
const ATTENTION: { key: QueueFilter; label: string; hint: string; bad?: boolean }[] = [
  { key: 'safety', label: 'Safety concerns', hint: 'Call today', bad: true },
  { key: 'pastor', label: 'Asked for a pastor', hint: 'A leader needs help', bad: true },
  { key: 'urgent', label: 'Urgent', hint: 'Due the same day', bad: true },
  { key: 'overdue', label: 'Overdue', hint: 'Past the due date' },
  { key: 'unassigned', label: 'No one assigned', hint: 'Pick a leader' },
]
const FILTER_KEYS: QueueFilter[] = [...FILTERS, ...ATTENTION].map((f) => f.key)

const PAGE_SIZES = [10, 25, 50, 100]
const DEFAULT_PAGE_SIZE = 25

type SearchParams = { campus?: string; filter?: string; team?: string; size?: string; page?: string; undo?: string; kept?: string }

export default async function CareQueuePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const viewer = await requireStaff()
  const sp = await searchParams
  const campus = sp.campus || null
  const filter = (FILTER_KEYS.includes(sp.filter as QueueFilter) ? sp.filter : 'all') as QueueFilter
  const sb = await createClient()

  const [{ data: campuses }, { data: teams }, queue, moments, pulse, sources, outcomes, giving] = await Promise.all([
    sb.from('campuses').select('id, name').order('sort'),
    sb.from('care_teams').select('id, name').eq('active', true).order('name'),
    loadQueue(sb, campus, viewer.teamIds),
    loadMoments(sb, campus),
    loadPulse(sb),
    loadSources(sb),
    loadOutcomes(sb),
    viewer.role === 'pastor' ? loadGiving(sb) : Promise.resolve(null),
  ])
  const kpis = await loadKpis(sb, queue.rows, campus)
  const team = teams?.some((t) => t.id === sp.team) ? sp.team! : ''
  const size = PAGE_SIZES.includes(Number(sp.size)) ? Number(sp.size) : DEFAULT_PAGE_SIZE
  const filtered = applyFilter(queue, filter, viewer.teamIds).filter((r) => !team || r.ownerTeamId === team)
  const pages = Math.max(1, Math.ceil(filtered.length / size))
  const page = Math.min(pages, Math.max(1, Number(sp.page) || 1))
  const rows = filtered.slice((page - 1) * size, page * size)
  const justDone = sp.undo ? queue.done.find((r) => r.caseId === sp.undo) : undefined
  const justKept = sp.kept ? queue.snoozed.find((r) => r.caseId === sp.kept) : undefined
  const campusName = campuses?.find((c) => c.id === campus)?.name

  const momentCount = (t: string) => moments.counts.get(t as never) ?? 0
  const lowest = pulse.filter((p) => p.score !== null).sort((a, b) => (a.score ?? 0) - (b.score ?? 0))[0]
  const query = (over: Partial<Record<'filter' | 'page', string>>) => {
    const q = new URLSearchParams({ ...(campus ? { campus } : {}), ...(filter !== 'all' ? { filter } : {}), ...(team ? { team } : {}), ...(size !== DEFAULT_PAGE_SIZE ? { size: String(size) } : {}) })
    for (const [k, v] of Object.entries(over)) { if (v) q.set(k, v); else q.delete(k) }
    if (q.get('filter') === 'all') q.delete('filter')
    if (q.get('page') === '1') q.delete('page')
    return `/admin${q.size ? `?${q}` : ''}`
  }
  const href = (f: QueueFilter) => query({ filter: f, page: '' })
  const today = todayISO()
  const isDone = filter === 'done'
  const isSnoozed = filter === 'snoozed'

  return (
    <div className="mx-auto max-w-[1280px]">
      <PageTitle
        eyebrow={`${fmtLong()} · ${campusName ?? 'All campuses'}`}
        title="Care queue"
        right={
          <>
            <CampusSelect value={campus ?? ''} campuses={campuses ?? []} />
            <div className="self-end"><RunOutreachButton /></div>
          </>
        }
      />

      <nav aria-label="Needs attention first" className="mb-4 flex flex-wrap gap-2 md:mb-6 md:grid md:grid-cols-3 md:gap-3 xl:grid-cols-5">
        {ATTENTION.map((a) => {
          const n = queue.counts[a.key]
          const on = filter === a.key
          return (
            <Link
              key={a.key}
              href={href(on ? 'all' : a.key)}
              aria-current={on ? 'true' : undefined}
              className={cx(
                // Phones get one short row: safety always, the rest only when someone is waiting.
                'min-h-11 items-center gap-2 rounded-xl border px-3 py-1.5 hover:border-navy-700 md:flex md:min-h-16 md:gap-3 md:p-3',
                n || on || a.key === 'safety' ? 'flex' : 'hidden',
                n && a.bad ? 'border-urgent/30 bg-urgent-bg' : 'border-line bg-white',
                on && 'ring-2 ring-navy-800',
              )}
            >
              <span className={cx('text-lg font-semibold tabular-nums md:min-w-8 md:text-center md:text-2xl', !n ? 'text-ink-muted' : a.bad ? 'text-urgent' : 'text-ink')}>{n}</span>
              <span>
                <span className="block text-sm leading-tight font-semibold">{a.label}</span>
                <span className="hidden text-xs text-ink-muted md:block">{n ? a.hint : 'None right now'}</span>
              </span>
            </Link>
          )
        })}
      </nav>

        <Card className="min-w-0">
          <CardHeader
            title={ATTENTION.find((a) => a.key === filter)?.label ?? (isDone ? 'Done' : isSnoozed ? 'Snoozed' : 'Who needs care')}
            subtitle={isDone ? `Completed in the last ${DONE_DAYS} days, newest first. Reopen puts one back in the queue.` : isSnoozed ? 'Snoozed, soonest back first' : 'Most urgent first, then whoever has waited longest'}
          />
          {justDone && (
            <div role="status" className="mx-5 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-navy-900 px-4 py-3 text-sm text-white">
              <span>Marked done: <span className="font-semibold">{justDone.name}</span> · {justDone.actionTitle}</span>
              <ReopenButton caseId={justDone.caseId} label="Undo" onDark />
            </div>
          )}
          {justKept && (
            <p role="status" className="mx-5 mb-4 rounded-lg bg-navy-900 px-4 py-3 text-sm text-white">
              Done for now: <span className="font-semibold">{justKept.name}</span>. Comes back {fmtShort(justKept.snoozedUntil)} for the next follow-up.
            </p>
          )}
          <div className="hidden flex-wrap gap-2 px-5 pb-3 md:flex">
            {FILTERS.map((f) => (
              <Link
                key={f.key}
                href={href(f.key)}
                className={cx(
                  'inline-flex min-h-11 items-center rounded-full border px-4 text-sm lg:min-h-8 lg:px-3',
                  filter === f.key ? 'border-ink bg-ink text-white' : 'border-line bg-white text-ink hover:bg-canvas',
                )}
              >
                {f.label} · {queue.counts[f.key]}
              </Link>
            ))}
          </div>
          <div className="grid grid-cols-2 items-center gap-x-3 gap-y-2 border-t border-line px-5 py-3 md:flex md:flex-wrap md:gap-x-5">
            <QuerySelect name="filter" label="Showing" className="flex md:hidden" value={filter === 'all' ? '' : filter} options={[...FILTERS, ...ATTENTION.filter((a) => a.key === filter)].map((f) => ({ value: f.key === 'all' ? '' : f.key, label: `${f.label} · ${queue.counts[f.key]}` }))} />
            <QuerySelect name="team" label="Assigned to" value={team} options={[{ value: '', label: 'Anyone' }, ...(teams ?? []).map((t) => ({ value: t.id, label: t.name }))]} />
            <QuerySelect name="size" label="Show" className="hidden md:flex" value={size === DEFAULT_PAGE_SIZE ? '' : String(size)} options={PAGE_SIZES.map((n) => ({ value: n === DEFAULT_PAGE_SIZE ? '' : String(n), label: `${n} per page` }))} />
            <span className="col-span-2 text-sm text-ink-muted md:ml-auto">
              {filtered.length === 0 ? 'Nothing to show' : `${(page - 1) * size + 1}–${Math.min(page * size, filtered.length)} of ${filtered.length}`}
            </span>
          </div>
          <ul className="divide-y divide-line border-t border-line">
            {rows.map((r) => (
              <li key={r.caseId} className={cx('grid gap-x-6 gap-y-4 px-5 py-5 lg:grid-cols-[minmax(0,1fr)_11rem_16.5rem]', r.safety && !isDone && 'border-l-4 border-l-urgent bg-urgent-bg/40')}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Link href={`/admin/members/${r.personId}`} className="text-[17px] font-semibold hover:underline">{r.name}</Link>
                    {r.campusName && <span className="text-sm text-ink-muted">{r.campusName}</span>}
                    {r.safety ? <Pill tone="bad">Safety concern</Pill> : <UrgencyPill urgency={r.urgency} />}
                    {r.needsPastor && <Pill tone="bad">Needs a pastor</Pill>}
                    {r.sensitive && <SensitivePill />}
                  </div>
                  <p className="mt-1.5 text-[15px]"><b>{r.actionTitle}</b>{r.actionDetail ? <span> · {r.actionDetail}</span> : null}</p>
                  <p className="mt-1 text-sm text-ink-muted">{r.why}</p>
                </div>
                <div>
                  {isDone
                    ? <p className="text-sm text-ink-muted">{teams?.find((t) => t.id === r.ownerTeamId)?.name ?? 'Unassigned'}</p>
                    : <OwnerSelect key={r.ownerTeamId ?? 'none'} caseId={r.caseId} value={r.ownerTeamId} teams={teams ?? []} />}
                  {!isDone && !isSnoozed && r.dueOn && (
                    <p className={cx('mt-1 text-sm', r.overdue ? 'font-semibold text-urgent' : 'text-ink-muted')}>{r.overdue ? dueLabel(r.dueOn, today) : `Due ${dueLabel(r.dueOn, today)}`}</p>
                  )}
                </div>
                {isDone ? (
                  <div className="flex flex-col items-start gap-2">
                    {r.closedAt && <span className="text-sm text-ink-muted">Completed {fmtShort(r.closedAt)}</span>}
                    <ReopenButton caseId={r.caseId} />
                  </div>
                ) : isSnoozed ? (
                  <div className="flex flex-col items-start gap-2">
                    {r.snoozedUntil && <span className="text-sm text-ink-muted">Back {fmtShort(r.snoozedUntil)}</span>}
                    <UnsnoozeButton caseId={r.caseId} />
                  </div>
                ) : (
                  <DoItButtons caseId={r.caseId} personId={r.personId} name={r.name} phone={r.phone} email={r.email} channel={r.channels[0] ?? 'call'} laterTasks={r.laterTasks} />
                )}
              </li>
            ))}
          </ul>
          {rows.length === 0 && (
            <Empty>{isDone ? `Nothing completed in the last ${DONE_DAYS} days.` : isSnoozed ? 'Nothing snoozed.' : 'No open care needs here. Thank you for caring well.'}</Empty>
          )}
          {pages > 1 && (
            <nav className="flex items-center justify-between border-t border-line px-5 py-3 text-sm" aria-label="Pages">
              <span className="text-ink-muted">Page {page} of {pages}</span>
              <span className="flex gap-2">
                {page > 1 && <Link className={buttonClass('secondary', 'sm')} href={query({ page: String(page - 1) })} scroll={false}>Previous</Link>}
                {page < pages && <Link className={buttonClass('secondary', 'sm')} href={query({ page: String(page + 1) })} scroll={false}>Next</Link>}
              </span>
            </nav>
          )}
        </Card>

      <h2 className="mt-10 mb-4 font-serif text-2xl font-semibold">This week at a glance</h2>
      {/* KPI row */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        <Stat label="Members needing care" value={kpis.membersNeedingCare} sub={`${kpis.newThisWeek} new in the last 7 days`} />
        <Stat label="Actions due today" value={kpis.dueToday} sub={`${kpis.urgentDue} urgent · ${kpis.routineDue} routine`} />
        <Stat
          label="Median time to first touch"
          value={kpis.medianFirstTouch === null ? '—' : `${kpis.medianFirstTouch.toFixed(1)}h`}
          sub="Goal: under 24h"
          tone={kpis.medianFirstTouch !== null && kpis.medianFirstTouch > 24 ? 'bad' : undefined}
        />
        <Stat
          label="Members opted in to check-ins"
          value={kpis.totalMembers ? `${Math.round((kpis.optedIn / kpis.totalMembers) * 100)}%` : '—'}
          sub={`${kpis.optedIn.toLocaleString()} of ${kpis.totalMembers.toLocaleString()} members`}
        />
        <Stat
          label="Life moments this week"
          value={moments.total}
          sub={`${momentCount('bereavement')} bereavements · ${momentCount('sickness')} sick · ${momentCount('birth')} births`}
        />
      </div>

      {/* Life moments */}
      <Card className="mt-6 grid gap-6 p-5 lg:grid-cols-[1fr_15rem]">
        <div>
          <h2 className="font-serif text-xl font-semibold">Life moments this week</h2>
          <p className="mt-0.5 mb-4 text-sm text-ink-muted">
            From the member portal, OneChurch profile dates, care requests and opted-in social. Each type comes with its own care playbook.
          </p>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {MOMENT_TILES.map((t) => (
              <div key={t.type} className={cx('rounded-lg p-3', t.tone)}>
                <div className="flex items-baseline justify-between">
                  <span className="text-sm font-semibold">{t.label}</span>
                  <span className="font-serif text-xl font-semibold">{momentCount(t.type)}</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">{t.summary}</p>
              </div>
            ))}
          </div>
        </div>
        <div>
          <h3 className="mb-2 text-[15px] font-semibold">Coming up in the next 7 days</h3>
          {moments.upcoming.length === 0 && <p className="text-sm text-ink-muted">Nothing on the calendar this week.</p>}
          <ul className="divide-y divide-line">
            {moments.upcoming.map((m) => (
              <li key={m.id} className="flex gap-3 py-2.5 text-sm">
                <span className="w-12 shrink-0 text-ink-muted">{fmtShort(m.date)}</span>
                <span>
                  <Link href={`/admin/members/${m.personId}`} className="font-semibold hover:underline">{m.name}</Link>
                  <span className="block text-xs leading-relaxed text-ink-muted">{m.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </Card>

      <div className="mt-6 grid items-start gap-6 md:grid-cols-2 xl:grid-cols-3">
          <Card className="p-5">
            <h2 className="font-serif text-lg font-semibold">Care pulse by campus</h2>
            <p className="mb-4 text-xs text-ink-muted">Average weekly check-in score, 0–100</p>
            <ul className="space-y-3">
              {pulse.map((p) => (
                <li key={p.id}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span>{p.name}</span>
                    <span className="text-ink-muted">
                      {p.score ?? '—'}
                      {p.delta !== null && <span className="ml-1">{p.delta > 0 ? `+${p.delta}` : p.delta === 0 ? '±0' : `−${-p.delta}`}</span>}
                    </span>
                  </div>
                  <Bar value={p.score ?? 0} tone={lowest && p.id === lowest.id && pulse.length > 1 ? 'gold' : 'navy'} />
                </li>
              ))}
            </ul>
            {lowest && lowest.score !== null && (
              <p className="mt-4 rounded-lg bg-gold-100 p-3 text-xs leading-relaxed text-ink">
                <b>Insight:</b> {lowest.name} has the lowest check-in pulse ({lowest.score})
                {lowest.delta !== null && lowest.delta < 0 ? `, down ${-lowest.delta} pts in 3 weeks` : ''}. Consider extra outreach there this week.
              </p>
            )}
          </Card>

          {giving && (
            <Card className="p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-serif text-lg font-semibold">Giving insights</h2>
                <PastorsOnly />
              </div>
              <ul className="divide-y divide-line text-sm">
                {[
                  [giving.firstTime, 'First-time givers this month', 'Thank-you text from the campus pastor within 48h'],
                  [giving.stopped, 'Recurring gifts stopped', 'Care call; listen for job loss or hardship'],
                  [giving.up, 'Giving up 25% or more', 'Personal thank-you; invite to serve or lead'],
                  [giving.newRecurring, 'New recurring givers', 'Welcome note and ministry update'],
                  [giving.quiet, 'Long-time givers gone quiet', 'Flag with attendance; pastoral check-in'],
                ].map(([n, title, hint]) => (
                  <li key={title as string} className="flex gap-3 py-2.5">
                    <span className="w-8 shrink-0 font-serif text-xl font-semibold">{n}</span>
                    <span>
                      <span className="font-semibold">{title}</span>
                      <span className="block text-xs text-ink-muted">{hint}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 rounded-lg bg-canvas p-3 text-xs text-ink-muted">
                Care teams see the signal, never the amount. A lapse prompts a care call, never a giving ask.
              </p>
            </Card>
          )}

          <Card className="p-5">
            <h2 className="mb-3 font-serif text-lg font-semibold">Signal sources</h2>
            <ul className="space-y-3 text-sm">
              {[
                ['OneChurch attendance', 'Check-ins, streams, groups', sources.attendance ? 'Synced' : 'Waiting'],
                ['Giving patterns', 'Firsts, lapses, increases · pastors only', sources.giving ? 'Synced' : 'Waiting'],
                ['Profile dates', 'Birthdays, anniversaries, work milestones', sources.profiles ? 'Synced' : 'Waiting'],
                ['Weekly member check-ins', 'Member portal + text reply', `${sources.checkinsOptedIn.toLocaleString()} opted in`],
                ['Prayer & care requests', 'Portal, cards, text line', sources.requestsLive ? 'Live' : 'Ready'],
                ['KAM social pages', 'Comments & DMs to KAM', 'Not connected'],
                ['Member-connected social', 'Public posts, opt-in only', `${sources.socialConnected.toLocaleString()} connected`],
              ].map(([title, sub, status]) => (
                <li key={title} className="flex items-start justify-between gap-2">
                  <span>
                    <span className="font-semibold">{title}</span>
                    <span className="block text-xs text-ink-muted">{sub}</span>
                  </span>
                  <Pill tone={status === 'Waiting' || status === 'Not connected' ? 'neutral' : 'ok'} className="shrink-0">{status}</Pill>
                </li>
              ))}
            </ul>
          </Card>

          <div className="grid grid-cols-2 gap-4 rounded-xl bg-navy-900 p-5 text-white">
            {[
              [outcomes.touchesThisMonth, 'Care touches this month'],
              [outcomes.closedWithin72 === null ? '—' : `${outcomes.closedWithin72}%`, 'Closed the loop in 72h'],
              [outcomes.lapsedReturned, 'Lapsed members returned'],
              [outcomes.rating ?? '—', 'Member rating of care'],
            ].map(([n, label]) => (
              <div key={label}>
                <p className="font-serif text-2xl font-semibold">{n}</p>
                <p className="text-xs text-white/75">{label}</p>
              </div>
            ))}
          </div>
      </div>
    </div>
  )
}
