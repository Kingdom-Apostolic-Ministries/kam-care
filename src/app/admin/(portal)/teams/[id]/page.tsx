import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { AssignmentList } from '@/components/assignment-list'
import { Card, Empty, PageTitle, buttonClass } from '@/components/ui'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { todayISO } from '@/lib/dates'
import { CAMPUS_LABELS } from '@/lib/types'

export const metadata: Metadata = { title: 'Assignments' }

/** Everything one leader or team is carrying. Rows open the member. */
export default async function TeamAssignments({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff()
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const sb = await createClient()
  const [{ data: team }, { data: tasks }, { count }] = await Promise.all([
    sb.from('care_teams').select('id, name, subtitle, kind, person_id, campus_id, weekly_capacity').eq('id', id).maybeSingle(),
    // Through the viewer's own access, so staff don't see pastors-only tasks.
    sb.from('tasks').select('id, person_id, title, subtitle, due_on, sensitive, outcome, person:people!tasks_person_id_fkey(display_name)')
      .eq('assignee_team_id', id).in('status', ['scheduled', 'due']).order('due_on').limit(200),
    createAdminClient().from('tasks').select('id', { count: 'exact', head: true }).eq('assignee_team_id', id).in('status', ['scheduled', 'due']),
  ])
  if (!team) notFound()
  const list = tasks ?? []
  const total = count ?? list.length
  const notShown = total - list.length

  return (
    <div className="mx-auto max-w-4xl">
      <Link href="/admin/teams" className="mb-3 inline-block py-2 text-sm text-navy-800 hover:underline">← Care teams</Link>
      <PageTitle
        title={team.name}
        subtitle={`${team.subtitle ?? (team.kind === 'team' ? 'Team' : 'Leader')} · ${team.campus_id ? CAMPUS_LABELS[team.campus_id] : 'All campuses'} · ${total} of ${team.weekly_capacity} open`}
        right={team.person_id && <Link href={`/admin/members/${team.person_id}`} className={buttonClass('secondary')}>View profile</Link>}
      />
      {notShown > 0 && (
        <p className="mb-5 rounded-lg bg-navy-100 px-4 py-3 text-[15px] text-navy-900">
          {notShown} more {notShown === 1 ? 'assignment isn’t' : 'assignments aren’t'} listed{list.length < 200 ? ' because only pastors can see them' : ''}.
        </p>
      )}
      {list.length ? (
        <AssignmentList
          today={todayISO()}
          items={list.map((t) => ({
            id: t.id, href: `/admin/members/${t.person_id}`, name: (t.person as { display_name: string } | null)?.display_name ?? 'Member',
            title: t.title, subtitle: t.subtitle, dueOn: t.due_on, sensitive: t.sensitive, outcome: t.outcome,
          }))}
        />
      ) : <Card><Empty>{total ? 'Nothing you can see here.' : 'No open assignments right now.'}</Empty></Card>}
    </div>
  )
}
