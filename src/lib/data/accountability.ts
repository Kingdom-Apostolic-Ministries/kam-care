import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { addDays, CHURCH_TZ, daysBetween, todayISO } from '@/lib/dates'
import { all, FIRST_TOUCH_GOAL_H, hoursToFirstTouch, missed72, rate72, type Range } from './insights'

type Db = SupabaseClient<Database>

/** Overdue this many days (or more) needs a conversation. Matches when tasks start to escalate. */
export const LATE_DAYS = 2
/** Below this on-time share, with at least MIN_TASKS due, a leader is marked for follow-up. */
export const ON_TIME_FLOOR = 0.7
export const MIN_TASKS = 3

type TaskRow = {
  id: string; person_id: string; case_id: string | null; assignee_team_id: string | null; due_on: string; status: string
  outcome: string | null; completed_at: string | null; escalated_at: string | null
}

/** Lists behind the numbers on the Accountability page, each at /admin/insights/accountability/<key>. */
export const TASK_VIEWS = ['overdue', 'unassigned', 'with-pastor', 'escalated', 'late', 'not-logged'] as const
export const NEED_VIEWS = ['no-first-touch', 'no-next-step', 'no-leader', 'slow-first-touch', 'open-past-72h'] as const
export type TaskView = (typeof TASK_VIEWS)[number]
export type NeedView = (typeof NEED_VIEWS)[number]
export type View = TaskView | NeedView

export type LeaderRow = {
  id: string; name: string; subtitle: string | null; kind: string; personId: string | null; campusId: string | null; servesYouth: boolean
  due: number; onTime: number; done: number; logged: number; open: number; overdue: number; oldestDays: number; escalated: number
  withPastor: number; lastContact: string | null
  status: 'follow_up' | 'on_track' | 'no_tasks'
}

/** The church-local date a timestamp falls on, to compare with due dates. */
const churchDay = (ts: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: CHURCH_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts))

const isOpen = (t: TaskRow) => t.status === 'scheduled' || t.status === 'due'
// A leader who tapped "Needs a pastor" did their part; the task stays open but isn't theirs to finish.
const withPastor = (t: TaskRow) => isOpen(t) && t.outcome === 'needs_pastor'
const isOverdue = (t: TaskRow, today: string) => isOpen(t) && !withPastor(t) && t.due_on < today
const doneOnTime = (t: TaskRow) => t.status === 'done' && !!t.completed_at && churchDay(t.completed_at) <= t.due_on
/** Tasks we can judge: finished, or past due and still the leader's. */
const judged = (t: TaskRow, today: string) => t.status === 'done' || isOverdue(t, today)

const share = (n: number, of: number) => (of ? n / of : null)

/**
 * How reliably care work gets done, by leader and by step. Counts only (no member detail), over
 * every task and need including pastors-only ones, so read with the service-role client after the
 * page has checked the viewer is staff.
 */
