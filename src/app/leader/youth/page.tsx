import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireLeader } from '@/lib/auth'
import { youthScope } from '@/lib/youth-access'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadYouth } from '@/lib/data/youth'
import { pct } from '@/lib/data/insights'
import { fmtShort } from '@/lib/dates'
import { CAMPUS_LABELS } from '@/lib/types'

export const metadata: Metadata = { title: 'Youth & young adults' }

const card = 'rounded-2xl border border-[#e5e2dc] bg-white p-5'

/** For youth ministry leaders: their own campus's young people, with no case details or needs. */
export default async function LeaderYouth() {
  const v = await requireLeader()
  const scope = await youthScope(v)
  if (!scope) redirect('/leader')
  const d = await loadYouth(createAdminClient(), '90', scope, true)
  const where = scope.campusIds ? scope.campusIds.map((c) => CAMPUS_LABELS[c]).join(' and ') : 'All campuses'

  return (
    <>
      <header className="gold-rule bg-navy-900 px-6 pt-8 pb-14 text-white">
        <Link href="/leader" className="text-[15px] text-white/80 hover:underline">← My assignments</Link>
        <h1 className="mt-3 font-serif text-[2rem] leading-tight font-semibold">Youth & young adults</h1>
        <p className="mt-1 text-lg text-white/80">{where}</p>
      </header>
      <main className="-mt-8 space-y-5 rounded-t-3xl bg-canvas px-4 pt-6">
        <div className="grid grid-cols-2 gap-3">
          {d.groups.slice(0, 2).map((g) => (
            <section key={g.label} className={card}>
              <h2 className="font-semibold">{g.label}<span className="block text-sm font-normal text-ink-muted">Ages {g.ages}</span></h2>
              <p className="mt-2 font-serif text-3xl font-semibold">{g.people}</p>
              <dl className="mt-3 space-y-1.5 text-sm">
                <div className="flex justify-between gap-2"><dt className="text-ink-muted">Came in last 4 weeks</dt><dd className="font-semibold">{pct(g.attended)}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-ink-muted">Contacted in 90 days</dt><dd className="font-semibold">{pct(g.reached)}</dd></div>
              </dl>
            </section>
          ))}
        </div>

        <div className="space-y-5 lg:grid lg:grid-cols-[1fr_20rem] lg:items-start lg:gap-5 lg:space-y-0">
        <section className={card}>
          <h2 className="font-serif text-xl font-semibold">Reach out to</h2>
          <p className="mt-1 text-[15px] text-ink-muted">A hard check-in, or stopped coming in the last 12 weeks. For anyone under 18, contact a parent first.</p>
          {d.followUps.length === 0 && <p className="mt-4 text-[17px]">No one right now.</p>}
          <ul className="mt-3 divide-y divide-line">
            {d.followUps.map((p) => (
              <li key={p.id} className="py-3.5">
                <p className="text-lg font-semibold">{p.name}<span className="font-normal text-ink-muted"> · {p.age}</span></p>
                <p className="text-[15px] text-high">{p.reasons.join(' · ')}</p>
                {p.parents && <p className="text-[15px]">{p.parents.length ? `Parent: ${p.parents.join(' or ')}` : 'No parent on file. Ask the church office.'}</p>}
                <p className="text-sm text-ink-muted">{p.lastTouch ? `Last contact ${fmtShort(p.lastTouch)}` : 'No contact logged'}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className={card}>
          <h2 className="font-serif text-xl font-semibold">Birthdays, next 30 days</h2>
          {d.birthdays.length === 0 && <p className="mt-3 text-[17px]">None coming up.</p>}
          <ul className="mt-2 divide-y divide-line">
            {d.birthdays.map((b) => (
              <li key={b.id} className="flex justify-between gap-3 py-3">
                <span className="font-semibold">{b.name}{b.moves && <span className="block text-sm font-normal text-high">{b.moves}</span>}</span>
                <span className="text-right text-ink-muted">{fmtShort(b.date)}<span className="block text-sm">turns {b.turning}</span></span>
              </li>
            ))}
          </ul>
        </section>
        </div>

        {d.noBirthYear > 0 && <p className="px-1 text-sm text-ink-muted">{d.noBirthYear.toLocaleString()} members here have no birth year on file, so some young people may be missing. The church office can add it in OneChurch.</p>}
        <p className="px-1 text-sm text-ink-muted">Keep these names within the youth ministry. If someone may be unsafe, call a pastor right away.</p>
      </main>
    </>
  )
}
