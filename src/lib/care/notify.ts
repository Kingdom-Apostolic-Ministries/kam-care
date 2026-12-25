import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { CHURCH_TZ, addDays, daysBetween, dueLabel, todayISO } from '@/lib/dates'
import { env } from '@/lib/env'
import { sendEmail, sendSms, type DeliveryStatus } from '@/lib/messaging'

/**
 * Notifications to care leaders, by email (Resend) and, once Twilio is set up, by text.
 *   - New assignment: right away, when a task is created due within two days, comes due, or is reassigned.
 *   - Overdue nudge: once a task is `nudge_after_hours` past due, and again after each escalation.
 *   - Sign-in reminder: leaders who hold open tasks but have never signed in, every `login_reminder_days`.
 * Nudges and reminders go out together once a day, at `notify_send_hour` in the church's time zone
 * (set on Message templates). Every message is written to notification_log. Private (sensitive) tasks
 * never put the member's name or the task in a message.
 */

type Db = SupabaseClient<Database>
type Kind = 'task_assigned' | 'task_nudge' | 'login_reminder'
type Recipient = { personId: string; firstName: string | null; email: string | null; phone: string | null }
type TaskLine = { id: string; title: string; due_on: string; sensitive: boolean; first: string | null }

const LEADER_ROLES = new Set(['care_leader', 'staff', 'pastor'])

/** Daily send time (hour, church time) when none is set, and the hours staff may choose from. */
export const DEFAULT_SEND_HOUR = 9
export const SEND_HOURS = { min: 5, max: 21 }
const DAILY_MARKER = 'notify_daily_sent_on'

async function setting<T>(db: Db, key: string, fallback: T): Promise<T> {
  const { data } = await db.from('app_settings').select('value').eq('key', key).maybeSingle()
  return (data?.value as T) ?? fallback
}

/** The current hour (0–23) in the church's time zone. */
export function churchHour(now = new Date()) {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: CHURCH_TZ, hour: 'numeric', hourCycle: 'h23' }).format(now))
}

/** "9 AM", "12 PM", "6 PM". */
export function hourLabel(hour: number) {
  const h = hour % 12 || 12
  return `${h} ${hour < 12 ? 'AM' : 'PM'}`
}

/** The notification settings, with defaults for any not saved yet. */
export async function notificationSettings(db: Db) {
  const { data } = await db
    .from('app_settings')
    .select('key, value')
    .in('key', ['notify_send_hour', 'nudge_after_hours', 'login_reminder_days', 'escalate_after_hours', DAILY_MARKER])
  const v = new Map((data ?? []).map((r) => [r.key, r.value]))
  const num = (k: string, d: number) => (typeof v.get(k) === 'number' ? (v.get(k) as number) : d)
  return {
    sendHour: num('notify_send_hour', DEFAULT_SEND_HOUR),
    nudgeAfterHours: num('nudge_after_hours', 24),
    loginReminderDays: num('login_reminder_days', 7),
    escalateAfterHours: num('escalate_after_hours', 48),
    lastSentOn: typeof v.get(DAILY_MARKER) === 'string' ? (v.get(DAILY_MARKER) as string) : null,
  }
}

/** "due today", "due tomorrow", "due Fri", "3 days overdue". */
export function dueText(dueOn: string, today = todayISO()) {
  const late = daysBetween(dueOn, today)
  if (late > 0) return late === 1 ? '1 day overdue' : `${late} days overdue`
  return `due ${dueLabel(dueOn, today).toLowerCase()}`
}

/** One line per task. A private task says only that it is private. */
export function taskLine(t: TaskLine, today = todayISO()) {
  const what = t.sensitive ? 'A private care task' : `${t.title}${t.first ? ` for ${t.first}` : ''}`
  return `• ${what} (${dueText(t.due_on, today)})`
}

