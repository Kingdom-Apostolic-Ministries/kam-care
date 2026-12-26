import type { Metadata } from 'next'
import Link from 'next/link'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { suggestTeam } from '@/lib/care/engine'
import { fmtShort, todayISO } from '@/lib/dates'
import { CAMPUS_LABELS } from '@/lib/types'
import { Bar, buttonClass, Card, CardHeader, cx, inputClass, Pill, linkButtonClass } from '@/components/ui'
import { ACCESS_LABEL, loadTeamMembers, type Member } from './access'
import { AddLeader } from './add-leader'
import { EditLeader } from './edit-leader'
import { RemoveLeader } from './remove-leader'
import { AddMember, RemoveMember } from './members'
import { membersLocked, teamLocked, teamRemovalLocked } from '@/lib/care/team-members'
import { getAccess } from '@/lib/accounts'
import { assignTask } from './actions'

export const metadata: Metadata = { title: 'Care teams' }

// Words in a task that hint at which gifts fit it.
function tagsFor(title: string, type: string) {
  const t = `${title} ${type}`.toLowerCase()
  const tags: string[] = []
  if (/hospital|surgery|visit/.test(t)) tags.push('hospital')
  if (/communion|shut-in|home visit/.test(t)) tags.push('communion', 'home visits')
  if (/job|coffee|employment/.test(t)) tags.push('jobs', 'men', 'employment')
  if (/guest|welcome|member class/.test(t)) tags.push('new guests')
  if (/intake|groceries|holiday/.test(t)) tags.push('food', 'holiday')
  if (/check-in call|re-engage/.test(t)) tags.push('re-engagement')
  if (/senior|wellness/.test(t)) tags.push('seniors')
  return tags
}

