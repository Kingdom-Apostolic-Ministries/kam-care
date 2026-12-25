'use server'

import { after } from 'next/server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { assertStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { addTasks, openCase, teamBySlug } from '@/lib/care/engine'
import { writeTouchToOneChurch } from '@/lib/onechurch/sync'
import { sendSms } from '@/lib/messaging'
import { textingOn } from '@/lib/texting'
import { addDays, todayISO } from '@/lib/dates'
import { SAFETY_REASON, SENSITIVE_REASONS } from '@/lib/types'
import { env } from '@/lib/env'
import { getLoginStatus } from '@/lib/accounts'
import { ACCEPT_PATH } from '@/app/login/paths'

const uuid = z.guid()
const optionalUuid = z.preprocess((v) => (v === '' || v === null ? undefined : v), uuid.optional())

/** What an Undo button needs to reverse a next-best-action step. */
export type Undo = { kind: 'tasks'; taskIds: string[] } | { kind: 'snooze'; caseId: string; previous: string | null }

export type ActionState = { ok?: string; error?: string; undo?: Undo } | null

const done = (personId: string, ok: string, undo?: Undo): ActionState => {
  revalidatePath(`/admin/members/${personId}`)
  revalidatePath('/admin')
  return undo ? { ok, undo } : { ok }
}
const taskUndo = (tasks: { id: string }[]): Undo => ({ kind: 'tasks', taskIds: tasks.map((t) => t.id) })
const fail = (e: unknown): ActionState => ({ error: e instanceof z.ZodError ? 'Please check the form.' : e instanceof Error ? e.message : 'Something went wrong' })

/** Confirms through RLS that the viewer can see this person (and case, when given). */
async function verify(personId: string, caseId?: string) {
  const v = await assertStaff()
  const sb = await createClient()
  const { data: person } = await sb.from('people').select('id, phone, first_name, campus_id').eq('id', personId).maybeSingle()
  if (!person) throw new Error('Member not found')
  if (caseId) {
    const { data: c } = await sb.from('care_cases').select('id').eq('id', caseId).eq('person_id', personId).maybeSingle()
    if (!c) throw new Error('You do not have access to this care matter')
  }
  return { v, sb, person }
}

export async function sendText(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const personId = uuid.parse(fd.get('personId'))
    const caseId = optionalUuid.parse(fd.get('caseId'))
    const body = z.string().trim().min(1).max(1200).parse(fd.get('body'))
    const { v, sb, person } = await verify(personId, caseId)
    if (!(await textingOn())) return { error: 'Texting is turned off, so nothing was sent.' }
    const { data: consent } = await sb.from('consents').select('texts').eq('person_id', personId).maybeSingle()
    if (consent && !consent.texts) return { error: 'This member has turned off texts from their care team.' }
    if (!person.phone) return { error: 'No mobile number on file.' }

    const status = await sendSms(person.phone, body)
    const { data: touch, error } = await sb
      .from('touches')
      .insert({ person_id: personId, case_id: caseId ?? null, channel: 'text', summary: `Text from ${v.displayName ?? 'care team'}`, body, delivery_status: status, by_user: v.userId })
      .select('id')
      .single()
    if (error) throw error
    after(() => writeTouchToOneChurch(createAdminClient(), touch.id).catch((e) => console.error('write-back failed', e)))
    return done(personId, status === 'sent' ? 'Text sent.' : status === 'not_configured' ? 'Logged. Texting is not set up yet, so nothing was sent.' : 'Text failed to send; it was logged.')
  } catch (e) {
    return fail(e)
  }
}

export async function scheduleCall(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const personId = uuid.parse(fd.get('personId'))
    const caseId = uuid.parse(fd.get('caseId'))
    const { v, sb } = await verify(personId, caseId)
    const { data: c } = await sb.from('care_cases').select('owner_team_id, sensitive').eq('id', caseId).single()
    const added = await addTasks(createAdminClient(), caseId, personId, [{ title: 'Follow-up call', task_type: 'call', team_id: c?.owner_team_id, due_on: addDays(todayISO(), 2) }], c?.sensitive ?? false, v.userId)
    return done(personId, 'Call scheduled for 2 days from now.', taskUndo(added))
  } catch (e) {
    return fail(e)
  }
}

