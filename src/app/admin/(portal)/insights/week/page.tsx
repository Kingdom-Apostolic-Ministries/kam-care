import Link from 'next/link'
import type { Metadata } from 'next'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { fmtShort } from '@/lib/dates'
import { Bar, Card, PastorsOnly, Pill, Stat, cx } from '@/components/ui'
import { parseRange } from '@/lib/data/insights'
import { MOMENT_TILES, loadGiving, loadKpis, loadMoments, loadOutcomes, loadPulse, loadQueue, loadSources } from '@/lib/data/queue'
import { CampusSelect } from '../../queue-client'
import { InsightsHeader } from '../header'

export const metadata: Metadata = { title: 'This week' }

/** The week's numbers. They live here so the care queue is only the people who need care. */
export default async function ThisWeekPage({ searchParams }: { searchParams: Promise<{ campus?: string; range?: string }> }) {
  const viewer = await requireStaff()
  const sp = await searchParams
  const campus = sp.campus || null
  const sb = await createClient()

  const [{ data: campuses }, queue, moments, pulse, sources, outcomes, giving] = await Promise.all([
    sb.from('campuses').select('id, name').order('sort'),
    loadQueue(sb, campus, viewer.teamIds),
    loadMoments(sb, campus),
    loadPulse(sb),
    loadSources(sb),
    loadOutcomes(sb),
    viewer.role === 'pastor' ? loadGiving(sb) : Promise.resolve(null),
  ])
  const kpis = await loadKpis(sb, queue.rows, campus)
  const momentCount = (t: string) => moments.counts.get(t as never) ?? 0
  const lowest = pulse.filter((p) => p.score !== null).sort((a, b) => (a.score ?? 0) - (b.score ?? 0))[0]
  const active = MOMENT_TILES.map((t) => ({ label: t.label, summary: t.summary, count: momentCount(t.type) })).filter((t) => t.count > 0)
  const other = moments.total - active.reduce((n, t) => n + t.count, 0)
  if (other > 0) active.push({ label: 'Other moments', summary: 'New homes, job changes and anything else shared', count: other })

  return (
    <div className="mx-auto max-w-6xl">
      <InsightsHeader tab="week" range={parseRange(sp.range)} subtitle="This week at a glance" right={<CampusSelect value={campus ?? ''} campuses={campuses ?? []} range={parseRange(sp.range)} />} campus={campus} />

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
      <Card className="mt-6 grid gap-6 p-5 lg:grid-cols-2 lg:gap-10">
        <div>
          <h2 className="text-lg font-semibold">Life moments this week</h2>
          <p className="mt-0.5 mb-4 text-sm text-ink-muted">
            From the member portal, OneChurch profile dates, care requests and opted-in social. Each type comes with its own care playbook.
          </p>
          {active.length === 0 ? <p className="text-sm text-ink-muted">No life moments yet this week.</p> : (
            <ul className="divide-y divide-line">
              {active.map((t) => (
                <li key={t.label} className="flex gap-3 py-2.5">
                  <span className="w-8 shrink-0 text-xl font-semibold tabular-nums">{t.count}</span>
                  <span>
                    <span className="block text-sm font-semibold">{t.label}</span>
                    <span className="block text-sm text-ink-muted">{t.summary}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3 className="mb-2 text-base font-semibold">Coming up in the next 7 days</h3>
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

      <div className={cx('mt-6 grid grid-cols-1 items-start gap-6 md:grid-cols-2', giving && 'xl:grid-cols-3')}>
          <Card className="p-5">
            <h2 className="text-lg font-semibold">Care pulse by campus</h2>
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
                <h2 className="text-lg font-semibold">Giving insights</h2>
                <PastorsOnly />
              </div>
              <ul className="divide-y divide-line text-sm">
                {[
                  [giving.firstTime, 'First-time givers this month', 'Thank-you text from the membership pastor within 48h'],
                  [giving.stopped, 'Recurring gifts stopped', 'Care call; listen for job loss or hardship'],
                  [giving.up, 'Giving up 25% or more', 'Personal thank-you; invite to serve or lead'],
                  [giving.newRecurring, 'New recurring givers', 'Welcome note and ministry update'],
                  [giving.quiet, 'Long-time givers gone quiet', 'Flag with attendance; pastoral check-in'],
                ].map(([n, title, hint]) => (
                  <li key={title as string} className="flex gap-3 py-2.5">
                    <span className="w-8 shrink-0 text-xl font-semibold">{n}</span>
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
            <h2 className="mb-3 text-lg font-semibold">Signal sources</h2>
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
      </div>

      <div className="mt-6 grid grid-cols-2 gap-4 rounded-xl bg-navy-900 p-5 text-white lg:grid-cols-4">
        {[
          [outcomes.touchesThisMonth, 'Care touches this month'],
          [outcomes.closedWithin72 === null ? '—' : `${outcomes.closedWithin72}%`, 'Closed the loop in 72h'],
          [outcomes.lapsedReturned, 'Lapsed members returned'],
          [outcomes.rating ?? '—', 'Member rating of care'],
        ].map(([n, label]) => (
          <div key={label}>
            <p className="text-2xl font-semibold">{n}</p>
            <p className="text-xs text-white/75">{label}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
