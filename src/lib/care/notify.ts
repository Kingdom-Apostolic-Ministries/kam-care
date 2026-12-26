import 'server-only'
import { AsyncLocalStorage } from 'node:async_hooks'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { CHURCH_TZ, addDays, daysBetween, dueLabel, fmtLong, todayISO } from '@/lib/dates'
import { env } from '@/lib/env'
import { sendEmail, sendSms, type DeliveryStatus } from '@/lib/messaging'
import { SAFETY_REASON } from '@/lib/types'
import { isSafetyCall, levelTwoTasks, membershipPastors, SAFETY_CALL_LEVEL } from '@/lib/care/membership-pastor'
import { personRecipients, teamRecipients, type Recipient } from '@/lib/care/recipients'

/**
 * Notifications to care leaders, by email (Resend) and, once Twilio is set up, by text.
 *   - New assignment: right away, when a task is created due within two days, comes due, or is reassigned.
 *   - Morning email: once a day at `notify_send_hour` (church time), one email per leader listing
 *     overdue, due today, new and upcoming tasks. Sent only when something needs action.
 *   - Sign-in reminder: leaders who hold open tasks but have never signed in, every `login_reminder_days`,
 *     on days they get no morning email (the morning email carries the same sign-in line).
 *   - Membership pastor email: with the morning emails, each campus's level 2 tasks in one email to its
 *     membership pastor, where that campus is switched on (membership-pastor.ts).
 * Admins set the send time on Message templates. Every message is written to notification_log.
 * Private (sensitive) tasks never put the member's name or the task in a message. A pastor's call
 * for a safety concern says URGENT, and still not who or why.
 */
type Db = SupabaseClient<Database>
type Kind = 'task_assigned' | 'daily_digest' | 'login_reminder' | 'membership_pastor'
type TaskLine = { id: string; title: string; due_on: string; sensitive: boolean; first: string | null; urgent?: boolean }

const LEADER_ROLES = new Set(['care_leader', 'staff', 'pastor'])

/** Daily send time (hour, church time) when none is set, and the hours staff may choose from. */
export const DEFAULT_SEND_HOUR = 9
export const SEND_HOURS = { min: 5, max: 21 }
const DAILY_MARKER = 'notify_daily_sent_on'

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
    .in('key', ['notify_send_hour', 'login_reminder_days', DAILY_MARKER])
  const v = new Map((data ?? []).map((r) => [r.key, r.value]))
  const num = (k: string, d: number) => (typeof v.get(k) === 'number' ? (v.get(k) as number) : d)
  return {
    sendHour: num('notify_send_hour', DEFAULT_SEND_HOUR),
    loginReminderDays: num('login_reminder_days', 7),
    lastSentOn: typeof v.get(DAILY_MARKER) === 'string' ? (v.get(DAILY_MARKER) as string) : null,
  }
}

/** "due today", "due tomorrow", "due Fri", "3 days overdue". */
export function dueText(dueOn: string, today = todayISO()) {
  const late = daysBetween(dueOn, today)
  if (late > 0) return late === 1 ? '1 day overdue' : `${late} days overdue`
  const label = dueLabel(dueOn, today)
  return `due ${label === 'Today' || label === 'Tomorrow' ? label.toLowerCase() : label}`
}

/** One line per task. A private task says only that it is private. */
export function taskLine(t: TaskLine, today = todayISO()) {
  const what = t.urgent ? 'URGENT: a private call' : t.sensitive ? 'A private care task' : `${t.title}${t.first ? ` for ${t.first}` : ''}`
  return `• ${what} (${dueText(t.due_on, today)})`
}

const FOOTER = '\n\nYou’re getting this because you serve on a KAM Care team.'
const hello = (r: Recipient) => `Hi${r.firstName ? ` ${r.firstName}` : ''},`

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

const quietJobs = new AsyncLocalStorage<true>()

/**
 * Runs a scheduled job (the 6 AM engine, the 2 AM reconcile) without new-task alerts, so nobody is
 * emailed in the night or early morning. Its tasks appear in the morning email ("Due today" or
 * "New since yesterday"). Tasks from people's actions, like forms, safety concerns and reassignments, still alert.
 */
