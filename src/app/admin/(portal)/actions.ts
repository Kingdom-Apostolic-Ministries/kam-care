'use server'

import { after } from 'next/server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { assertStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { runDailyEngine } from '@/lib/care/engine'
import { notifyTaskAssigned } from '@/lib/care/notify'
import { writeTouchToOneChurch } from '@/lib/onechurch/sync'
import type { Channel, TaskOutcome } from '@/lib/types'
import { todayISO } from '@/lib/dates'

const uuid = z.guid()

/** "Run today's outreach": the same daily pass the cron runs, on demand. */
export async function runOutreach() {
  await assertStaff()
  const db = createAdminClient()
  const { data: run } = await db.from('sync_runs').insert({ kind: 'engine' }).select('id').single()
  try {
    const stats = await runDailyEngine(db)
    if (run) await db.from('sync_runs').update({ finished_at: new Date().toISOString(), ok: true, stats }).eq('id', run.id)
  } catch (e) {
    if (run) await db.from('sync_runs').update({ finished_at: new Date().toISOString(), ok: false, error: String(e) }).eq('id', run.id)
    throw e
  }
  revalidatePath('/admin')
}

/** Changes a case's owner and hands its open tasks (unassigned or held by the old owner) to the new one. */
export async function reassignCase(formData: FormData) {
  await assertStaff()
  const caseId = uuid.parse(formData.get('caseId'))
  const teamId = uuid.parse(formData.get('teamId'))
  const sb = await createClient()
  const { data: c, error } = await sb.from('care_cases').select('id, owner_team_id').eq('id', caseId).single()
  if (error || !c) throw new Error('Case not found')

  const { data: updated, error: updateError } = await sb.from('care_cases').update({ owner_team_id: teamId }).eq('id', caseId).select('id')
  if (updateError) throw updateError
  if (!updated?.length) throw new Error('Not allowed to reassign this case')
  let q = sb.from('tasks').update({ assignee_team_id: teamId, notified_at: null }).eq('case_id', caseId).in('status', ['scheduled', 'due'])
  q = c.owner_team_id ? q.or(`assignee_team_id.is.null,assignee_team_id.eq.${c.owner_team_id}`) : q.is('assignee_team_id', null)
  const { data: moved } = await q.select('id')

  after(async () => {
    const db = createAdminClient()
    for (const t of moved ?? []) await notifyTaskAssigned(db, t.id)
  })
  revalidatePath('/admin')
}

async function logTouch(caseId: string, personId: string, channel: Channel, summary: string, outcome: TaskOutcome | null = null) {
  const v = await assertStaff()
  const sb = await createClient()
  const { data: c } = await sb.from('care_cases').select('id').eq('id', caseId).eq('person_id', personId).single()
  if (!c) throw new Error('Case not found')
  const { data: touch, error } = await sb
    .from('touches')
    .insert({ person_id: personId, case_id: caseId, channel, summary, outcome, by_user: v.userId })
    .select('id')
    .single()
  if (error) throw error
  after(() => writeTouchToOneChurch(createAdminClient(), touch.id).catch((e) => console.error('write-back failed', e)))
  return sb
}

const touchSchema = z.object({ caseId: uuid, personId: uuid, channel: z.enum(['text', 'call', 'visit', 'email', 'app', 'card']), outcome: z.enum(['reached', 'left_message']) })

/** Logged once staff say how a call or email went. Opening the dialer alone isn't contact. */
export async function logQuickTouch(input: z.input<typeof touchSchema>) {
  const { caseId, personId, channel, outcome } = touchSchema.parse(input)
  const summary = channel === 'email' ? 'Email from care queue' : outcome === 'reached' ? 'Call from care queue' : 'Left a message from care queue'
  await logTouch(caseId, personId, channel, summary, outcome)
  revalidatePath('/admin')
}

/**
 * "Mark done": logs the touch, closes the case and its open tasks. With keepLater, only tasks due by
 * today are finished; the case comes back when the next one is due, so grief follow-ups months out aren't lost.
 */
export async function completeCase(formData: FormData): Promise<{ closed: boolean; nextDue: string | null }> {
  const caseId = uuid.parse(formData.get('caseId'))
  const personId = uuid.parse(formData.get('personId'))
  const channel = touchSchema.shape.channel.catch('call').parse(formData.get('channel'))
  const sb = await logTouch(caseId, personId, channel, COMPLETED_SUMMARY)
  const now = new Date().toISOString()
  if (formData.get('keepLater') === 'on') {
    const today = todayISO()
    const { data: next } = await sb.from('tasks').select('due_on').eq('case_id', caseId).in('status', ['scheduled', 'due']).gt('due_on', today).order('due_on').limit(1).maybeSingle()
    if (next) {
      const { error: tasksError } = await sb.from('tasks').update({ status: 'done', outcome: 'reached', completed_at: now }).eq('case_id', caseId).in('status', ['scheduled', 'due']).lte('due_on', today)
      if (tasksError) throw tasksError
      const { error } = await sb.from('care_cases').update({ due_on: next.due_on, snoozed_until: next.due_on }).eq('id', caseId)
      if (error) throw error
      revalidatePath('/admin')
      return { closed: false, nextDue: next.due_on }
    }
  }
  await sb.from('tasks').update({ status: 'done', outcome: 'reached', completed_at: now }).eq('case_id', caseId).in('status', ['scheduled', 'due'])
  const { error } = await sb.from('care_cases').update({ status: 'closed', closed_at: now }).eq('id', caseId)
  if (error) throw error
  revalidatePath('/admin')
  return { closed: true, nextDue: null }
}

