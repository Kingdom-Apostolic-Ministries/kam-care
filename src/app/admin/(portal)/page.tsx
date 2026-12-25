import Link from 'next/link'
import type { Metadata } from 'next'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { textingOn } from '@/lib/texting'
import { dueLabel, fmtLong, fmtShort, todayISO } from '@/lib/dates'
import { Card, CardHeader, Empty, PageTitle, Pill, SensitivePill, UrgencyPill, buttonClass, cx, linkButtonClass } from '@/components/ui'
import { DONE_DAYS, applyFilter, loadQueue, type QueueFilter } from '@/lib/data/queue'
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

  const [{ data: campuses }, { data: teams }, queue, texting] = await Promise.all([
    sb.from('campuses').select('id, name').order('sort'),
    sb.from('care_teams').select('id, name').eq('active', true).order('name'),
    loadQueue(sb, campus, viewer.teamIds),
    textingOn(),
  ])
  const team = teams?.some((t) => t.id === sp.team) ? sp.team! : ''
  const size = PAGE_SIZES.includes(Number(sp.size)) ? Number(sp.size) : DEFAULT_PAGE_SIZE
  const filtered = applyFilter(queue, filter, viewer.teamIds).filter((r) => !team || r.ownerTeamId === team)
  const pages = Math.max(1, Math.ceil(filtered.length / size))
  const page = Math.min(pages, Math.max(1, Number(sp.page) || 1))
  const rows = filtered.slice((page - 1) * size, page * size)
  const justDone = sp.undo ? queue.done.find((r) => r.caseId === sp.undo) : undefined
  const justKept = sp.kept ? queue.snoozed.find((r) => r.caseId === sp.kept) : undefined
  const campusName = campuses?.find((c) => c.id === campus)?.name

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
                  filter === f.key ? 'border-navy-800 bg-navy-800 text-white' : 'border-line bg-white text-ink hover:bg-canvas',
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
                    <Link href={`/admin/members/${r.personId}`} className="text-lg font-semibold hover:underline">{r.name}</Link>
                    {r.campusName && <span className="text-sm text-ink-muted">{r.campusName}</span>}
                    {r.safety ? <Pill tone="bad">Safety concern</Pill> : <UrgencyPill urgency={r.urgency} />}
                    {r.needsPastor && <Pill tone="bad">Needs a pastor</Pill>}
                    {r.sensitive && <SensitivePill />}
                  </div>
                  <p className="mt-1.5 text-base"><b>{r.actionTitle}</b>{r.actionDetail ? <span> · {r.actionDetail}</span> : null}</p>
                  <p className="mt-1 text-sm text-ink-muted">{r.why}</p>
                </div>
                <div>
                  {isDone
                    ? <p className="text-sm text-ink-muted">{teams?.find((t) => t.id === r.ownerTeamId)?.name ?? 'Unassigned'}</p>
                    : <OwnerSelect key={r.ownerTeamId ?? 'none'} caseId={r.caseId} value={r.ownerTeamId} teams={teams ?? []} />}
                  {!isDone && !isSnoozed && r.dueOn && (
                    <p className={cx('mt-1 text-sm', r.overdue ? 'font-semibold text-urgent' : 'text-ink-muted')}>{r.overdue ? dueLabel(r.dueOn, today) : `Due ${dueLabel(r.dueOn, today).replace(/^To/, 'to')}`}</p>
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
                  <DoItButtons caseId={r.caseId} personId={r.personId} name={r.name} phone={r.phone} email={r.email} channels={r.channels} laterTasks={r.laterTasks} texting={texting} />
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

      <p className="mt-4 text-sm">
        <Link href={`/admin/insights/week${campus ? `?campus=${campus}` : ''}`} className={cx(linkButtonClass(), 'ml-0')}>See this week’s numbers, life moments and check-in scores</Link>
      </p>
    </div>
  )
}
