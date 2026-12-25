import type { Metadata } from 'next'
import Link from 'next/link'
import { requireStaff } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadAccountability } from '@/lib/data/accountability'
import { FIRST_TOUCH_GOAL_H, fmtHours, parseRange, pct } from '@/lib/data/insights'
import { loadYouth } from '@/lib/data/youth'
import { fmtShort } from '@/lib/dates'
import { CAMPUS_LABELS } from '@/lib/types'
import { Bar, Card, CardHeader, cx, Pill } from '@/components/ui'
import { InsightsHeader } from '../header'
import { LeaderTable } from '../leader-table'

export const metadata: Metadata = { title: 'Youth & young adults' }

const SHOWN = 12

export default async function YouthPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  await requireStaff()
  const range = parseRange((await searchParams).range)
  const admin = createAdminClient()
  const [d, accountability] = await Promise.all([loadYouth(admin, range, { campusIds: null }), loadAccountability(admin, range)])
  const leaders = accountability.leaders.filter((l) => l.servesYouth)
  const maxNeed = Math.max(1, ...d.needs.map(([, n]) => n))

  return (
    <div className="mx-auto max-w-6xl">
      <InsightsHeader tab="youth" range={range} subtitle="How our young people are doing, and who is caring for them" />

      {d.noBirthYear > 0 && (
        <p className="mb-6 rounded-lg bg-high-bg px-4 py-3 text-sm text-high" role="status">
          <strong>{d.noBirthYear.toLocaleString()} of {d.total.toLocaleString()} members have no birth year on file,</strong> so any young people among them are missing here. Add birth years in OneChurch to include them.
        </p>
      )}

      <Card className="overflow-hidden">
        <CardHeader title="Care by age group" />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-canvas text-left text-xs tracking-wider text-ink-muted uppercase">
              <tr>{['Group', 'People', 'Came in last 4 weeks', 'Reached', 'Check-ins on', 'Pulse', 'Open needs', 'First touch', 'Closed 72h'].map((h) => <th key={h} scope="col" className="px-4 py-3 font-medium first:pl-5">{h}</th>)}</tr>
            </thead>
            <tbody>
              {d.groups.map((g) => (
                <tr key={g.label} className="border-t border-line">
                  <th scope="row" className="px-5 py-3.5 text-left font-semibold">{g.label}<span className="block text-xs font-normal text-ink-muted">{g.ages}</span></th>
                  <td className="px-4 tabular-nums">{g.people.toLocaleString()}</td>
                  <td className="px-4 tabular-nums">{pct(g.attended)}</td>
                  <td className="px-4 tabular-nums">{pct(g.reached)}</td>
                  <td className="px-4 tabular-nums">{pct(g.optedIn)}</td>
                  <td className="px-4 tabular-nums">{g.pulse ?? '—'}</td>
                  <td className="px-4 tabular-nums">{g.openNeeds}</td>
                  <td className={cx('px-4 tabular-nums', g.firstTouch !== null && g.firstTouch > FIRST_TOUCH_GOAL_H && 'font-semibold text-urgent')}>{fmtHours(g.firstTouch)}</td>
                  <td className="px-4 tabular-nums">{pct(g.closed72)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="mt-6 overflow-hidden">
        <CardHeader title="Youth ministry team" subtitle="Follow-through on the tasks given to them" right={<span className="flex gap-4 text-sm text-navy-800 [&>a]:inline-flex [&>a]:min-h-11 [&>a]:items-center lg:[&>a]:min-h-6"><Link href="/leader/youth" className="hover:underline">Youth leader view</Link><Link href="/admin/teams" className="hover:underline">Manage care teams</Link></span>} />
        {leaders.length ? <LeaderTable rows={leaders} range={range} /> : (
          <p className="px-5 pb-5 text-sm text-ink-muted">
            No youth leaders yet. On Care teams, edit a leader or team and tick “Youth ministry”. They show up here and get their own youth page.
          </p>
        )}
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card className="self-start pb-2">
          <CardHeader title="Needs a follow-up" subtitle={d.followUps.length > SHOWN ? `First ${SHOWN} of ${d.followUps.length}` : 'A hard check-in, or stopped coming in the last 12 weeks'} />
          {d.followUps.length === 0 && <p className="px-5 pb-4 text-sm text-ink-muted">No one right now.</p>}
          <ul>
            {d.followUps.slice(0, SHOWN).map((p) => (
              <li key={p.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-line px-5 py-3 text-sm">
                <span>
                  <Link href={`/admin/members/${p.id}`} className="font-semibold hover:underline">{p.name}</Link>
                  <span className="text-ink-muted"> · {p.age}{p.campusId && ` · ${CAMPUS_LABELS[p.campusId]}`}</span>
                  {p.parents && <span className="block text-xs text-ink-muted">{p.parents.length ? `Go through ${p.parents.join(' or ')}` : 'No parent on file'}</span>}
                  {p.sensitive && <span className="block text-xs font-semibold text-urgent">Open sensitive matter. Check with a pastor before contacting anyone.</span>}
                </span>
                <span className="text-right">
                  {p.reasons.map((r) => <Pill key={r} tone="warn" className="ml-1">{r}</Pill>)}
                  <span className="mt-1 block text-xs text-ink-muted">{p.lastTouch ? `Last contact ${fmtShort(p.lastTouch)}` : 'No contact logged'}</span>
                </span>
              </li>
            ))}
          </ul>
        </Card>

        <div className="space-y-6">
          <Card className="pb-5">
            <CardHeader title="What they need" subtitle="Needs flagged, both groups" />
            {d.needs.length === 0 && <p className="px-5 text-sm text-ink-muted">No needs flagged in this period.</p>}
            <ul className="space-y-3 px-5">
              {d.needs.map(([label, n]) => (
                <li key={label}>
                  <div className="flex justify-between text-sm"><span>{label}</span><span className="font-semibold tabular-nums">{n}</span></div>
                  <Bar value={n} max={maxNeed} className="mt-1" />
                </li>
              ))}
            </ul>
          </Card>
          <Card className="pb-2">
            <CardHeader title="Birthdays" subtitle="Next 30 days" />
            {d.birthdays.length === 0 && <p className="px-5 pb-4 text-sm text-ink-muted">None coming up.</p>}
            <ul>
              {d.birthdays.map((b) => (
                <li key={b.id} className="flex justify-between gap-3 border-t border-line px-5 py-2.5 text-sm">
                  <span>
                    <Link href={`/admin/members/${b.id}`} className="font-semibold hover:underline">{b.name}</Link>
                    {b.moves && <span className="block text-xs text-high">{b.moves}</span>}
                  </span>
                  <span className="text-right text-ink-muted">{fmtShort(b.date)}<span className="block text-xs">turns {b.turning}</span></span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  )
}
