import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'

type Db = SupabaseClient<Database>
export type Recipient = { personId: string; firstName: string | null; email: string | null; phone: string | null }

/** Contact details for people who can still be contacted: not archived or deceased. */
export async function personRecipients(db: Db, personIds: string[]): Promise<Map<string, Recipient>> {
  if (!personIds.length) return new Map()
  const { data, error } = await db.from('people').select('id, first_name, email, phone, archived, deceased').in('id', personIds)
  if (error) throw error
  return new Map(
    data.filter((p) => !p.archived && !p.deceased).map((p) => [p.id, { personId: p.id, firstName: p.first_name, email: p.email, phone: p.phone }]),
  )
}

/** The people behind each care team: the leader of a one-person entry, or a team's members. */
export async function teamRecipients(db: Db, teamIds: string[]): Promise<Map<string, Recipient[]>> {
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

  const person = await personRecipients(db, [...new Set([...byTeam.values()].flatMap((s) => [...s]))])
  for (const [teamId, set] of byTeam) out.set(teamId, [...set].map((id) => person.get(id)).filter((r): r is Recipient => !!r))
  return out
}