const FOOTER = '\n\nYou’re getting this because you serve on a KAM Care team.'
const hello = (r: Recipient) => `Hi${r.firstName ? ` ${r.firstName}` : ''},`

/** The people behind each care team: the leader of a one-person entry, or a team's members. */
async function teamRecipients(db: Db, teamIds: string[]): Promise<Map<string, Recipient[]>> {
  const out = new Map<string, Recipient[]>()
  const ids = [...new Set(teamIds)]
  if (!ids.length) return out
  const [{ data: teams, error: teamError }, { data: members, error: memberError }] = await Promise.all([
    db.from('care_teams').select('id, person_id').in('id', ids),
    db.from('care_team_members').select('team_id, person_id').in('team_id', ids),
  ])
  if (teamError) throw teamError
  if (memberError) throw memberError

  const byTeam = new Map<string, Set<string>>()
  const add = (teamId: string, personId: string | null) => {
    if (!personId) return
    if (!byTeam.has(teamId)) byTeam.set(teamId, new Set())
    byTeam.get(teamId)!.add(personId)
  }
  for (const t of teams ?? []) add(t.id, t.person_id)
  for (const m of members ?? []) add(m.team_id, m.person_id)

  const personIds = [...new Set([...byTeam.values()].flatMap((s) => [...s]))]
  if (!personIds.length) return out
  const { data: people, error } = await db
    .from('people')
    .select('id, first_name, email, phone, archived, deceased')
    .in('id', personIds)
  if (error) throw error
  const person = new Map(
    (people ?? [])
      .filter((p) => !p.archived && !p.deceased)
      .map((p) => [p.id, { personId: p.id, firstName: p.first_name, email: p.email, phone: p.phone } as Recipient]),
  )
  for (const [teamId, set] of byTeam) out.set(teamId, [...set].map((id) => person.get(id)).filter((r): r is Recipient => !!r))
  return out
}

async function log(db: Db, kind: Kind, personId: string, taskIds: string[], channel: 'email' | 'text', status: DeliveryStatus) {
  const { error } = await db.from('notification_log').insert({ kind, person_id: personId, task_ids: taskIds, channel, status })
  if (error) console.error('[notify] could not write notification_log', error.message)
}

/** Emails (and, once Twilio is set up, texts) one person. True if anything was delivered. */
async function deliver(db: Db, kind: Kind, r: Recipient, taskIds: string[], subject: string, text: string, sms?: string) {
  let delivered = false
  if (r.email) {
    const status = await sendEmail(r.email, subject, text)
    await log(db, kind, r.personId, taskIds, 'email', status)
    delivered ||= status === 'sent'
  }
  if (sms && r.phone) {
    const status = await sendSms(r.phone, sms)
    // Texting isn't set up yet; don't fill the log with a not_configured row for every alert.
    if (status !== 'not_configured') await log(db, kind, r.personId, taskIds, 'text', status)
    delivered ||= status === 'sent'
  }
  return delivered
}

// ─── New assignment ─────────────────────────────────────────────────────────

/**
 * Tells everyone behind the task's care team that it's theirs. Stamps notified_at only when a
 * message was actually delivered, so the next chance (the task coming due, or a reassignment)
 * tries again instead of the task looking notified when nobody heard.
 */
