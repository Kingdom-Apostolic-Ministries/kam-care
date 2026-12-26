import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'

type Db = SupabaseClient<Database>
type Result = { ok?: true; error?: string }

const OFFICE = 'pastoral-office'
/**
 * Members of these teams see pastors-only tasks, so only a pastor may change them or who is on them.
 * The database enforces this too (private_care_teams migration); keep the two lists the same.
 */
const PASTORS_ONLY = new Set([OFFICE, 'counseling-services'])

/** Why this viewer can't change a team, or null if they can. */
export function teamLocked(role: string, team: { slug: string }) {
  return PASTORS_ONLY.has(team.slug) && role !== 'pastor' ? 'Only pastors can change this team.' : null
}

/** Why this viewer can't remove a team, or null if they can. */
export function teamRemovalLocked(role: string, team: { slug: string }) {
  if (team.slug === OFFICE) return 'The pastoral office gets the safety alerts, so it can’t be removed.'
  return teamLocked(role, team)
}

/** Why this viewer can't change a team's members, or null if they can. */
export function membersLocked(role: string, team: { slug: string; oc_group_id: number | null }) {
  const locked = teamLocked(role, team)
  if (locked) return locked
  // The sync mirrors the group, so a change made here would be undone.
  if (team.oc_group_id !== null) return 'This team follows a OneChurch group. Change its members in OneChurch.'
  return null
}

async function editableTeam(db: Db, role: string, teamId: string) {
  const { data: team, error } = await db.from('care_teams').select('slug, oc_group_id').eq('id', teamId).eq('kind', 'team').eq('active', true).maybeSingle()
  if (error) throw error
  if (!team) return { error: 'Team not found. Refresh the page.' }
  const locked = membersLocked(role, team)
  return locked ? { error: locked } : { slug: team.slug }
}

/** Check the viewer is staff first. */
export async function addTeamMember(db: Db, role: string, teamId: string, personId: string): Promise<Result> {
  const team = await editableTeam(db, role, teamId)
  if (team.error) return { error: team.error }
  const { data: person, error: personError } = await db.from('people').select('id').eq('id', personId).eq('archived', false).eq('deceased', false).maybeSingle()
  if (personError) throw personError
  if (!person) return { error: 'That person wasn’t found.' }
  const { data, error } = await db.from('care_team_members')
    .upsert({ team_id: teamId, person_id: personId }, { onConflict: 'team_id,person_id', ignoreDuplicates: true }).select('person_id')
  if (error) throw error
  return data.length ? { ok: true } : { error: 'They’re already on this team.' }
}

/** Check the viewer is staff first. Tasks stay with the team. */
export async function removeTeamMember(db: Db, role: string, teamId: string, personId: string): Promise<Result> {
  const team = await editableTeam(db, role, teamId)
  if (team.error) return { error: team.error }
  if (team.slug === OFFICE) {
    const { count, error } = await db.from('care_team_members').select('person_id', { count: 'exact', head: true }).eq('team_id', teamId).neq('person_id', personId)
    if (error) throw error
    if (!count) return { error: 'This team gets the safety alerts, so it needs at least one person. Add someone else first.' }
  }
  const { error } = await db.from('care_team_members').delete().eq('team_id', teamId).eq('person_id', personId)
  if (error) throw error
  return { ok: true }
}