export async function referCounseling(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const personId = uuid.parse(fd.get('personId'))
    const caseId = uuid.parse(fd.get('caseId'))
    const { v } = await verify(personId, caseId)
    const db = createAdminClient()
    const team = await teamBySlug(db, 'counseling-services')
    const added = await addTasks(db, caseId, personId, [{ title: 'Counseling referral', subtitle: 'Only if they agree', task_type: 'referral', team_id: team, due_on: addDays(todayISO(), 3) }], true, v.userId)
    return done(personId, 'Referred to Counseling Services.', taskUndo(added))
  } catch (e) {
    return fail(e)
  }
}

export async function snoozeCase(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const personId = uuid.parse(fd.get('personId'))
    const caseId = uuid.parse(fd.get('caseId'))
    const { sb } = await verify(personId, caseId)
    const { data: before } = await sb.from('care_cases').select('snoozed_until, sensitive_reason').eq('id', caseId).single()
    if (before?.sensitive_reason === SAFETY_REASON) return { error: 'A safety concern can’t be snoozed. Call today, or ask another pastor to.' }
    await sb.from('care_cases').update({ snoozed_until: addDays(todayISO(), 3) }).eq('id', caseId)
    return done(personId, 'Snoozed for 3 days.', { kind: 'snooze', caseId, previous: before?.snoozed_until ?? null })
  } catch (e) {
    return fail(e)
  }
}

/** One-click "check in again in a week": a check-in call for the member's leader, due in 7 days. */
export async function checkInNextWeek(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const personId = uuid.parse(fd.get('personId'))
    const caseId = optionalUuid.parse(fd.get('caseId'))
    const teamId = optionalUuid.parse(fd.get('teamId'))
    const { v, sb } = await verify(personId, caseId)
    const due = addDays(todayISO(), 7)
    const db = createAdminClient()
    const task = {
      title: '1-week check-in', instructions: 'See how they are doing since last week. Listen first.', task_type: 'call', due_on: due,
    }
    if (caseId) {
      const { data: c } = await sb.from('care_cases').select('owner_team_id, sensitive').eq('id', caseId).single()
      const team = c?.owner_team_id ?? teamId
      if (!team) return { error: 'Choose a care leader first.' }
      const added = await addTasks(db, caseId, personId, [{ ...task, team_id: team }], c?.sensitive ?? false, v.userId)
      return done(personId, 'Check-in set for one week from today.', taskUndo(added))
    } else {
      if (!teamId) return { error: 'Choose a care leader first.' }
      await openCase(db, {
        personId, whyFlagged: `1-week check-in set by ${v.displayName ?? 'staff'}.`, urgency: 'normal', sensitive: false,
        sensitiveReason: null, sensitiveVisibility: 'pastors_and_staff', channels: ['call'], actionTitle: '1-week check-in',
        ownerTeamId: teamId, dueOn: due, flaggedBy: v.userId, tasks: [{ ...task, team_id: teamId }],
      })
    }
    return done(personId, 'Check-in set for one week from today.')
  } catch (e) {
    return fail(e)
  }
}

const followUpSchema = z.object({
  personId: uuid,
  caseId: optionalUuid,
  taskType: z.enum(['call', 'text', 'visit', 'card', 'coffee', 'intake', 'referral']),
  teamId: uuid,
  due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  instructions: z.string().trim().max(1000).optional(),
  sensitive: z.literal('on').optional(),
  visibility: z.enum(['pastors', 'pastors_and_staff']).optional(),
  reason: z.enum(SENSITIVE_REASONS).optional(),
})

const TASK_TITLES: Record<string, string> = {
  call: 'Phone call', text: 'Text', visit: 'Home visit', card: 'Card', coffee: 'Coffee', intake: 'Benevolence intake', referral: 'Referral',
}

const undoSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('tasks'), taskIds: z.array(uuid).min(1).max(20) }),
  z.object({ kind: z.literal('snooze'), caseId: uuid, previous: z.iso.date().nullable() }),
])

/**
 * Reverses a next-best-action step: removes tasks it added (only ones you created that nobody has
 * worked yet) or puts a snooze back how it was.
 */
export async function undoNextAction(personId: string, input: Undo): Promise<ActionState> {
  try {
    const pid = uuid.parse(personId)
    const undo = undoSchema.parse(input)
    if (undo.kind === 'snooze') {
      const { sb } = await verify(pid, undo.caseId)
      await sb.from('care_cases').update({ snoozed_until: undo.previous }).eq('id', undo.caseId)
      return done(pid, 'Undone. Back in the queue.')
    }
    const { v, sb } = await verify(pid)
    // Read through RLS so only tasks this viewer can see are touched; staff can't delete tasks, so the admin client does.
    const { data: tasks } = await sb.from('tasks').select('id, status, notified_at').in('id', undo.taskIds)
      .eq('person_id', pid).eq('created_by', v.userId).in('status', ['scheduled', 'due'])
    if (!tasks?.length) return { error: 'Nothing to undo. The task was already worked or removed.' }
    const { error } = await createAdminClient().from('tasks').delete().in('id', tasks.map((t) => t.id))
    if (error) throw error
    const texted = tasks.some((t) => t.notified_at)
    return done(pid, texted ? 'Undone. The leader was already told about it, so let them know it’s off.' : 'Undone.')
  } catch (e) {
    return fail(e)
  }
}