export async function notifyTaskAssigned(db: Db, taskId: string) {
  const { data: task } = await db
    .from('tasks')
    .select('id, title, due_on, status, sensitive, assignee_team_id, notified_at, person:people!tasks_person_id_fkey(first_name)')
    .eq('id', taskId)
    .single()
  if (!task?.assignee_team_id || task.notified_at) return false
  if (task.status !== 'scheduled' && task.status !== 'due') return false

  const recipients = (await teamRecipients(db, [task.assignee_team_id])).get(task.assignee_team_id) ?? []
  if (!recipients.length) return false

  const first = (task.person as { first_name: string | null } | null)?.first_name ?? null
  const line = taskLine({ id: task.id, title: task.title, due_on: task.due_on, sensitive: task.sensitive, first })
  const subject = task.sensitive ? 'New private care task in KAM Care' : `New care task: ${task.title}${first ? ` for ${first}` : ''}`
  const sms = task.sensitive
    ? `KAM Care: a private care task was assigned to you. Open your tasks: ${env.siteUrl}/leader`
    : `KAM Care: ${task.title} for ${first ?? 'a member'}, ${dueText(task.due_on)}. Open your tasks: ${env.siteUrl}/leader`

  const results = await Promise.all(
    recipients.map((r) =>
      deliver(
        db, 'task_assigned', r, [task.id], subject,
        `${hello(r)}\n\nYou have a new care task in KAM Care:\n\n${line}\n\nOpen your tasks: ${env.siteUrl}/leader${FOOTER}`,
        sms,
      ),
    ),
  )
  if (!results.some(Boolean)) return false
  await db.from('tasks').update({ notified_at: new Date().toISOString() }).eq('id', taskId)
  return true
}

// ─── Overdue nudge ──────────────────────────────────────────────────────────

/** One email per person listing their overdue tasks. Each task is nudged once per escalation step. */
async function sendOverdueNudges(db: Db) {
  const hours = await setting(db, 'nudge_after_hours', 24)
  const today = todayISO()
  // Same day math as escalateOverdue, so the nudge lands a day before the task escalates.
  const cutoff = addDays(today, -Math.ceil(hours / 24))
  const { data: tasks, error } = await db
    .from('tasks')
    .select('id, title, due_on, sensitive, assignee_team_id, person:people!tasks_person_id_fkey(first_name)')
    .eq('status', 'due')
    .not('assignee_team_id', 'is', null)
    .is('nudged_at', null)
    .lt('due_on', cutoff)
  if (error) throw error
  if (!tasks?.length) return { tasks: 0, emails: 0, unreachable: 0 }

  const recipients = await teamRecipients(db, tasks.map((t) => t.assignee_team_id!))
  const perPerson = new Map<string, { r: Recipient; tasks: TaskLine[] }>()
  let unreachable = 0
  for (const t of tasks) {
    const rs = (recipients.get(t.assignee_team_id!) ?? []).filter((r) => r.email)
    if (!rs.length) unreachable++
    const line: TaskLine = { id: t.id, title: t.title, due_on: t.due_on, sensitive: t.sensitive, first: (t.person as { first_name: string | null } | null)?.first_name ?? null }
    for (const r of rs) {
      if (!perPerson.has(r.personId)) perPerson.set(r.personId, { r, tasks: [] })
      perPerson.get(r.personId)!.tasks.push(line)
    }
  }

  const nudged = new Set<string>()
  let emails = 0
  for (const { r, tasks: list } of perPerson.values()) {
    list.sort((a, b) => a.due_on.localeCompare(b.due_on))
    const n = list.length
    const subject = n === 1 ? 'A care task is overdue in KAM Care' : `${n} care tasks are overdue in KAM Care`
    const text =
      `${hello(r)}\n\n${n === 1 ? 'This care task is' : 'These care tasks are'} past due:\n\n${list.map((t) => taskLine(t, today)).join('\n')}` +
      `\n\nOpen your tasks: ${env.siteUrl}/leader` +
      `\n\nIf you can’t get to ${n === 1 ? 'it' : 'one'}, let the pastoral office know so it can be reassigned.${FOOTER}`
    if (await deliver(db, 'task_nudge', r, list.map((t) => t.id), subject, text)) {
      emails++
      for (const t of list) nudged.add(t.id)
    }
  }
  if (nudged.size) await db.from('tasks').update({ nudged_at: new Date().toISOString() }).in('id', [...nudged])
  return { tasks: nudged.size, emails, unreachable }
}

// ─── Sign-in reminder ───────────────────────────────────────────────────────

