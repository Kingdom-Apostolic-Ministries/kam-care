import type { Metadata } from 'next'
import Link from 'next/link'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { levelTwoTasks } from '@/lib/care/membership-pastor'
import { teamRecipients } from '@/lib/care/recipients'
import { loadTaskDetails } from '@/lib/data/accountability'
import { dueLabel, todayISO } from '@/lib/dates'
import { Card, CardHeader, cx, Empty, linkButtonClass, Pill } from '@/components/ui'
import { ReassignLate } from './reassign'

export const metadata: Metadata = { title: 'Late tasks' }

/** Level 2: what each membership pastor's daily email lists, with a way to give each task to someone else. */
export default async function LateTasksPage() {
  await requireStaff()
  const today = todayISO()
  const sb = await createClient()
  const admin = createAdminClient()
  const [late, { data: teams, error }, { data: pastors, error: pastorError }] = await Promise.all([
    levelTwoTasks(admin),
    sb.from('care_teams').select('id, name').eq('active', true).order('name'),
    admin.from('membership_pastors').select('campus_id, campus:campuses(name, sort), person:people(display_name)').eq('active', true),
  ])
  if (error) throw error
  if (pastorError) throw pastorError
  const people = await teamRecipients(admin, teams.map((t) => t.id))
  const choices = teams.map((t) => ({ ...t, empty: !people.get(t.id)?.some((r) => r.email) }))
  // Names come through the viewer's own access, so staff don't see pastors-only tasks.
  const details = new Map((await loadTaskDetails(sb, late.map((t) => t.id))).map((t) => [t.id, t]))
  const hidden = late.length - details.size

  return (
    <div className="mx-auto max-w-4xl">
      <Link href="/admin/teams" className={linkButtonClass()}>← Care teams</Link>
      <header className="mt-3 mb-6">
        <h1 className="font-serif text-3xl font-semibold tracking-tight">Late tasks</h1>
        <p className="mt-1 text-base text-ink-muted">Tasks 3 or more days late, or with nobody to remind. Each stays with its leader until someone reassigns it.</p>
      </header>
      {hidden > 0 && <p className="mb-5 rounded-lg bg-navy-100 px-4 py-3 text-base text-navy-900">{hidden} of {late.length} {hidden === 1 ? 'isn’t' : 'aren’t'} listed because only pastors can see {hidden === 1 ? 'it' : 'them'}.</p>}
      {!pastors.length && <Card><Empty>No campus has level 2 turned on. A pastor can turn it on under Care teams.</Empty></Card>}
      <div className="space-y-6">
        {[...pastors].sort((a, b) => (a.campus?.sort ?? 0) - (b.campus?.sort ?? 0)).map((p) => {
          const mine = late.filter((t) => t.campusId === p.campus_id && details.has(t.id))
          return (
            <Card key={p.campus_id} className="pb-2">
              <CardHeader title={p.campus?.name ?? p.campus_id} right={<p className="text-sm text-ink-muted">{p.person?.display_name ?? 'Pastoral office'}</p>} />
              {!mine.length && <Empty>Nothing late. That’s good news.</Empty>}
              <ul>
                {mine.map((t) => {
                  const d = details.get(t.id)!
                  const name = (d.person as { display_name: string } | null)?.display_name ?? 'Member'
                  return (
                    <li key={t.id} className="border-t border-line px-5 py-4">
                      <div className="flex items-start justify-between gap-4">
                        <span>
                          <span className="flex flex-wrap items-center gap-2"><Link href={`/admin/members/${d.person_id}`} className="text-lg font-semibold hover:underline">{name}</Link>{t.urgent && <Pill tone="bad">Urgent</Pill>}</span>
                          <span className="block text-sm text-ink-muted">{t.title} · {!t.teamName ? 'Nobody assigned' : t.nobody ? `${t.teamName} (nobody to remind)` : t.teamName}</span>
                        </span>
                        <span className={cx('shrink-0 text-right text-sm', t.due_on < today ? 'font-semibold text-urgent' : 'text-ink-muted')}>{dueLabel(t.due_on, today)}</span>
                      </div>
                      <ReassignLate taskId={t.id} name={name} teams={choices} today={today} />
                    </li>
                  )
                })}
              </ul>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