export async function assignFollowUp(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const input = followUpSchema.parse(Object.fromEntries(fd))
    const { v, sb } = await verify(input.personId, input.caseId)
    const sensitive = input.sensitive === 'on'
    if (sensitive && input.visibility === 'pastors' && v.role !== 'pastor' && input.caseId) {
      return { error: 'Only pastors can limit a matter to pastors only.' }
    }
    let caseId = input.caseId ?? null
    if (caseId && sensitive) {
      await sb.from('care_cases').update({ sensitive: true, sensitive_visibility: input.visibility ?? 'pastors', sensitive_reason: input.reason ?? null }).eq('id', caseId)
    }
    const db = createAdminClient()
    const task = {
      title: TASK_TITLES[input.taskType], instructions: input.instructions || null, task_type: input.taskType,
      team_id: input.teamId, due_on: input.due, sensitive,
    }
    if (!caseId) {
      const res = await openCase(db, {
        personId: input.personId, whyFlagged: input.instructions || `${TASK_TITLES[input.taskType]} assigned by ${v.displayName ?? 'staff'}.`,
        urgency: 'normal', sensitive, sensitiveReason: input.reason ?? null, sensitiveVisibility: input.visibility ?? 'pastors',
        channels: [input.taskType === 'text' ? 'text' : input.taskType === 'visit' || input.taskType === 'coffee' ? 'visit' : input.taskType === 'card' ? 'card' : 'call'],
        actionTitle: TASK_TITLES[input.taskType], ownerTeamId: input.teamId, dueOn: input.due, flaggedBy: v.userId, tasks: [task],
      })
      caseId = res.id
    } else {
      await addTasks(db, caseId, input.personId, [task], sensitive, v.userId)
    }
    return done(input.personId, `Assigned. The leader gets ${(await textingOn()) ? 'a text' : 'an email'} with the task, not the member’s file.`)
  } catch (e) {
    return fail(e)
  }
}

export async function changeAccess(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const personId = uuid.parse(fd.get('personId'))
    const caseId = uuid.parse(fd.get('caseId'))
    const visibility = z.enum(['pastors', 'pastors_and_staff', 'none']).parse(fd.get('visibility'))
    const { v, sb } = await verify(personId, caseId)
    if (v.role !== 'pastor') return { error: 'Only pastors can change who sees a sensitive matter.' }
    await sb
      .from('care_cases')
      .update(visibility === 'none' ? { sensitive: false, sensitive_visibility: null } : { sensitive: true, sensitive_visibility: visibility })
      .eq('id', caseId)
    await sb.from('access_log').insert({ user_id: v.userId, person_id: personId, case_id: caseId, action: `change_access:${visibility}` })
    return done(personId, 'Access updated.')
  } catch (e) {
    return fail(e)
  }
}

/** Sets or clears the leader this member's follow-up goes to by default. */
export async function setPrimaryLeader(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const personId = uuid.parse(fd.get('personId'))
    const teamId = optionalUuid.parse(fd.get('teamId')) ?? null
    const { sb } = await verify(personId)
    if (teamId) {
      const { data: team } = await sb.from('care_teams').select('id').eq('id', teamId).eq('active', true).maybeSingle()
      if (!team) return { error: 'That leader is no longer on Care teams.' }
    }
    const { error } = await createAdminClient().from('person_care').upsert({ person_id: personId, primary_team_id: teamId }, { onConflict: 'person_id' })
    if (error) throw error
    revalidatePath('/admin/teams')
    return done(personId, 'Saved.')
  } catch (e) {
    return fail(e)
  }
}

export async function addPastoralNote(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const personId = uuid.parse(fd.get('personId'))
    const body = z.string().trim().min(1).max(4000).parse(fd.get('body'))
    const { v, sb } = await verify(personId)
    if (v.role !== 'pastor') return { error: 'Pastors only.' }
    const { error } = await sb.from('pastoral_notes').insert({ person_id: personId, body, author: v.userId })
    if (error) throw error
    return done(personId, 'Note saved. Pastoral notes stay in KAM Care.')
  } catch (e) {
    return fail(e)
  }
}