export async function loadAccountability(db: Db, range: Range) {
  const days = Number(range)
  const now = Date.now()
  const today = todayISO()
  const from = addDays(today, -days)
  const priorFrom = addDays(today, -2 * days)
  const ts = (d: number) => new Date(now - d * 86_400_000).toISOString()
  const start = ts(days)

  const [teamsRes, tasks, touches, cases, openCases] = await Promise.all([
    db.from('care_teams').select('id, name, subtitle, kind, person_id, campus_id, serves_youth').eq('active', true).order('name'),
    all<TaskRow>((f, t) => db.from('tasks').select('id, person_id, case_id, assignee_team_id, due_on, status, outcome, completed_at, escalated_at')
      .neq('status', 'cancelled').or(`due_on.gte.${priorFrom},status.in.(scheduled,due)`).order('id').range(f, t)),
    // Only outreach logged from the leader page carries a team, so this is what leaders logged themselves.
    // Reaches back past the period because a task can be finished well before it is due.
    all((f, t) => db.from('touches').select('task_id, by_team_id, occurred_at').not('by_team_id', 'is', null).gte('occurred_at', ts(2 * days + 60)).order('id').range(f, t)),
    all((f, t) => db.from('care_cases').select('id, person_id, opened_at, first_touch_at, closed_at, owner_team_id').gte('opened_at', ts(2 * days)).order('id').range(f, t)),
    all((f, t) => db.from('care_cases').select('id, person_id, opened_at, first_touch_at, snoozed_until').eq('status', 'open').order('id').range(f, t)),
  ])
  if (teamsRes.error) throw teamsRes.error
  const teams = teamsRes.data

  const loggedTasks = new Set(touches.map((t) => t.task_id).filter(Boolean))
  const lastContact = new Map<string, string>()
  for (const t of touches) if (t.occurred_at > (lastContact.get(t.by_team_id!) ?? '')) lastContact.set(t.by_team_id!, t.occurred_at)

  const isEscalated = (t: TaskRow) => t.outcome !== 'needs_pastor' && !!t.escalated_at && t.escalated_at >= start

  // ── Leaders ──
  const byTeam = new Map<string, TaskRow[]>()
  for (const t of tasks) if (t.assignee_team_id) byTeam.set(t.assignee_team_id, [...(byTeam.get(t.assignee_team_id) ?? []), t])
  const leaders: LeaderRow[] = teams.map((team) => {
    const mine = byTeam.get(team.id) ?? []
    const period = mine.filter((t) => t.due_on >= from && judged(t, today))
    const done = period.filter((t) => t.status === 'done')
    const late = mine.filter((t) => isOverdue(t, today))
    const oldestDays = Math.max(0, ...late.map((t) => daysBetween(t.due_on, today)))
    const onTime = period.filter(doneOnTime).length
    const open = mine.filter(isOpen).length
    const slow = period.length >= MIN_TASKS && onTime / period.length < ON_TIME_FLOOR
    return {
      id: team.id, name: team.name, subtitle: team.subtitle, kind: team.kind, personId: team.kind === 'person' ? team.person_id : null,
      campusId: team.campus_id, servesYouth: team.serves_youth,
      due: period.length, onTime, done: done.length, logged: done.filter((t) => loggedTasks.has(t.id)).length,
      open, overdue: late.length, oldestDays,
      escalated: mine.filter(isEscalated).length,
      withPastor: mine.filter(withPastor).length,
      lastContact: lastContact.get(team.id) ?? null,
      status: oldestDays >= LATE_DAYS || slow ? 'follow_up' : period.length || open ? 'on_track' : 'no_tasks',
    }
  })
  const rank = { follow_up: 0, on_track: 1, no_tasks: 2 }
  leaders.sort((a, b) => rank[a.status] - rank[b.status] || b.overdue - a.overdue || b.oldestDays - a.oldestDays || a.name.localeCompare(b.name))

  // ── Each step of the process, this period and the one before ──
  const assignedCases = new Set(tasks.filter((t) => t.case_id && t.assignee_team_id).map((t) => t.case_id))
  const isTouchable = (c: { opened_at: string; first_touch_at: string | null }) => !!c.first_touch_at || now - Date.parse(c.opened_at) > FIRST_TOUCH_GOAL_H * 3_600_000
  const touchedInTime = (c: { opened_at: string; first_touch_at: string | null }) => { const h = hoursToFirstTouch(c); return h !== null && h <= FIRST_TOUCH_GOAL_H }
  const hasLeader = (c: { id: string; owner_team_id: string | null }) => !!c.owner_team_id || assignedCases.has(c.id)
  const steps = (cs: typeof cases, tk: TaskRow[]) => {
    const touchable = cs.filter(isTouchable)
    const due = tk.filter((t) => judged(t, today))
    const done = due.filter((t) => t.status === 'done')
    return {
      assigned: share(cs.filter(hasLeader).length, cs.length),
      firstTouch: share(touchable.filter(touchedInTime).length, touchable.length),
      onTime: share(due.filter(doneOnTime).length, due.length),
      logged: share(done.filter((t) => loggedTasks.has(t.id)).length, done.length),
      closed72: rate72(cs, now),
    }
  }
  const periodCases = cases.filter((c) => c.opened_at >= start)
  const periodTasks = tasks.filter((t) => t.due_on >= from)
  const current = steps(periodCases, periodTasks)
  const prior = steps(cases.filter((c) => c.opened_at < start), tasks.filter((t) => t.due_on >= priorFrom && t.due_on < from))

  // ── Gaps open right now ──
  const withOpenTask = new Set(tasks.filter((t) => isOpen(t) && t.case_id).map((t) => t.case_id))
  const active = openCases.filter((c) => !c.snoozed_until || c.snoozed_until <= today)
  const openTasks = tasks.filter(isOpen)
  // Every count below, and each step's misses, is the length of one of these lists, so a number
  // always matches what opens when it's clicked.
  const periodDone = periodTasks.filter((t) => t.status === 'done')
  const taskLists: Record<TaskView, TaskRow[]> = {
    overdue: openTasks.filter((t) => isOverdue(t, today)),
    unassigned: openTasks.filter((t) => !t.assignee_team_id),
    'with-pastor': openTasks.filter(withPastor),
    escalated: tasks.filter(isEscalated),
    late: periodTasks.filter((t) => judged(t, today) && !doneOnTime(t)),
    'not-logged': periodDone.filter((t) => !loggedTasks.has(t.id)),
  }
  const needLists: Record<NeedView, { id: string; person_id: string }[]> = {
    'no-first-touch': active.filter((c) => !c.first_touch_at && isTouchable(c)),
    'no-next-step': active.filter((c) => !withOpenTask.has(c.id)),
    'no-leader': periodCases.filter((c) => !hasLeader(c)),
    'slow-first-touch': periodCases.filter((c) => isTouchable(c) && !touchedInTime(c)),
    'open-past-72h': periodCases.filter((c) => missed72(c, now)),
  }
  return { leaders, current, prior, taskLists, needLists }
}