export function withoutTaskAlerts<T>(job: () => Promise<T>): Promise<T> {
  return quietJobs.run(true, job)
}

/**
 * Tells everyone behind the task's care team that it's theirs. Stamps notified_at only when a
 * message was actually delivered, so the next chance (the task coming due, or a reassignment)
 * tries again instead of the task looking notified when nobody heard.
 */
export async function notifyTaskAssigned(db: Db, taskId: string) {
  if (quietJobs.getStore()) return false
  const { data: task } = await db
    .from('tasks')
    .select('id, title, due_on, status, sensitive, assignee_team_id, notified_at, task_type, escalation_level, person:people!tasks_person_id_fkey(first_name), case:care_cases!tasks_case_id_fkey(sensitive_reason)')
    .eq('id', taskId)
    .single()
  if (!task?.assignee_team_id || task.notified_at) return false
  if (task.status !== 'scheduled' && task.status !== 'due') return false

  const recipients = (await teamRecipients(db, [task.assignee_team_id])).get(task.assignee_team_id) ?? []
  if (!recipients.length) return false

  const first = (task.person as { first_name: string | null } | null)?.first_name ?? null
  const line = taskLine({ id: task.id, title: task.title, due_on: task.due_on, sensitive: task.sensitive, first })
  const urgent = isSafetyCall(task)
  const subject = urgent ? 'URGENT: call needed today in KAM Care' : task.sensitive ? 'New private care task in KAM Care' : `New care task: ${task.title}${first ? ` for ${first}` : ''}`
  const sms = urgent
    ? `URGENT from KAM Care: someone needs a call from you today. Open it now: ${env.siteUrl}/leader`
    : task.sensitive
    ? `KAM Care: a private care task was assigned to you. Open your tasks: ${env.siteUrl}/leader`
    : `KAM Care: ${task.title} for ${first ?? 'a member'}, ${dueText(task.due_on)}. Open your tasks: ${env.siteUrl}/leader`

  const results = await Promise.all(
    recipients.map((r) =>
      deliver(
        db, 'task_assigned', r, [task.id], subject,
        urgent
          ? `${hello(r)}\n\nSomeone needs a call from you today. Please don’t wait.\n\nOpen it now to see who and why: ${env.siteUrl}/leader\n\nIf you can’t call today, ask another pastor to.${FOOTER}`
          : `${hello(r)}\n\nYou have a new care task in KAM Care:\n\n${line}\n\nOpen your tasks: ${env.siteUrl}/leader${FOOTER}`,
        sms,
      ),
    ),
  )
  if (!results.some(Boolean)) return false
  await db.from('tasks').update({ notified_at: new Date().toISOString() }).eq('id', taskId)
  return true
}

/** Tries again with urgent safety alerts nobody received, because the email or text failed. */
export async function resendSafetyAlerts(db: Db) {
  const { data, error } = await db
    .from('tasks')
    .select('id, task_type, escalation_level, case:care_cases!tasks_case_id_fkey!inner(sensitive_reason, status)')
    .is('notified_at', null).eq('status', 'due').eq('task_type', 'call').eq('escalation_level', SAFETY_CALL_LEVEL)
    .eq('case.sensitive_reason', SAFETY_REASON).eq('case.status', 'open')
    .order('created_at').limit(50)
  if (error) throw error
  let sent = 0
  for (const t of data) if (await notifyTaskAssigned(db, t.id)) sent++
  return { waiting: data.length, sent }
}

// ─── Morning email ──────────────────────────────────────────────────────────

type DigestTask = TaskLine & { status: string; isNew: boolean }

/** One section of the morning email; Coming up is capped so the email stays short. */
function section(title: string, list: DigestTask[], today: string, cap = Infinity) {
  if (!list.length) return ''
  const shown = list.slice(0, cap).map((t) => taskLine(t, today))
  if (list.length > cap) shown.push(`• …and ${list.length - cap} more`)
  return `\n\n${title} (${list.length})\n${shown.join('\n')}`
}

