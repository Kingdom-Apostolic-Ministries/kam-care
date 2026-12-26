'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { assertStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { notifyTaskAssigned, reassignLateTask } from '@/lib/care/notify'
import { chooseMembershipPastor, switchCampus } from '@/lib/care/membership-pastor'
import { getAccess, setAccess } from '@/lib/accounts'
import { addTeamMember, removeTeamMember, teamLocked, teamRemovalLocked } from '@/lib/care/team-members'

export type FormState = { ok?: boolean; error?: string; message?: string }

const uuid = z.guid()

export async function assignTask(formData: FormData) {
  await assertStaff()
  const taskId = uuid.parse(formData.get('taskId'))
  const teamId = uuid.parse(formData.get('teamId'))
  // User-scoped client: RLS decides whether this person may touch the task.
  const supabase = await createClient()
  const { data, error } = await supabase.from('tasks').update({ assignee_team_id: teamId, notified_at: null }).eq('id', taskId).select('id').maybeSingle()
  if (error) throw error
  if (!data) throw new Error('Task not found or not visible to you')
  await notifyTaskAssigned(createAdminClient(), taskId)
  revalidatePath('/admin/teams')
  revalidatePath('/admin')
}

const TeamSchema = z.object({
  name: z.string().trim().min(2).max(80),
  subtitle: z.string().trim().max(80).optional(),
  kind: z.enum(['person', 'team']),
  campus: z.enum(['indianapolis', 'detroit', 'atlanta', 'global', 'all']),
  capacity: z.coerce.number().int().min(1).max(200),
  gifted: z.string().trim().max(200).optional(),
  servesYouth: z.literal('on').optional(),
  ocGroupId: z.union([z.literal(''), z.coerce.number().int().positive()]).optional(),
  email: z.union([z.literal(''), z.string().trim().email()]).optional(),
})

const splitGifts = (s: string) => s.split(',').map((g) => g.trim()).filter(Boolean)

function slugify(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)
}

export async function createTeam(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    await assertStaff()
  } catch {
    return { error: 'You need staff access to add leaders.' }
  }
  const parsed = TeamSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') }
  const v = parsed.data
  const supabase = await createClient()

  let personId: string | null = null
  if (v.email) {
    const { data: people } = await supabase.from('people').select('id').ilike('email', v.email).eq('archived', false).limit(2)
    if (!people?.length) return { error: `No one in OneChurch has the email ${v.email}. Check their OneChurch record first.` }
    if (people.length > 1) return { error: `${v.email} is shared by more than one person. Use a personal email.` }
    personId = people[0].id
  }

  const { data: team, error } = await supabase.from('care_teams').insert({
    slug: `${slugify(v.name)}-${Math.random().toString(36).slice(2, 6)}`,
    name: v.name,
    subtitle: v.subtitle || null,
    kind: v.kind,
    person_id: v.kind === 'person' ? personId : null,
    campus_id: v.campus === 'all' ? null : v.campus,
    weekly_capacity: v.capacity,
    gifted_for: splitGifts(v.gifted ?? ''),
    serves_youth: v.servesYouth === 'on',
    oc_group_id: typeof v.ocGroupId === 'number' ? v.ocGroupId : null,
  }).select('id').single()
  if (error) return { error: error.message }

  // For a team, the person looked up by email becomes its first member.
  if (v.kind === 'team' && personId) await supabase.from('care_team_members').insert({ team_id: team.id, person_id: personId })
  revalidatePath('/admin/teams')
  return { ok: true, message: `${v.name} added.` }
}

const role = z.enum(['member', 'care_leader', 'staff', 'pastor'])
// Both missing when the viewer can't change this person's access.
const AccessSchema = z.object({ access: role.optional(), accessWas: role.optional() })
const DetailsSchema = TeamSchema.pick({ name: true, campus: true, capacity: true }).extend({
  subtitle: z.string().trim().max(80),
  gifted: z.string().trim().max(200),
  servesYouth: z.literal('on').optional(),
})

const issues = (e: z.ZodError) => e.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')

/**
 * Edits a leader or team from Care teams or their member page: their care team details and, if it
 * was changed, their KAM Care access. Someone with access but no care team entry is sent as a
 * personId with no teamId, and only their access is edited.
 */
