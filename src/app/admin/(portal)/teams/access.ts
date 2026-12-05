import type { createAdminClient } from '@/lib/supabase/admin'

type Db = ReturnType<typeof createAdminClient>

/**
 * Whether a person can open the leader page and see the tasks given to them.
 * - ready: has a sign-in with the care leader, staff or pastor role
 * - needs_role: has signed in, but only as a member
 * - not_signed_in: no KAM Care sign-in yet (needs the role and one sign-in)
 */
export type Access = 'ready' | 'needs_role' | 'not_signed_in'

export type Member = { personId: string; name: string; access: Access }

const LEADER_ROLES = new Set(['care_leader', 'staff', 'pastor'])

/** The people behind each care team entry (the leader, or the team's members) and their access. */
export async function loadTeamMembers(db: Db, teams: { id: string; kind: string; person_id: string | null }[]) {
  const teamIds = teams.filter((t) => t.kind === 'team').map((t) => t.id)
  const { data: rows } = teamIds.length
    ? await db.from('care_team_members').select('team_id, person_id').in('team_id', teamIds)
    : { data: [] as { team_id: string; person_id: string }[] }

  const byTeam = new Map<string, string[]>()
  for (const t of teams) if (t.kind !== 'team' && t.person_id) byTeam.set(t.id, [t.person_id])
  for (const r of rows ?? []) byTeam.set(r.team_id, [...(byTeam.get(r.team_id) ?? []), r.person_id])

  const personIds = [...new Set([...byTeam.values()].flat())]
  const [{ data: people }, { data: profiles }] = personIds.length
    ? await Promise.all([
        db.from('people').select('id, display_name').in('id', personIds),
        db.from('profiles').select('person_id, role').in('person_id', personIds),
      ])
    : [{ data: [] }, { data: [] }]

  const name = new Map((people ?? []).map((p) => [p.id, p.display_name as string]))
  const access = new Map<string, Access>()
  for (const p of profiles ?? []) {
    if (!p.person_id) continue
    if (LEADER_ROLES.has(p.role)) access.set(p.person_id, 'ready')
    else if (!access.has(p.person_id)) access.set(p.person_id, 'needs_role')
  }

  const members = new Map<string, Member[]>()
  for (const [teamId, ids] of byTeam) {
    members.set(
      teamId,
      ids
        .map((id) => ({ personId: id, name: name.get(id) ?? 'Unknown person', access: access.get(id) ?? ('not_signed_in' as const) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    )
  }
  return members
}

export const ACCESS_LABEL: Record<Access, string> = {
  ready: 'Can sign in',
  needs_role: 'Needs leader role',
  not_signed_in: 'Hasn’t signed in',
}