/**
 * Each morning, one email per leader listing their care tasks: overdue, due today, new since
 * yesterday, and coming up this week. Sent only when something is overdue, due today or new.
 * Leaders who haven't signed in get the same email with a sign-in line; on days with nothing
 * to act on they get the weekly sign-in reminder instead. People with no leader role would sign in
 * as members and still see nothing, so they're counted (needsRole) for staff to fix on Care teams.
 */
async function sendMorningEmails(db: Db, now: Date) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: CHURCH_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  const weekOut = addDays(today, 7)
  const since = new Date(now.getTime() - 24 * 3_600_000).toISOString()
  const { loginReminderDays } = await notificationSettings(db)

  const { data: tasks, error } = await db
    .from('tasks')
    .select('id, title, due_on, status, sensitive, assignee_team_id, created_at, notified_at, task_type, escalation_level, person:people!tasks_person_id_fkey(first_name), case:care_cases!tasks_case_id_fkey(sensitive_reason)')
    .in('status', ['scheduled', 'due'])
    .not('assignee_team_id', 'is', null)
  if (error) throw error
  const empty = { emails: 0, loginReminders: 0, overdueReminded: 0, unreachable: 0, needsRole: 0 }
  if (!tasks?.length) return empty

  const recipients = await teamRecipients(db, tasks.map((t) => t.assignee_team_id!))
  const perPerson = new Map<string, { r: Recipient; tasks: DigestTask[] }>()
  for (const t of tasks) {
    const line: DigestTask = {
      id: t.id, title: t.title, due_on: t.due_on, sensitive: t.sensitive, status: t.status, urgent: isSafetyCall(t),
      first: (t.person as { first_name: string | null } | null)?.first_name ?? null,
      isNew: t.created_at >= since || (!!t.notified_at && t.notified_at >= since),
    }
    for (const r of recipients.get(t.assignee_team_id!) ?? []) {
      if (!perPerson.has(r.personId)) perPerson.set(r.personId, { r, tasks: [] })
      perPerson.get(r.personId)!.tasks.push(line)
    }
  }
  const personIds = [...perPerson.keys()]
  if (!personIds.length) return { ...empty, unreachable: tasks.filter((t) => t.due_on < today).length }

  const remindSince = new Date(now.getTime() - loginReminderDays * 86_400_000).toISOString()
  const [{ data: profiles, error: profileError }, { data: people, error: peopleError }, { data: recent, error: logError }] = await Promise.all([
    db.from('profiles').select('person_id, role').in('person_id', personIds),
    db.from('people').select('id, granted_role').in('id', personIds),
    db.from('notification_log').select('person_id').eq('kind', 'login_reminder').eq('status', 'sent').gte('sent_at', remindSince).in('person_id', personIds),
  ])
  if (profileError) throw profileError
  if (peopleError) throw peopleError
  if (logError) throw logError

  // Signed in with a leader role, or a leader role waiting for the first sign-in.
  const signedIn = new Map<string, boolean>()
  for (const p of profiles ?? []) if (p.person_id) signedIn.set(p.person_id, signedIn.get(p.person_id) || LEADER_ROLES.has(p.role))
  const granted = new Map((people ?? []).map((p) => [p.id, p.granted_role as string | null]))
  const remindedRecently = new Set((recent ?? []).map((l) => l.person_id))

  const reached = new Set<string>()
  const overdueReminded = new Set<string>()
  let emails = 0
  let loginReminders = 0
  let needsRole = 0
  const dateLine = fmtLong(now)

  for (const [personId, { r, tasks: list }] of perPerson) {
    if (!r.email) continue
    const hasSignIn = signedIn.has(personId)
    const canSee = hasSignIn ? signedIn.get(personId)! : LEADER_ROLES.has(granted.get(personId) ?? '')
    if (!canSee) {
      needsRole++
      continue
    }
    list.sort((a, b) => a.due_on.localeCompare(b.due_on))
    const overdue = list.filter((t) => t.due_on < today)
    const dueToday = list.filter((t) => t.due_on === today)
    const fresh = list.filter((t) => t.due_on > today && t.isNew)
    const upcoming = list.filter((t) => t.due_on > today && t.due_on <= weekOut && !t.isNew)

    if (!overdue.length && !dueToday.length && !fresh.length) {
      // Nothing to act on today. Someone who hasn't signed in still gets the weekly reminder.
      if (hasSignIn || remindedRecently.has(personId)) continue
      const n = list.length
      const text =
        `${hello(r)}\n\n${n === 1 ? 'A care task is' : `${n} care tasks are`} waiting for you in KAM Care, but you haven’t signed in yet.` +
        `\n\nSign in at ${env.siteUrl}/login using this email address (${r.email}) so KAM Care knows it’s you. ` +
        `Then you’ll see your tasks at ${env.siteUrl}/leader.${FOOTER}`
      if (await deliver(db, 'login_reminder', r, list.map((t) => t.id), 'Your care tasks are waiting in KAM Care', text)) loginReminders++
      continue
    }

    const counts = [
      overdue.length && `${overdue.length} overdue`,
      dueToday.length && `${dueToday.length} due today`,
      fresh.length && `${fresh.length} new`,
    ].filter(Boolean)
    const signInLine = hasSignIn
      ? ''
      : `\n\nYou haven’t signed in yet. Sign in at ${env.siteUrl}/login using this email address (${r.email}) to see these tasks.`
    const text =
      `${hello(r)}\n\nHere’s your care list for ${dateLine}.${signInLine}` +
      section('Overdue', overdue, today) +
      section('Due today', dueToday, today) +
      section('New since yesterday', fresh, today) +
      section('Coming up this week', upcoming, today, 5) +
      `\n\nOpen your tasks: ${env.siteUrl}/leader` +
      (overdue.length ? `\n\nIf you can’t get to one, let the pastoral office know so it can be reassigned.` : '') +
      FOOTER
    const ids = [...overdue, ...dueToday, ...fresh, ...upcoming].map((t) => t.id)
    if (await deliver(db, 'daily_digest', r, ids, `${[...overdue, ...dueToday].some((t) => t.urgent) ? 'URGENT · ' : ''}KAM Care: ${counts.join(', ')}`, text)) {
      emails++
      for (const t of list) reached.add(t.id)
      for (const t of overdue) overdueReminded.add(t.id)
    }
  }

  if (overdueReminded.size) await db.from('tasks').update({ nudged_at: new Date().toISOString() }).in('id', [...overdueReminded])
  const unreachable = tasks.filter((t) => t.due_on < today && !reached.has(t.id)).length
  return { emails, loginReminders, overdueReminded: overdueReminded.size, unreachable, needsRole }
}