export async function updateLeader(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    const viewer = await assertStaff()
    const fields = Object.fromEntries(formData)
    const parsedAccess = AccessSchema.safeParse(fields)
    if (!parsedAccess.success) return { error: issues(parsedAccess.error) }
    const { access, accessWas } = parsedAccess.data

    // User-scoped client: RLS decides whether this viewer may see and change the record.
    const supabase = await createClient()
    let personId: string | null
    let saveDetails: (() => Promise<boolean>) | null = null
    if (fields.teamId) {
      const teamId = uuid.parse(fields.teamId)
      const parsed = DetailsSchema.safeParse(fields)
      if (!parsed.success) return { error: issues(parsed.error) }
      const v = parsed.data
      const { data: team, error } = await supabase.from('care_teams').select('slug, kind, person_id').eq('id', teamId).eq('active', true).maybeSingle()
      if (error) throw error
      if (!team) return { error: 'Leader not found.' }
      const locked = teamLocked(viewer.role, team)
      if (locked) return { error: locked }
      personId = team.kind === 'person' ? team.person_id : null
      saveDetails = async () => {
        const { data, error } = await supabase.from('care_teams').update({
          name: v.name,
          subtitle: v.subtitle || null,
          campus_id: v.campus === 'all' ? null : v.campus,
          weekly_capacity: v.capacity,
          gifted_for: splitGifts(v.gifted),
          serves_youth: v.servesYouth === 'on',
        }).eq('id', teamId).eq('active', true).select('id').maybeSingle()
        if (error) throw error
        return !!data
      }
    } else {
      const { data: person, error } = await supabase.from('people').select('id').eq('id', uuid.parse(fields.personId)).maybeSingle()
      if (error) throw error
      if (!person) return { error: 'Member not found.' }
      personId = person.id
    }

    // Check access before saving anything, so a refusal leaves the details alone too.
    const changesAccess = !!access && access !== accessWas
    if (changesAccess) {
      if (!personId) return { error: 'This entry isn’t linked to a person, so it has no access to change.' }
      if (personId === viewer.personId) return { error: 'You can’t change your own access. Ask another pastor.' }
      const current = (await getAccess([personId])).get(personId)
      if (!current) return { error: 'Their record wasn’t found.' }
      if (current.role !== accessWas) return { error: 'Their access changed since you opened this page. Refresh and try again.' }
      const elevated = (r: string) => r === 'staff' || r === 'pastor'
      if (viewer.role !== 'pastor' && (elevated(access) || elevated(current.role) || current.isAdmin)) {
        return { error: 'Only pastors can grant or remove staff or pastor access.' }
      }
    }

    if (saveDetails && !(await saveDetails())) return { error: 'Leader not found.' }
    if (changesAccess) await setAccess(personId!, access)
    revalidatePath('/admin/teams')
    revalidatePath('/admin')
    if (personId) revalidatePath(`/admin/members/${personId}`)
    return { ok: true, message: 'Saved.' }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Something went wrong' }
  }
}

/**
 * Removes a leader or team from KAM Care. The row is kept (inactive) so past outreach still shows
 * who did it. Their open tasks go back to "Unassigned" and members who had them as primary leader
 * get a new one on the next match.
 */
export async function removeTeam(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    const viewer = await assertStaff()
    const id = uuid.parse(formData.get('teamId'))
    const supabase = await createClient()
    const { data: current, error: findError } = await supabase.from('care_teams').select('slug').eq('id', id).maybeSingle()
    if (findError) throw findError
    if (!current) return { error: 'Leader not found.' }
    const locked = teamRemovalLocked(viewer.role, current)
    if (locked) return { error: locked }
    // User-scoped client: RLS confirms this viewer may change care teams.
    const { data: team, error } = await supabase.from('care_teams').update({ active: false, oc_group_id: null }).eq('id', id).select('name, person_id').maybeSingle()
    if (error) throw error
    if (!team) return { error: 'Leader not found.' }

    // Service role, so pastors-only tasks and cases are covered too.
    const admin = createAdminClient()
    const results = await Promise.all([
      admin.from('tasks').update({ assignee_team_id: null, notified_at: null }).eq('assignee_team_id', id).in('status', ['scheduled', 'due']),
      admin.from('care_cases').update({ owner_team_id: null }).eq('owner_team_id', id).eq('status', 'open'),
      admin.from('person_care').update({ primary_team_id: null }).eq('primary_team_id', id),
      admin.from('care_team_members').delete().eq('team_id', id),
    ])
    const failed = results.find((r) => r.error)
    if (failed?.error) throw failed.error
    revalidatePath('/admin/teams')
    revalidatePath('/admin')
    if (team.person_id) revalidatePath(`/admin/members/${team.person_id}`)
    return { ok: true, message: `${team.name} removed. Their open tasks are now unassigned.` }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Something went wrong' }
  }
}

async function changeMember(change: typeof addTeamMember, formData: FormData): Promise<FormState> {
  try {
    const viewer = await assertStaff()
    // User-scoped client, so RLS applies as well.
    const result = await change(await createClient(), viewer.role, uuid.parse(formData.get('teamId')), uuid.parse(formData.get('personId')))
    if (result.ok) revalidatePath('/admin/teams')
    return result
  } catch (e) {
    console.error('[care teams] member change failed', e)
    return { error: 'That didn’t save. Refresh the page and try again.' }
  }
}

export async function addMember(_prev: FormState, formData: FormData) {
  return changeMember(addTeamMember, formData)
}

export async function removeMember(_prev: FormState, formData: FormData) {
  return changeMember(removeTeamMember, formData)
}

async function changeEscalation(change: (role: string) => Promise<FormState>): Promise<FormState> {
  try {
    const viewer = await assertStaff()
    const result = await change(viewer.role)
    if (result.ok) revalidatePath('/admin/teams')
    return result
  } catch (e) {
    console.error('[care teams] membership pastor change failed', e)
    return { error: 'That didn’t save. Refresh the page and try again.' }
  }
}

const campusId = z.string().min(1).max(60)

export async function setMembershipPastor(_prev: FormState, formData: FormData) {
  return changeEscalation((role) => chooseMembershipPastor(createAdminClient(), role, campusId.parse(formData.get('campusId')), uuid.parse(formData.get('personId'))))
}

export async function setCampusEscalation(_prev: FormState, formData: FormData) {
  return changeEscalation((role) => switchCampus(createAdminClient(), role, campusId.parse(formData.get('campusId')), formData.get('on') === 'yes'))
}

export async function reassignLate(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    await assertStaff()
    // User-scoped client: RLS decides whether this person may change the task.
    const result = await reassignLateTask(
      await createClient(), uuid.parse(formData.get('taskId')), uuid.parse(formData.get('teamId')), z.iso.date().parse(formData.get('dueOn')), createAdminClient(),
    )
    if (result.ok) for (const p of ['/admin/teams/late', '/admin/teams', '/admin']) revalidatePath(p)
    return result
  } catch (e) {
    console.error('[late tasks] reassign failed', e)
    return { error: 'That didn’t save. Refresh the page and try again.' }
  }
}