const CHUNK = 100
/** Reads rows by id in small batches, so a long list doesn't overflow the request URL. */
async function byIds<T>(ids: string[], q: (ids: string[]) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const parts = await Promise.all(Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) => q(ids.slice(i * CHUNK, (i + 1) * CHUNK))))
  return parts.flatMap(({ data, error }) => { if (error) throw error; return data ?? [] })
}

/** Names and details for one list. Pass the viewer's own client, so RLS hides what they may not see. */
export const loadTaskDetails = (sb: Db, ids: string[]) =>
  byIds(ids, (some) => sb.from('tasks')
    .select('id, title, due_on, status, completed_at, escalation_level, person_id, person:people!tasks_person_id_fkey(display_name), team:care_teams!tasks_assignee_team_id_fkey(name)').in('id', some))
export const loadNeedDetails = (sb: Db, ids: string[]) =>
  byIds(ids, (some) => sb.from('care_cases')
    .select('id, action_title, urgency, status, opened_at, first_touch_at, closed_at, person_id, person:people!care_cases_person_id_fkey(display_name), team:care_teams(name)').in('id', some))

/** The oldest overdue tasks and untouched needs. Pass the viewer's own client, so RLS hides what they may not see. */
export async function loadStuck(sb: Db) {
  const today = todayISO()
  const cutoff = new Date(Date.now() - FIRST_TOUCH_GOAL_H * 3_600_000).toISOString()
  const [tasks, needs] = await Promise.all([
    sb.from('tasks')
      .select('id, title, due_on, escalation_level, person_id, person:people!tasks_person_id_fkey(display_name), team:care_teams!tasks_assignee_team_id_fkey(name)', { count: 'exact' })
      .in('status', ['scheduled', 'due']).lt('due_on', today).or('outcome.is.null,outcome.neq.needs_pastor').order('due_on').limit(8),
    sb.from('care_cases')
      .select('id, why_flagged, opened_at, urgency, person_id, person:people!care_cases_person_id_fkey(display_name), team:care_teams(name)', { count: 'exact' })
      .eq('status', 'open').is('first_touch_at', null).lt('opened_at', cutoff).or(`snoozed_until.is.null,snoozed_until.lte.${today}`).order('opened_at').limit(8),
  ])
  if (tasks.error) throw tasks.error
  if (needs.error) throw needs.error
  return { tasks: tasks.data, taskCount: tasks.count ?? 0, needs: needs.data, needCount: needs.count ?? 0 }
}