// ─── Level 2: membership pastors ────────────────────────────────────────────

/**
 * One email per membership pastor listing their campus's level 2 tasks. Their own late tasks go to the
 * rest of the pastoral office instead, and so does everything if they can no longer be emailed.
 */
export async function sendMembershipPastorEmails(db: Db) {
  const tasks = await levelTwoTasks(db)
  if (!tasks.length) return { emails: 0, tasks: 0 }
  const { data: officeTeam, error } = await db.from('care_teams').select('id').eq('slug', 'pastoral-office').maybeSingle()
  if (error) throw error
  const pastors = await membershipPastors(db)
  const [people, officeMap] = await Promise.all([
    personRecipients(db, [...pastors.values()].flatMap((p) => p.personId ?? [])),
    teamRecipients(db, officeTeam ? [officeTeam.id] : []),
  ])
  const office = (officeTeam ? officeMap.get(officeTeam.id) ?? [] : []).filter((r) => r.email)

  const lists = new Map<string, { r: Recipient; tasks: typeof tasks }>()
  for (const t of tasks) {
    const personId = pastors.get(t.campusId)?.personId
    const pastor = personId ? people.get(personId) : undefined
    const others = office.filter((r) => r.personId !== personId)
    const to = pastor?.email && !(t.own && others.length) ? [pastor] : others
    for (const r of to) {
      if (!lists.has(r.personId)) lists.set(r.personId, { r, tasks: [] })
      lists.get(r.personId)!.tasks.push(t)
    }
  }

  let emails = 0
  for (const { r, tasks: list } of lists.values()) {
    const lines = list.map((t) => `${taskLine(t)} · ${!t.teamName ? 'nobody assigned' : t.nobody ? `${t.teamName} has nobody to remind` : `with ${t.teamName}`}`)
    const subject = `${list.some((t) => t.urgent) ? 'URGENT · ' : ''}KAM Care: ${list.length === 1 ? '1 task needs' : `${list.length} tasks need`} a membership pastor`
    const text =
      `${hello(r)}\n\nThese care tasks are late, or have nobody to do them. Each stays where it is until you reassign it.` +
      `\n\n${lines.join('\n')}\n\nCall, or give one to someone else: ${env.siteUrl}/admin/teams/late` +
      '\n\nYou’re getting this because you’re a membership pastor or serve in the pastoral office.'
    if (await deliver(db, 'membership_pastor', r, list.map((t) => t.id), subject, text)) emails++
  }
  return { emails, tasks: tasks.length }
}

