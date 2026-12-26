import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { addDays, todayISO } from '@/lib/dates'
import { SAFETY_REASON } from '@/lib/types'
import { personRecipients, teamRecipients } from '@/lib/care/recipients'

/**
 * Escalation has two levels: 1 is the care team (whoever holds the task), 2 is the membership pastor of
 * the member's campus. Each campus is switched on by itself on Care teams. While it's off, its late
 * tasks stay at level 1 and "Needs a pastor" goes to the pastoral office.
 */
type Db = SupabaseClient<Database>
type Result = { ok?: true; error?: string }

/** Marks the pastor's call that opens a safety case. People see it as level 2. */
export const SAFETY_CALL_LEVEL = 4

type SafetyFields = { task_type: string; escalation_level: number; case: { sensitive_reason: string | null } | null }
/** The pastor's call that opens a safety case, not the follow-ups added to it later. */
export const isSafetyCall = (t: SafetyFields) => t.case?.sensitive_reason === SAFETY_REASON && t.task_type === 'call' && t.escalation_level === SAFETY_CALL_LEVEL

/** Campuses that are switched on, with their membership pastor. */
export async function membershipPastors(db: Db) {
  const { data, error } = await db.from('membership_pastors').select('campus_id, person_id').eq('active', true)
  if (error) throw error
  return new Map(data.map((r) => [r.campus_id, { personId: r.person_id }]))
}

/** Days past due when a task reaches level 2. */
async function lateDays(db: Db) {
  const { data, error } = await db.from('app_settings').select('value').eq('key', 'escalate_after_hours').maybeSingle()
  if (error) throw error
  return Math.ceil((typeof data?.value === 'number' ? data.value : 48) / 24) + 1
}

/**
 * Open tasks that belong with a membership pastor: late enough, an overdue safety call, or due soon
 * with nobody to remind. `own` marks tasks only the membership pastor holds.
 */
export async function levelTwoTasks(db: Db) {
  const pastors = await membershipPastors(db)
  if (!pastors.size) return []
  const today = todayISO()
  const lateOn = addDays(today, -(await lateDays(db)))
  const { data, error } = await db
    .from('tasks')
    .select('id, title, due_on, sensitive, task_type, escalation_level, assignee_team_id, person:people!tasks_person_id_fkey!inner(first_name, campus_id), team:care_teams!tasks_assignee_team_id_fkey(name), case:care_cases!tasks_case_id_fkey(sensitive_reason)')
    .in('status', ['scheduled', 'due'])
    // Someone who asked for a pastor has already handed it on; the pastor has a task of their own.
    .or('outcome.is.null,outcome.neq.needs_pastor')
    .lte('due_on', addDays(today, 2))
    .in('person.campus_id', [...pastors.keys()])
    .order('due_on')
  if (error) throw error
  const recipients = await teamRecipients(db, data.flatMap((t) => t.assignee_team_id ?? []))

  return data.flatMap((t) => {
    const campusId = t.person.campus_id!
    const reachable = (t.assignee_team_id ? recipients.get(t.assignee_team_id) ?? [] : []).filter((r) => r.email)
    const nobody = !reachable.length
    const urgent = isSafetyCall(t)
    if (!nobody && t.due_on > lateOn && !(urgent && t.due_on < today)) return []
    const own = !nobody && reachable.every((r) => r.personId === pastors.get(campusId)!.personId)
    return [{
      id: t.id, title: t.title, due_on: t.due_on, sensitive: t.sensitive, urgent, first: t.person.first_name,
      campusId, level: t.escalation_level, teamName: t.team?.name ?? null, nobody, own,
    }]
  })
}

/**
 * The care team entry that gets "Needs a pastor" for this member, or null for the pastoral office:
 * when the campus is off, its pastor can't be reached, or the pastor is the one asking.
 */
export async function membershipPastorTeam(db: Db, personId: string, task: { assignee_team_id: string | null }, askedBy: string) {
  const { data: person, error } = await db.from('people').select('campus_id').eq('id', personId).single()
  if (error) throw error
  const pastorId = person.campus_id ? (await membershipPastors(db)).get(person.campus_id)?.personId : null
  if (!pastorId || !(await personRecipients(db, [pastorId])).get(pastorId)?.email) return null
  const { data: asker, error: askerError } = await db.from('profiles').select('person_id').eq('user_id', askedBy).maybeSingle()
  if (askerError) throw askerError
  if (asker?.person_id === pastorId) return null
  const team = await pastorEntry(db, pastorId)
  return team && team !== task.assignee_team_id ? team : null
}

/** A person's own entry on Care teams, which tasks are assigned to. */
async function pastorEntry(db: Db, personId: string) {
  const { data, error } = await db.from('care_teams').select('id').eq('person_id', personId).eq('kind', 'person').eq('active', true).limit(1).maybeSingle()
  if (error) throw error
  return data?.id ?? null
}

// ─── Setting it up ──────────────────────────────────────────────────────────

const PASTORS_ONLY = 'Only pastors can change this.'

/** Why this person can't act as membership pastor yet, or null if they can. */
async function notReady(db: Db, personId: string) {
  const [{ data: person, error }, { data: profiles, error: profileError }] = await Promise.all([
    db.from('people').select('display_name, email, archived, deceased, granted_role').eq('id', personId).maybeSingle(),
    db.from('profiles').select('role').eq('person_id', personId),
  ])
  if (error) throw error
  if (profileError) throw profileError
  if (!person || person.archived || person.deceased) return 'That person isn’t active in KAM Care.'
  const name = person.display_name
  if (!person.email) return `${name} has no email address, so they can’t get the daily list.`
  if (person.granted_role !== 'pastor' && !profiles.some((p) => p.role === 'pastor')) return `${name} needs Pastor access first. Set it with Edit on their member page.`
  if (!(await pastorEntry(db, personId))) return `${name} isn’t on Care teams yet. Add them with “Add leader from OneChurch” first, so tasks can be given to them.`
  return null
}

/** Chooses a campus's membership pastor. */
export async function chooseMembershipPastor(db: Db, role: string, campusId: string, personId: string): Promise<Result> {
  if (role !== 'pastor') return { error: PASTORS_ONLY }
  const { data: current, error: readError } = await db.from('membership_pastors').select('active').eq('campus_id', campusId).maybeSingle()
  if (readError) throw readError
  if (current?.active) {
    const why = await notReady(db, personId)
    if (why) return { error: why }
  }
  const { error } = await db.from('membership_pastors').upsert({ campus_id: campusId, person_id: personId, updated_at: new Date().toISOString() })
  if (error) throw error
  return { ok: true }
}

/** Switches level 2 on or off for a campus. */
export async function switchCampus(db: Db, role: string, campusId: string, on: boolean): Promise<Result> {
  if (role !== 'pastor') return { error: PASTORS_ONLY }
  const { data: row, error: readError } = await db.from('membership_pastors').select('person_id').eq('campus_id', campusId).maybeSingle()
  if (readError) throw readError
  if (on) {
    if (!row?.person_id) return { error: 'Choose a membership pastor for this campus first.' }
    const why = await notReady(db, row.person_id)
    if (why) return { error: why }
  }
  const { error } = await db.from('membership_pastors').update({ active: on, updated_at: new Date().toISOString() }).eq('campus_id', campusId)
  if (error) throw error
  return { ok: true }
}
