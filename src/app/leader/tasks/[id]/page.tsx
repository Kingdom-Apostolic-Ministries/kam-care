import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Lock, MessageCircle, Phone } from 'lucide-react'
import { CrisisLine } from '@/components/crisis-help'
import { cx } from '@/components/ui'
import { requireLeader } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { dueLabel, fmtShort, todayISO } from '@/lib/dates'
import { CHANNEL_LABELS } from '@/lib/types'
import { TaskOutcome } from '../../task-outcome'

export const metadata: Metadata = { title: 'Assignment' }

const card = 'rounded-2xl border border-[#e5e2dc] bg-white p-6'
const OUTCOME: Record<string, string> = { reached: 'reached', left_message: 'left a message', needs_pastor: 'asked for a pastor' }

/** One assignment. Shows the task and the leader's own log, never the member's file. */
export default async function LeaderTask({ params }: { params: Promise<{ id: string }> }) {
  const v = await requireLeader()
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id) || !v.teamIds.length) notFound()
  const supabase = await createClient()
  const today = todayISO()

  const { data: t } = await supabase
    .from('tasks')
    .select('id, person_id, title, subtitle, instructions, task_type, due_on, status, sensitive, outcome, created_at, person:people!tasks_person_id_fkey(display_name, phone), team:care_teams!tasks_assignee_team_id_fkey(name, kind)')
    .eq('id', id)
    .in('assignee_team_id', v.teamIds)
    .maybeSingle()
  if (!t) notFound()

  const open = t.status === 'scheduled' || t.status === 'due'
  const [{ data: log }, { data: others }] = await Promise.all([
    supabase.from('touches').select('id, channel, outcome, occurred_at').eq('task_id', id).eq('by_user', v.userId).order('occurred_at', { ascending: false }).limit(20),
    open
      ? supabase.from('tasks').select('id, title, due_on').eq('person_id', t.person_id).in('assignee_team_id', v.teamIds).in('status', ['scheduled', 'due']).neq('id', id).order('due_on')
      : Promise.resolve({ data: [] as { id: string; title: string; due_on: string }[] }),
  ])
  const person = t.person as { display_name: string; phone: string | null } | null
  const team = t.team as { name: string; kind: string } | null
  const name = person?.display_name ?? 'Member'

  return (
    <>
      <header className="gold-rule bg-navy-900 px-6 pt-6 pb-14 text-white">
        <Link href="/leader" className="-ml-2 inline-block rounded-lg px-2 py-2 text-[17px] text-white/85 hover:text-white">← My assignments</Link>
        <h1 className="mt-2 font-serif text-[2rem] leading-tight font-semibold">{open ? name : 'Finished'}</h1>
        <p className="mt-1 text-lg text-white/80">{t.title}{t.subtitle ? ` · ${t.subtitle}` : ''}</p>
      </header>
      <main className="-mt-8 space-y-5 rounded-t-3xl bg-canvas px-4 pt-6 lg:mx-auto lg:max-w-2xl">
        {!open ? (
          <section className={card} role="status">
            <p className="text-lg">This assignment is finished. Thank you for caring for them.</p>
            <Link href="/leader" className="mt-4 flex min-h-12 items-center justify-center rounded-xl bg-navy-800 text-lg font-semibold text-white hover:bg-navy-700">Back to my assignments</Link>
          </section>
        ) : (
          <>
            <section className={card}>
              {t.sensitive && (
                <p className="mb-4 flex items-center gap-2 rounded-lg bg-navy-100 px-4 py-3 text-[17px] text-navy-900">
                  <Lock className="size-5 shrink-0" aria-hidden /> Private. Please don’t share this with anyone.
                </p>
              )}
              <h2 className="text-lg font-semibold">What to do</h2>
              <p className="mt-1 text-lg whitespace-pre-line">{t.instructions ?? 'Check in and listen first. No other instructions were added.'}</p>
              <dl className="mt-4 space-y-1.5 text-[16px]">
                <div className="flex justify-between gap-4"><dt className="text-ink-muted">Due</dt><dd className={cx('text-right font-semibold', t.due_on < today && 'text-urgent')}>{fmtShort(t.due_on)} · {dueLabel(t.due_on, today)}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-ink-muted">Given to</dt><dd className="text-right">{team?.kind === 'team' ? team.name : 'You'}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-ink-muted">Assigned</dt><dd className="text-right">{fmtShort(t.created_at)}</dd></div>
              </dl>
              <div className="mt-5 grid grid-cols-2 gap-3">
                {person?.phone ? (
                  <>
                    <a href={`tel:${person.phone}`} className="flex items-center justify-center gap-2 rounded-xl bg-navy-800 py-3.5 text-lg font-semibold text-white hover:bg-navy-700"><Phone className="size-5" aria-hidden /> Call</a>
                    <a href={`sms:${person.phone}`} className="flex items-center justify-center gap-2 rounded-xl border border-navy-800 py-3.5 text-lg font-semibold text-navy-800 hover:bg-navy-50"><MessageCircle className="size-5" aria-hidden /> Text</a>
                  </>
                ) : (
                  <p className="col-span-2 text-[16px] text-ink-muted">No phone number on file. Ask the church office.</p>
                )}
              </div>
              {t.outcome === 'needs_pastor' && <p className="mt-4 rounded-lg bg-canvas px-4 py-3 text-[16px]">A pastor has been asked to step in. You can still log how it goes.</p>}
              <TaskOutcome taskId={t.id} taskType={t.task_type} name={name} handedOff={t.outcome === 'needs_pastor'} />
            </section>

            <section className={card}>
              <h2 className="text-lg font-semibold">What you’ve logged</h2>
              {log?.length ? (
                <ul className="mt-2 divide-y divide-line">
                  {log.map((l) => (
                    <li key={l.id} className="flex justify-between gap-4 py-2.5 text-[16px]">
                      <span>{CHANNEL_LABELS[l.channel]}{l.outcome ? `, ${OUTCOME[l.outcome]}` : ''}</span>
                      <span className="shrink-0 text-ink-muted">{fmtShort(l.occurred_at)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-1 text-[16px] text-ink-muted">Nothing yet for this assignment.</p>}
            </section>

            {!!others?.length && (
              <section className={card}>
                <h2 className="text-lg font-semibold">Also yours for {name}</h2>
                <ul className="mt-2 divide-y divide-line">
                  {others.map((o) => (
                    <li key={o.id}>
                      <Link href={`/leader/tasks/${o.id}`} className="flex min-h-12 items-center justify-between gap-4 py-2.5 text-[16px] hover:underline">
                        <span className="font-semibold">{o.title}</span><span className="shrink-0 text-ink-muted">{dueLabel(o.due_on, today)} →</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
        <CrisisLine />
      </main>
    </>
  )
}