/**
 * Leaders who hold open tasks but have never signed in can't see them. Reminds those who already
 * have a leader role waiting for their first sign-in; the rest would sign in as members and still
 * see nothing, so they're counted (needsRole) for staff to grant the role on Care teams.
 */
async function sendLoginReminders(db: Db) {
  const days = await setting(db, 'login_reminder_days', 7)

  const { data: tasks, error } = await db
    .from('tasks')
    .select('id, assignee_team_id')
    .in('status', ['scheduled', 'due'])
    .not('assignee_team_id', 'is', null)
  if (error) throw error
  if (!tasks?.length) return { emails: 0, needsRole: 0 }

  const recipients = await teamRecipients(db, tasks.map((t) => t.assignee_team_id!))
  const open = new Map<string, { r: Recipient; taskIds: string[] }>()
  for (const t of tasks) {
    for (const r of recipients.get(t.assignee_team_id!) ?? []) {
      if (!open.has(r.personId)) open.set(r.personId, { r, taskIds: [] })
      open.get(r.personId)!.taskIds.push(t.id)
    }
  }
  const personIds = [...open.keys()]
  if (!personIds.length) return { emails: 0, needsRole: 0 }

  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const [{ data: profiles, error: profileError }, { data: people, error: peopleError }, { data: recent, error: logError }] = await Promise.all([
    db.from('profiles').select('person_id').in('person_id', personIds),
    db.from('people').select('id, granted_role').in('id', personIds),
    db.from('notification_log').select('person_id').eq('kind', 'login_reminder').eq('status', 'sent').gte('sent_at', since).in('person_id', personIds),
  ])
  if (profileError) throw profileError
  if (peopleError) throw peopleError
  if (logError) throw logError

  const signedIn = new Set((profiles ?? []).map((p) => p.person_id))
  const remindedRecently = new Set((recent ?? []).map((l) => l.person_id))
  const granted = new Map((people ?? []).map((p) => [p.id, p.granted_role as string | null]))

  let emails = 0
  let needsRole = 0
  for (const [personId, { r, taskIds }] of open) {
    if (signedIn.has(personId) || !r.email) continue
    if (!LEADER_ROLES.has(granted.get(personId) ?? '')) {
      needsRole++
      continue
    }
    if (remindedRecently.has(personId)) continue
    const n = taskIds.length
    const text =
      `${hello(r)}\n\n${n === 1 ? 'A care task is' : `${n} care tasks are`} waiting for you in KAM Care, but you haven’t signed in yet.` +
      `\n\nSign in at ${env.siteUrl}/login using this email address (${r.email}) so KAM Care knows it’s you. ` +
      `Then you’ll see your tasks at ${env.siteUrl}/leader.${FOOTER}`
    if (await deliver(db, 'login_reminder', r, taskIds, 'Your care tasks are waiting in KAM Care', text)) emails++
  }
  return { emails, needsRole }
}

// ─── Daily send ─────────────────────────────────────────────────────────────

/**
 * Runs from the hourly cron. Once a day, at or after the chosen hour (church time), sends the
 * overdue nudges and sign-in reminders together. If that hour's run is missed, the next hourly run
 * catches up the same day. Skipped entirely until email is configured.
 */
export async function sendDailyNotifications(db: Db, now = new Date()) {
  if (!env.resend.apiKey) return { skipped: 'email_not_configured' }
  const { sendHour, lastSentOn } = await notificationSettings(db)
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: CHURCH_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  if (lastSentOn === today) return { skipped: 'already_sent_today' }
  if (churchHour(now) < sendHour) return { skipped: `waiting_for_${sendHour}h` }
  const nudges = await sendOverdueNudges(db)
  const loginReminders = await sendLoginReminders(db)
  await db.from('app_settings').upsert({ key: DAILY_MARKER, value: today, updated_at: new Date().toISOString() })
  return { nudges, loginReminders }
}