const flagSchema = z.object({
  personId: uuid,
  why: z.string().trim().min(3).max(500),
  urgency: z.enum(['urgent', 'high', 'normal']),
  teamId: uuid,
  sensitive: z.literal('on').optional(),
  reason: z.enum(SENSITIVE_REASONS).optional(),
})

export async function flagForCare(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const input = flagSchema.parse(Object.fromEntries(fd))
    const { v } = await verify(input.personId)
    const due = input.urgency === 'normal' ? addDays(todayISO(), 2) : todayISO()
    const sensitive = input.sensitive === 'on'
    await openCase(createAdminClient(), {
      personId: input.personId, whyFlagged: input.why, urgency: input.urgency, sensitive, sensitiveReason: input.reason ?? null,
      sensitiveVisibility: v.role === 'pastor' ? 'pastors' : 'pastors_and_staff',
      channels: ['call'], actionTitle: 'Call', actionDetail: 'Check in. Listen first.', ownerTeamId: input.teamId, dueOn: due, flaggedBy: v.userId,
      tasks: [{ title: 'Check-in call', task_type: 'call', team_id: input.teamId, due_on: due }],
    })
    return done(input.personId, 'Flagged for care.')
  } catch (e) {
    return fail(e)
  }
}

// ─── Sign-in access ─────────────────────────────────────────────────────────
// Emails go out through Supabase Auth's mail settings. The email templates link to /auth/confirm,
// which asks the person to press a button before using the link (so mail scanners can't use it up).

const acceptUrl = () => `${env.siteUrl}${ACCEPT_PATH}`

async function logAccess(userId: string, personId: string, action: string) {
  await createAdminClient().from('access_log').insert({ user_id: userId, person_id: personId, action })
}

function emailError(message: string) {
  if (/rate limit/i.test(message)) return 'Too many sign-in emails were sent in the last hour. Try again later.'
  return message
}

export async function inviteToKamCare(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const personId = uuid.parse(fd.get('personId'))
    const { v, sb } = await verify(personId)
    const { data: p } = await sb.from('people').select('email, first_name, last_name').eq('id', personId).single()
    const email = p?.email?.trim().toLowerCase()
    if (!email || !z.email().safeParse(email).success) return { error: 'Add an email address for them in OneChurch first.' }

    const status = await getLoginStatus(personId, email)
    if (status.state === 'active') return { error: `They already have a sign-in (${status.email}). Send a password reset instead.` }

    const admin = createAdminClient()
    const { error } = await admin.auth.admin.inviteUserByEmail(status.email ?? email, {
      redirectTo: acceptUrl(),
      data: { full_name: [p?.first_name, p?.last_name].filter(Boolean).join(' ') || undefined },
    })
    if (error && /already been registered/i.test(error.message)) {
      // An earlier invite link was opened (often by a mail scanner) but no password was set.
      // A password reset email gets them to the same "choose a password" step.
      const { error: resetError } = await admin.auth.resetPasswordForEmail(status.email ?? email, { redirectTo: acceptUrl() })
      if (resetError) return { error: emailError(resetError.message) }
    } else if (error) {
      return { error: emailError(error.message) }
    }
    await logAccess(v.userId, personId, 'invite_login')
    return done(personId, `Invite sent to ${status.email ?? email}.`)
  } catch (e) {
    return fail(e)
  }
}

export async function sendPasswordReset(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const personId = uuid.parse(fd.get('personId'))
    const { v, sb } = await verify(personId)
    const { data: p } = await sb.from('people').select('email').eq('id', personId).single()
    const status = await getLoginStatus(personId, p?.email ?? null)
    if (status.state === 'none') return { error: 'They don’t have a sign-in yet. Send an invite instead.' }

    // Service-role client: the link works on any device, not just this browser.
    const { error } = await createAdminClient().auth.resetPasswordForEmail(status.email, { redirectTo: acceptUrl() })
    if (error) return { error: emailError(error.message) }
    await logAccess(v.userId, personId, 'send_password_reset')
    return done(personId, `Password reset sent to ${status.email}.`)
  } catch (e) {
    return fail(e)
  }
}

/**
 * A member signed up with a mistyped email, so no confirmation email could reach them.
 * Moves that sign-in to their OneChurch email and links it to them.
 *
 * Whoever chose the old password may not be the member (someone could call in claiming a typo),
 * so the password is wiped and a reset goes to the OneChurch inbox: only its owner can get in.
 */
