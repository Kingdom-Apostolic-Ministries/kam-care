import type { Metadata } from 'next'
import Link from 'next/link'
import { AssignmentList } from '@/components/assignment-list'
import { CrisisCard } from '@/components/crisis-help'
import { textingOn } from '@/lib/texting'
import { requireLeader } from '@/lib/auth'
import { youthScope } from '@/lib/youth-access'
import { createClient } from '@/lib/supabase/server'
import { Logo } from '@/components/ui'
import { todayISO } from '@/lib/dates'
import { NoticedForm } from './noticed-form'
import { Inbox } from '@/app/_inbox/inbox'

export const metadata: Metadata = { title: 'My assignments' }

function leaderTitle(title: string | null, displayName: string | null, first: string | null) {
  const last = displayName?.split(' ').at(-1)
  const word = title === 'Dcn.' ? 'Deacon' : title === 'Bro.' ? 'Brother' : title === 'Sis.' ? 'Sister' : title
  return word && last ? `${word} ${last}` : first ?? 'Welcome'
}

export default async function LeaderHome() {
  const v = await requireLeader()
  const supabase = await createClient()
  const today = todayISO()

  const [{ data: tasks, count: openCount }, { count: loggedToday }, youth] = await Promise.all([
    v.teamIds.length
      ? supabase
          .from('tasks')
          .select('id, title, subtitle, due_on, sensitive, outcome, person:people!tasks_person_id_fkey(display_name)', { count: 'exact' })
          .in('assignee_team_id', v.teamIds)
          .in('status', ['scheduled', 'due'])
          .order('due_on')
          .limit(200)
      : Promise.resolve({ data: [] as never[], count: 0 }),
    supabase.from('touches').select('id', { count: 'exact', head: true }).eq('by_user', v.userId).gte('occurred_at', today + 'T00:00:00'),
    youthScope(v),
  ])
  const list = tasks ?? []
  const total = openCount ?? list.length

  return (
    <>
      <header className="gold-rule bg-navy-900 px-6 pt-10 pb-16 text-white">
        <div className="flex items-center gap-3">
          <Logo size={52} />
          <span className="text-lg text-white/85">KAM Care · Leader</span>
        </div>
        <h1 className="mt-5 font-serif text-3xl leading-tight font-semibold">
          {leaderTitle(v.title, v.displayName, v.firstName)}, you have {total} assignment{total === 1 ? '' : 's'}
        </h1>
        <p className="mt-1 text-lg text-white/80">
          {loggedToday ?? 0} logged today{v.campusName ? ` · ${v.campusName}` : ''}
        </p>
      </header>

      <main className="-mt-8 space-y-5 rounded-t-xl bg-canvas px-4 pt-6">
        {v.personId && <Inbox personId={v.personId} firstName={v.firstName} />}
        {youth && (
          <Link href="/leader/youth" className="flex items-center justify-between rounded-xl border border-line bg-white p-5 text-lg font-semibold hover:bg-canvas">
            Youth & young adults <span aria-hidden>→</span>
          </Link>
        )}
        {!list.length && (
          <p className="rounded-xl border border-line bg-white p-6 text-lg text-ink-muted">
            No open assignments right now. New ones will arrive here and by {(await textingOn()) ? 'text' : 'email'}.
          </p>
        )}
        {!!list.length && (
          <AssignmentList
            today={today}
            items={list.map((t) => ({
              id: t.id, href: `/leader/tasks/${t.id}`, name: (t.person as { display_name: string } | null)?.display_name ?? 'Member',
              title: t.title, subtitle: t.subtitle, dueOn: t.due_on, sensitive: t.sensitive, outcome: t.outcome,
            }))}
          />
        )}
        <NoticedForm />
        <CrisisCard title="If someone isn’t safe">Call 911 if they are in danger now, and stay on the line with them if you can. For thoughts of suicide, call 988 together. Then open the assignment and tap “Needs a pastor”.</CrisisCard>
        <form action="/auth/signout" method="post" className="pt-2 text-center">
          <button className="min-h-11 rounded-full border border-line bg-white px-5 text-base font-semibold text-ink-muted hover:text-ink">Sign out</button>
        </form>
      </main>
    </>
  )
}