export default async function TeamsPage() {
  const viewer = await requireStaff()
  const supabase = await createClient()
  const admin = createAdminClient()
  const today = todayISO()

  const [{ data: teams }, { data: workload }, { data: unassigned }] = await Promise.all([
    supabase.from('care_teams').select('id, slug, oc_group_id, name, subtitle, kind, person_id, campus_id, weekly_capacity, gifted_for, serves_youth').eq('active', true).order('name'),
    // Counts only, across every task (including pastors-only ones), so capacity is accurate.
    admin.from('tasks').select('assignee_team_id, due_on').in('status', ['scheduled', 'due']).not('assignee_team_id', 'is', null),
    supabase
      .from('tasks')
      .select('id, title, subtitle, task_type, due_on, person_id, person:people!tasks_person_id_fkey(display_name, campus_id)')
      .is('assignee_team_id', null)
      .in('status', ['scheduled', 'due'])
      .order('due_on')
      .limit(10),
  ])

  const access = await getAccess((teams ?? []).flatMap((t) => (t.kind === 'person' && t.person_id ? [t.person_id] : [])))

  const open = new Map<string, number>()
  const overdue = new Map<string, number>()
  for (const t of workload ?? []) {
    open.set(t.assignee_team_id!, (open.get(t.assignee_team_id!) ?? 0) + 1)
    if (t.due_on < today) overdue.set(t.assignee_team_id!, (overdue.get(t.assignee_team_id!) ?? 0) + 1)
  }
  const teamName = new Map((teams ?? []).map((t) => [t.id, t]))

  // Who is behind each entry, and whether they can actually see the tasks given to it.
  const members = await loadTeamMembers(admin, teams ?? [])
  const readyCount = (id: string) => (members.get(id) ?? []).filter((m) => m.access === 'ready').length
  const hiddenTasks = (teams ?? []).reduce((sum, t) => sum + (readyCount(t.id) === 0 ? (open.get(t.id) ?? 0) : 0), 0)

  const suggestions = await Promise.all(
    (unassigned ?? []).map(async (task) => {
      const person = task.person as { display_name: string; campus_id: string | null } | null
      const { data: pc } = await admin.from('person_care').select('primary_team_id').eq('person_id', task.person_id).maybeSingle()
      const primary = pc?.primary_team_id ? teamName.get(pc.primary_team_id) : undefined
      const primaryOver = primary ? (open.get(primary.id) ?? 0) >= primary.weekly_capacity : false
      const tags = tagsFor(task.title, task.task_type)
      const best = primary && !primaryOver ? { id: primary.id, name: primary.name } : await suggestTeam(admin, { campusId: person?.campus_id, tags })
      const team = best ? teamName.get(best.id) : undefined
      const why = [
        person?.campus_id ? CAMPUS_LABELS[person.campus_id] : null,
        tags[0] ?? null,
        primaryOver && primary ? `${primary.name} is over capacity` : team ? `${team.name} has room` : null,
      ].filter(Boolean).join(' · ')
      return { task, person, best: team, why }
    }),
  )

  return (
    <div className="mx-auto max-w-6xl">
      <Link href="/admin" className={linkButtonClass()}>← Care queue</Link>
      <header className="mt-3 mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight">Care teams</h1>
          <p className="mt-1 text-base text-ink-muted">Who&apos;s carrying what, and where to send the next task</p>
        </div>
        <AddLeader />
      </header>

      {/* Side by side only when the whole table fits next to the second column. */}
      <div className="@container">
      <div className="grid gap-6 @min-[70rem]:grid-cols-[minmax(0,1fr)_300px]">
        <Card className="min-w-0 overflow-hidden">
          <CardHeader title="Leaders & workload" right={<p className="text-xs text-ink-muted">Capacity = open tasks vs. their weekly limit</p>} />
          {hiddenTasks > 0 && (
            <p className="mx-5 mb-4 rounded-lg bg-urgent-bg p-3 text-sm text-urgent" role="status">
              <strong>{hiddenTasks} open {hiddenTasks === 1 ? 'task is' : 'tasks are'} with leaders who can’t see them.</strong>{' '}
              Use Edit to give them care leader access and ask them to sign in, or add members to the empty teams.
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px] text-sm">
              <thead className="bg-canvas text-left text-xs tracking-wider text-ink-muted uppercase">
                <tr>
                  {['Leader', 'Can sign in', 'Campus', 'Open', 'Overdue', 'Capacity', 'Gifted for'].map((h) => <th key={h} scope="col" className="px-3 py-3 font-medium first:pl-5 last:pr-5">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {(teams ?? []).map((t) => {
                  const n = open.get(t.id) ?? 0
                  const late = overdue.get(t.id) ?? 0
                  const over = n >= t.weekly_capacity && n > 0
                  const ratio = n / t.weekly_capacity
                  return (
                    <tr key={t.id} className="border-t border-line align-top">
                      <th scope="row" className="py-3.5 pr-3 pl-5 text-left">
                        <Link href={`/admin/teams/${t.id}`} className="block py-1 font-semibold hover:underline">{t.name}</Link>
                        <span className="text-xs font-normal text-ink-muted">{t.subtitle ?? (t.kind === 'team' ? 'Team' : 'Leader')}</span>
                        {t.kind === 'team' && <TeamMembers team={t} members={members.get(t.id) ?? []} locked={membersLocked(viewer.role, t)} />}
                        <div className="mt-1 flex items-center gap-4">
                          {!teamLocked(viewer.role, t) && <EditLeader
                            team={t}
                            personId={t.person_id}
                            name={t.name}
                            access={(t.person_id && access.get(t.person_id)) || null}
                            isSelf={!!t.person_id && t.person_id === viewer.personId}
                            viewerIsPastor={viewer.role === 'pastor'}
                          />}
                          {!teamRemovalLocked(viewer.role, t) && <RemoveLeader teamId={t.id} name={t.name} openTasks={n} isTeam={t.kind === 'team'} />}
                        </div>
                      </th>
                      <td className="px-3 py-3.5">
                        <AccessCell kind={t.kind} members={members.get(t.id) ?? []} openTasks={n} />
                      </td>
                      <td className="px-3 py-3.5">{t.campus_id ? CAMPUS_LABELS[t.campus_id] : 'All'}</td>
                      <td className="px-3 py-3.5 tabular-nums">{n > 0 ? <Link href={`/admin/teams/${t.id}`} className="font-semibold whitespace-nowrap text-navy-800 underline underline-offset-2" aria-label={`See ${t.name}'s ${n} open assignments`}>{n} · See all</Link> : 0}</td>
                      <td className={cx('px-3 py-3.5 tabular-nums', late > 0 && 'font-semibold text-urgent')}>{late}</td>
                      <td className="w-36 px-3 py-3.5">
                        <Bar value={n} max={t.weekly_capacity} tone={over ? 'red' : ratio >= 0.8 ? 'gold' : 'navy'} />
                        <p className="mt-1 text-xs text-ink-muted">{n} of {t.weekly_capacity}{over && ' · over capacity'}</p>
                      </td>
                      <td className="py-3.5 pr-5 pl-3 text-ink-muted">{t.gifted_for.join(', ')}{t.serves_youth && <span className="mt-1 block"><Pill tone="navy" className="whitespace-nowrap">Youth ministry</Pill></span>}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="space-y-6">
          <Card className="pb-2">
            <CardHeader title="Unassigned · suggested match" />
            {suggestions.length === 0 && <p className="px-5 pb-4 text-sm text-ink-muted">Every open task has a leader.</p>}
            <ul>
              {suggestions.map(({ task, person, best, why }) => (
                <li key={task.id} className="border-t border-line px-5 py-4">
                  <p className="text-sm font-semibold">{task.title} · {person?.display_name ?? 'Member'} ({fmtShort(task.due_on)})</p>
                  {why && <p className="mt-1 text-xs text-ink-muted">{why}</p>}
                  {best && (
                    <form action={assignTask} className="mt-3">
                      <input type="hidden" name="taskId" value={task.id} />
                      <input type="hidden" name="teamId" value={best.id} />
                      <button className={buttonClass('primary', 'sm')}>Assign {best.name}</button>
                    </form>
                  )}
                  <details className="mt-2">
                    <summary className={cx(buttonClass('secondary', 'sm'), 'cursor-pointer list-none')}>Choose someone else</summary>
                    <form action={assignTask} className="mt-2 flex gap-2">
                      <input type="hidden" name="taskId" value={task.id} />
                      <label className="sr-only" htmlFor={`pick-${task.id}`}>Leader</label>
                      <select id={`pick-${task.id}`} name="teamId" className={inputClass} required defaultValue="">
                        <option value="" disabled>Pick a leader</option>
                        {(teams ?? []).map((t) => (
                          <option key={t.id} value={t.id}>{t.name} · {open.get(t.id) ?? 0}/{t.weekly_capacity}</option>
                        ))}
                      </select>
                      <button className={buttonClass('primary', 'sm')}>Assign</button>
                    </form>
                  </details>
                </li>
              ))}
            </ul>
          </Card>

          <Card className="p-5">
            <h2 className="text-lg font-semibold">Escalation path</h2>
            <ol className="mt-4 space-y-3">
              {['Care leader / deacon', 'Campus pastor', 'Associate pastor, Member Care', 'Senior pastor'].map((s, i) => (
                <li key={s} className="flex items-center gap-3 text-sm">
                  <span className={cx('flex size-7 items-center justify-center rounded-full text-xs font-semibold', i === 3 ? 'bg-navy-800 text-white' : 'bg-navy-100 text-navy-900')}>{i + 1}</span>
                  {s}
                </li>
              ))}
            </ol>
            <p className="mt-4 rounded-lg bg-urgent-bg p-3 text-sm text-urgent">
              <strong>Auto-escalate:</strong> a task 48h overdue moves up one level. A safety concern goes straight to step 4.
            </p>
          </Card>
        </div>
      </div>
      </div>
    </div>
  )
}

/** A team's members, with anyone who can't see the team's tasks marked. */
function TeamMembers({ team, members, locked }: { team: { id: string; name: string }; members: Member[]; locked: string | null }) {
  return (
    <>
    {members.length === 0 && <span className="mt-1.5 block text-xs font-normal text-urgent">No members yet</span>}
    <ul className="mt-1.5 space-y-0.5 text-xs font-normal">
      {members.map((m) => (
        <li key={m.personId}>
          {m.name}
          {m.access !== 'ready' && <span className="text-high"> · {ACCESS_LABEL[m.access].toLowerCase()}</span>}
          {!locked && <> <RemoveMember teamId={team.id} teamName={team.name} personId={m.personId} name={m.name} /></>}
        </li>
      ))}
    </ul>
    {locked
      ? <span className="mt-1 block max-w-56 text-xs font-normal text-ink-muted">{locked}</span>
      : <AddMember teamId={team.id} teamName={team.name} memberIds={members.map((m) => m.personId)} />}
    </>
  )
}

/** Can the people behind this entry open the leader page and see its tasks? */
function AccessCell({ kind, members, openTasks }: { kind: string; members: Member[]; openTasks: number }) {
  const ready = members.filter((m) => m.access === 'ready').length
  const unseen = ready === 0 && openTasks > 0
  let label: string
  let tone: 'ok' | 'warn' | 'bad'
  if (kind === 'team') {
    label = members.length === 0 ? 'No members' : `${ready} of ${members.length}`
    tone = members.length > 0 && ready === members.length ? 'ok' : ready > 0 ? 'warn' : 'bad'
  } else if (members.length === 0) {
    label = 'Not linked'
    tone = 'bad'
  } else {
    label = ACCESS_LABEL[members[0].access]
    tone = members[0].access === 'ready' ? 'ok' : 'warn'
  }
  return (
    <>
      <Pill tone={unseen ? 'bad' : tone} className="whitespace-nowrap">{label}</Pill>
      {unseen && <span className="mt-1 block text-xs font-medium whitespace-nowrap text-urgent">{openTasks} {openTasks === 1 ? 'task' : 'tasks'} unseen</span>}
    </>
  )
}