/** Gives a late task to someone else with a new due date, so it starts again at level 1, and alerts them. */
export async function reassignLateTask(sb: Db, taskId: string, teamId: string, dueOn: string, alerts: Db = sb): Promise<{ ok?: true; error?: string }> {
  const today = todayISO()
  if (dueOn < today) return { error: 'Pick a due date of today or later.' }
  const { data: team, error: teamError } = await sb.from('care_teams').select('id').eq('id', teamId).eq('active', true).maybeSingle()
  if (teamError) throw teamError
  if (!team) return { error: 'That leader is no longer on Care teams.' }
  // It would come straight back to level 2.
  if (!(await teamRecipients(alerts, [teamId])).get(teamId)?.some((r) => r.email)) return { error: 'That team has nobody to remind. Pick someone else, or add a member under Care teams.' }
  const { data: t, error: readError } = await sb.from('tasks').select('escalation_level').eq('id', taskId).maybeSingle()
  if (readError) throw readError
  const { data: moved, error } = await sb.from('tasks').update({
    assignee_team_id: teamId, due_on: dueOn, status: dueOn <= today ? 'due' : 'scheduled', notified_at: null, escalated_at: null,
    // The call for a safety concern stays urgent, whoever makes it.
    escalation_level: t?.escalation_level === SAFETY_CALL_LEVEL ? SAFETY_CALL_LEVEL : 1,
  }).eq('id', taskId).in('status', ['scheduled', 'due']).select('id')
  if (error) throw error
  if (!moved.length) return { error: 'This task was already finished, or you can’t change it.' }
  await notifyTaskAssigned(alerts, taskId)
  return { ok: true }
}

// ─── Daily send ─────────────────────────────────────────────────────────────

/**
 * Runs from the hourly cron. Once a day, at or after the chosen hour (church time), sends the
 * morning emails. If that hour's run is missed, the next hourly run catches up the same day.
 * Skipped entirely until email is configured.
 */
export async function sendDailyNotifications(db: Db, now = new Date()) {
  if (!env.resend.apiKey) return { skipped: 'email_not_configured' }
  const { sendHour, lastSentOn } = await notificationSettings(db)
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: CHURCH_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  if (lastSentOn === today) return { skipped: 'already_sent_today' }
  if (churchHour(now) < sendHour) return { skipped: `waiting_for_${sendHour}h` }
  const morning = await sendMorningEmails(db, now)
  // A problem here mustn't undo the morning emails, or they'd all go out again next hour.
  const membershipPastorEmails = await sendMembershipPastorEmails(db).catch((e) => {
    console.error('[notify] membership pastor emails failed', e)
    return { error: String(e?.message ?? e) }
  })
  await db.from('app_settings').upsert({ key: DAILY_MARKER, value: today, updated_at: new Date().toISOString() })
  return { ...morning, membershipPastorEmails }
}