const COMPLETED_SUMMARY = 'Care completed from care queue'

/**
 * Undoes "Mark done": reopens the case, puts back the tasks that the same click closed, and removes
 * the "Care completed" touch it logged. Works for any closed case; tasks closed some other way stay done.
 */
export async function reopenCase(caseId: string): Promise<{ ok: string }> {
  await assertStaff()
  const id = uuid.parse(caseId)
  const sb = await createClient()
  const { data: c } = await sb.from('care_cases').select('id, person_id, status, closed_at').eq('id', id).maybeSingle()
  if (!c) throw new Error('Case not found')
  if (c.status !== 'closed') {
    revalidatePath('/admin')
    return { ok: 'Already back in the queue.' }
  }

  const { data: reopened, error } = await sb.from('care_cases').update({ status: 'open', closed_at: null }).eq('id', id).select('id')
  if (error) throw error
  if (!reopened?.length) throw new Error('Not allowed to reopen this case')

  let noteLeftInOneChurch = false
  if (c.closed_at) {
    // completeCase stamps the case and its tasks with the same time.
    const { data: tasks } = await sb.from('tasks').select('id, due_on').eq('case_id', id).eq('status', 'done').eq('completed_at', c.closed_at)
    const today = todayISO()
    const due = (tasks ?? []).filter((t) => t.due_on <= today).map((t) => t.id)
    const later = (tasks ?? []).filter((t) => t.due_on > today).map((t) => t.id)
    if (due.length) await sb.from('tasks').update({ status: 'due', outcome: null, completed_at: null }).in('id', due)
    if (later.length) await sb.from('tasks').update({ status: 'scheduled', outcome: null, completed_at: null }).in('id', later)

    // The touch is logged just before the case closes. Its time comes from the database clock and
    // closed_at from the app server's, so allow a few minutes either way.
    // Staff can't delete touches, so use the admin client.
    const db = createAdminClient()
    const closedMs = Date.parse(c.closed_at)
    const { data: touch } = await db.from('touches').select('id, oc_note_id').eq('case_id', id).eq('summary', COMPLETED_SUMMARY)
      .gte('occurred_at', new Date(closedMs - 5 * 60_000).toISOString()).lte('occurred_at', new Date(closedMs + 5 * 60_000).toISOString())
      .order('occurred_at', { ascending: false }).limit(1).maybeSingle()
    if (touch) {
      noteLeftInOneChurch = touch.oc_note_id !== null
      await db.from('touches').delete().eq('id', touch.id)
      await refreshLastTouch(c.person_id)
      // If that was the case's first touch, first_touch_at should move to the next one (or clear).
      const { data: first } = await db.from('touches').select('occurred_at').eq('case_id', id).order('occurred_at', { ascending: true }).limit(1).maybeSingle()
      await db.from('care_cases').update({ first_touch_at: first?.occurred_at ?? null }).eq('id', id)
    }
  }
  revalidatePath('/admin')
  revalidatePath(`/admin/members/${c.person_id}`)
  return {
    ok: noteLeftInOneChurch
      ? 'Back in the queue. The note already written to OneChurch stays there; delete it in OneChurch if needed.'
      : 'Back in the queue.',
  }
}

/** Recomputes a person's "last touch" after a touch is removed. */
async function refreshLastTouch(personId: string) {
  const db = createAdminClient()
  const { data: latest } = await db.from('touches').select('occurred_at, summary').eq('person_id', personId).order('occurred_at', { ascending: false }).limit(1).maybeSingle()
  await db.from('person_care').update({ last_touch_at: latest?.occurred_at ?? null, last_touch_summary: latest?.summary ?? null, updated_at: new Date().toISOString() }).eq('person_id', personId)
}

/** Brings a snoozed case back into the queue now. */
export async function unsnoozeCase(caseId: string) {
  await assertStaff()
  const id = uuid.parse(caseId)
  const sb = await createClient()
  const { data, error } = await sb.from('care_cases').update({ snoozed_until: null }).eq('id', id).select('person_id')
  if (error) throw error
  if (!data?.length) throw new Error('Not allowed to change this case')
  revalidatePath('/admin')
  revalidatePath(`/admin/members/${data[0].person_id}`)
}
