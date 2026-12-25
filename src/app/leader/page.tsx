import type { Metadata } from 'next'
import Link from 'next/link'
import clsx from 'clsx'
import { Lock, MessageCircle, Phone } from 'lucide-react'
import { CrisisCard } from '@/components/crisis-help'
import { requireLeader } from '@/lib/auth'
import { youthScope } from '@/lib/youth-access'
import { createClient } from '@/lib/supabase/server'
import { Logo } from '@/components/ui'
import { dueLabel, todayISO } from '@/lib/dates'
import { TaskOutcome } from './task-outcome'
import { NoticedForm } from './noticed-form'
import { Inbox } from '@/app/_inbox/inbox'

export const metadata: Metadata = { title: 'My tasks' }

function leaderTitle(title: string | null, displayName: string | null, first: string | null) {
  const last = displayName?.split(' ').at(-1)
  const word = title === 'Dcn.' ? 'Deacon' : title === 'Bro.' ? 'Brother' : title === 'Sis.' ? 'Sister' : title
  return word && last ? `${word} ${last}` : first ?? 'Welcome'
}

export default async function LeaderHome() {
  const v = await requireLeader()
  const supabase = await createClient()
  const today = todayISO()

  const [{ data: tasks }, { count: loggedToday }, youth] = await Promise.all([
    v.teamIds.length
      ? supabase
          .from('tasks')
          .select('id, title, subtitle, instructions, task_type, due_on, sensitive, outcome, person:people!tasks_person_id_fkey(display_name, phone)')
          .in('assignee_team_id', v.teamIds)
          .in('status', ['scheduled', 'due'])
          .order('due_on')
          .limit(50)
      : Promise.resolve({ data: [] as never[] }),
    supabase.from('touches').select('id', { count: 'exact', head: true }).eq('by_user', v.userId).gte('occurred_at', today + 'T00:00:00'),
    youthScope(v),
  ])
  const list = tasks ?? []

  return (
    <>
      <header className="gold-rule bg-navy-900 px-6 pt-10 pb-16 text-white">
        <div className="flex items-center gap-3">
          <Logo size={52} />
          <span className="text-lg text-white/85">KAM Care · Leader</span>
        </div>
        <h1 className="mt-5 font-serif text-[2rem] leading-tight font-semibold">
          {leaderTitle(v.title, v.displayName, v.firstName)}, you have {list.length} task{list.length === 1 ? '' : 's'}
        </h1>
        <p className="mt-1 text-lg text-white/80">
          {loggedToday ?? 0} logged today{v.campusName ? ` · ${v.campusName}` : ''}
        </p>
      </header>

      <main className="-mt-8 space-y-5 rounded-t-3xl bg-canvas px-4 pt-6">
        {v.personId && <Inbox personId={v.personId} firstName={v.firstName} />}
        {youth && (
          <Link href="/leader/youth" className="flex items-center justify-between rounded-2xl border border-[#e5e2dc] bg-white p-5 text-lg font-semibold hover:bg-canvas">
            Youth & young adults <span aria-hidden>→</span>
          </Link>
        )}
        {!list.length && (
          <p className="rounded-2xl border border-[#e5e2dc] bg-white p-6 text-[17px] text-ink-muted">
            No open tasks right now. New tasks will arrive here and by text.
          </p>
        )}
        {!!list.length && (
          <div className="space-y-5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-5 lg:space-y-0">
        {list.map((t) => {
          const person = t.person as { display_name: string; phone: string | null } | null
          const label = dueLabel(t.due_on, today)
          const isToday = t.due_on <= today
          return (
            <article key={t.id} className="rounded-2xl border border-[#e5e2dc] bg-white p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-semibold">{person?.display_name ?? 'Member'}</h2>
                  <p className="mt-0.5 text-lg text-ink-muted">{t.title}{t.subtitle ? ` · ${t.subtitle}` : ''}</p>
                </div>
                <span className={clsx('shrink-0 rounded-full px-3 py-1 text-[15px] font-semibold', isToday ? 'bg-urgent-bg text-urgent' : 'bg-[#e8ecf2] text-navy-900')}>
                  {label}
                </span>
              </div>
              {t.sensitive && (
                <p className="mt-4 flex items-center gap-2 rounded-lg bg-navy-100 px-4 py-3 text-[17px] text-navy-900">
                  <Lock className="size-5 shrink-0" aria-hidden /> Private. Please don’t share this with anyone.
                </p>
              )}
              {t.instructions && <p className="mt-4 text-lg">{t.instructions}</p>}
              {t.outcome === 'left_message' && <p className="mt-2 text-[15px] text-ink-muted">Last attempt: left a message.</p>}
              {t.outcome === 'needs_pastor' && <p className="mt-3 rounded-lg bg-canvas px-4 py-3 text-[16px]">A pastor has been asked to step in. You can still log how it goes.</p>}
              <div className="mt-5 grid grid-cols-2 gap-3">
                {person?.phone ? (
                  <>
                    <a href={`tel:${person.phone}`} className="flex items-center justify-center gap-2 rounded-xl bg-navy-800 py-3.5 text-lg font-semibold text-white hover:bg-navy-700"><Phone className="size-5" aria-hidden /> Call</a>
                    <a href={`sms:${person.phone}`} className="flex items-center justify-center gap-2 rounded-xl border border-navy-800 py-3.5 text-lg font-semibold text-navy-800 hover:bg-navy-50"><MessageCircle className="size-5" aria-hidden /> Text</a>
                  </>
                ) : (
                  <p className="col-span-2 text-[15px] text-ink-muted">No phone number on file. Ask the church office.</p>
                )}
              </div>
              <TaskOutcome taskId={t.id} taskType={t.task_type} name={person?.display_name ?? 'this member'} handedOff={t.outcome === 'needs_pastor'} />
            </article>
          )
        })}
          </div>
        )}
        <NoticedForm />
        <CrisisCard title="If someone isn’t safe">Call 911 if they are in danger now, and stay on the line with them if you can. For thoughts of suicide, call 988 together. Then tap “Needs a pastor”.</CrisisCard>
        <form action="/auth/signout" method="post" className="pt-2 text-center">
          <button className="min-h-11 rounded-full border border-line bg-white px-5 text-[15px] font-semibold text-ink-muted hover:text-ink">Sign out</button>
        </form>
      </main>
    </>
  )
}