export async function fixMistypedSignIn(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const personId = uuid.parse(fd.get('personId'))
    const typed = z.email().parse(String(fd.get('typedEmail') ?? '').trim().toLowerCase())
    const { v, sb } = await verify(personId)
    if (!v.isAdmin) return { error: 'Only admins can move a sign-in.' }

    const { data: p } = await sb.from('people').select('email, campus_id').eq('id', personId).single()
    const target = p?.email?.trim().toLowerCase()
    if (!target || !z.email().safeParse(target).success) return { error: 'Add their correct email in OneChurch first.' }
    if (typed === target) return { error: 'That is already their OneChurch email. Send an invite or password reset instead.' }

    const status = await getLoginStatus(personId, target)
    if (status.state !== 'none') return { error: `They already have a sign-in (${status.email}). Send a password reset instead.` }

    const admin = createAdminClient()
    const { data: rows } = await admin.rpc('login_for_email', { p_email: typed })
    const u = rows?.[0]
    if (!u) return { error: `No sign-in uses ${typed}. Check the spelling with them.` }
    if (u.other_providers) return { error: 'That sign-in uses Google or another provider, so its email can’t be changed here.' }
    const { data: profile } = await admin.from('profiles').select('person_id').eq('user_id', u.user_id).maybeSingle()
    if (profile?.person_id && profile.person_id !== personId) return { error: 'That sign-in belongs to someone else in OneChurch.' }

    const { error } = await admin.auth.admin.updateUserById(u.user_id, {
      email: target,
      email_confirm: true,
      password: crypto.randomUUID() + crypto.randomUUID(),
    })
    if (error) return { error: error.message }

    await admin.from('profiles').upsert({ user_id: u.user_id, person_id: personId, match_status: 'matched', campus_id: p?.campus_id ?? null }, { onConflict: 'user_id' })
    await admin.from('match_reviews').update({ status: 'resolved', resolved_by: v.userId }).eq('user_id', u.user_id).eq('status', 'open')
    await logAccess(v.userId, personId, `fix_signin_email:${typed}`)

    const { error: resetError } = await admin.auth.resetPasswordForEmail(target, { redirectTo: acceptUrl() })
    if (resetError) return done(personId, `Sign-in moved to ${target}, but the email to choose a password didn’t send (${emailError(resetError.message)}). Use “Send password reset” to try again.`)
    return done(personId, `Sign-in moved from ${typed} to ${target}. They’ll get an email there to choose a new password.`)
  } catch (e) {
    return fail(e)
  }
}

/**
 * Admins: permanently deletes a member and everything KAM Care holds about them (care history,
 * check-ins, notes) plus their sign-in. OneChurch is untouched; the sync is told to skip them,
 * so they aren't re-created tonight.
 */
export async function deleteMember(_: ActionState, fd: FormData): Promise<ActionState> {
  let personId: string
  try {
    personId = uuid.parse(fd.get('personId'))
    const { v, person } = await verify(personId)
    if (!v.isAdmin) return { error: 'Only admins can delete members.' }
    if (v.personId === personId) return { error: 'You can’t delete yourself.' }
    const typed = String(fd.get('confirm') ?? '').trim().toLowerCase()
    if (typed !== person.first_name.trim().toLowerCase()) return { error: `Type ${person.first_name} to confirm.` }

    const admin = createAdminClient()
    const [{ data: p }, { data: logins }] = await Promise.all([
      admin.from('people').select('oc_person_id, display_name').eq('id', personId).single(),
      admin.from('profiles').select('user_id, is_admin').eq('person_id', personId),
    ])
    if (logins?.some((l) => l.is_admin)) return { error: 'This person is an admin. Remove their admin access first.' }

    if (p?.oc_person_id) {
      const { error } = await admin.from('removed_people').upsert({ oc_person_id: p.oc_person_id, name: p.display_name, removed_by: v.userId })
      if (error) throw error
    }
    // Person first: their own cases, touches and notes cascade away, so nothing of theirs still
    // points at the sign-in when it's deleted.
    const { error } = await admin.from('people').delete().eq('id', personId)
    if (error) throw error
    for (const l of logins ?? []) {
      // A leader's work on other members still references their sign-in and blocks deleting it.
      // The sign-in is then left unlinked, which only reaches the "we couldn't match you" page.
      const { error: authError } = await admin.auth.admin.deleteUser(l.user_id)
      if (authError) console.error('delete member: sign-in kept', l.user_id, authError.message)
    }
  } catch (e) {
    return fail(e)
  }
  revalidatePath('/admin/members')
  revalidatePath('/admin')
  redirect('/admin/members')
}
