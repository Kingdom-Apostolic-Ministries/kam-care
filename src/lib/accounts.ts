import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'

export type LoginStatus =
  | { state: 'none'; email: string | null }
  | { state: 'invited'; email: string; userId: string; invitedAt: string | null }
  | { state: 'active'; email: string; userId: string; lastSignInAt: string | null }

/**
 * Whether a person can sign in to KAM Care.
 *
 * "Active" means they finished setting up: saving a password or signing in runs OneChurch
 * matching, which moves their profile out of "pending". Opening an invite link isn't enough,
 * because Microsoft 365 and other mail scanners open links without anyone finishing setup.
 * (Supabase also gives invited users a random password, so "has a password" doesn't tell us.)
 */
export async function getLoginStatus(personId: string, personEmail: string | null): Promise<LoginStatus> {
  const db = createAdminClient()

  // Already linked to this person: they finished setup, possibly under a different email (e.g. Google).
  const { data: linked } = await db.from('profiles').select('user_id').eq('person_id', personId).maybeSingle()
  if (linked) {
    const { data } = await db.auth.admin.getUserById(linked.user_id)
    if (data.user?.email) return { state: 'active', email: data.user.email, userId: data.user.id, lastSignInAt: data.user.last_sign_in_at ?? null }
  }

  if (!personEmail) return { state: 'none', email: null }
  const { data: rows } = await db.rpc('login_for_email', { p_email: personEmail })
  const u = rows?.[0]
  if (!u) return { state: 'none', email: personEmail }

  const { data: profile } = await db.from('profiles').select('match_status').eq('user_id', u.user_id).maybeSingle()
  const finished = profile && profile.match_status !== 'pending'
  if (finished || u.other_providers) return { state: 'active', email: u.email, userId: u.user_id, lastSignInAt: u.last_sign_in_at }
  return { state: 'invited', email: u.email, userId: u.user_id, invitedAt: u.invited_at }
}

const ROLE_RANK = { member: 0, care_leader: 1, staff: 2, pastor: 3 } as const
type Role = keyof typeof ROLE_RANK

/**
 * Applies a role granted in KAM Care (bulk import, or Edit on Care teams) to every sign-in linked
 * to this person. Only raises a role, never lowers it, and marks it manual so the OneChurch sync
 * keeps it. An explicit "member" (only set by Edit) pins a new sign-in at member the same way.
 */
export async function applyGrantedRole(personId: string) {
  const db = createAdminClient()
  const { data: person } = await db.from('people').select('granted_role').eq('id', personId).maybeSingle()
  const granted = person?.granted_role as Role | null | undefined
  if (!granted) return
  if (granted === 'member') {
    await db.from('profiles').update({ role: 'member', is_admin: false, role_source: 'manual' }).eq('person_id', personId).neq('role_source', 'manual')
    return
  }
  const { data: profiles } = await db.from('profiles').select('user_id, role').eq('person_id', personId)
  for (const p of profiles ?? []) {
    if (ROLE_RANK[p.role as Role] >= ROLE_RANK[granted]) continue
    await db.from('profiles').update({ role: granted, role_source: 'manual' }).eq('user_id', p.user_id)
  }
}

export type PersonAccess = { role: Role; isAdmin: boolean; hasSignIn: boolean }

/** Each person's current KAM Care access: their sign-in's role, or the role waiting for their first sign-in. */
export async function getAccess(personIds: string[]): Promise<Map<string, PersonAccess>> {
  const access = new Map<string, PersonAccess>()
  if (!personIds.length) return access
  const db = createAdminClient()
  const [people, profiles] = await Promise.all([
    db.from('people').select('id, granted_role').in('id', personIds),
    db.from('profiles').select('person_id, role, is_admin').in('person_id', personIds),
  ])
  if (people.error) throw people.error
  if (profiles.error) throw profiles.error
  for (const p of people.data) access.set(p.id, { role: p.granted_role ?? 'member', isAdmin: false, hasSignIn: false })
  for (const p of profiles.data) access.set(p.person_id!, { role: p.role, isAdmin: p.is_admin, hasSignIn: true })
  return access
}

/**
 * Sets a person's access, up or down. Marked manual, so OneChurch groups no longer change it.
 * Below staff, admin rights go too. Callers check who is allowed to do this.
 */
export async function setAccess(personId: string, role: Role) {
  const db = createAdminClient()
  // Sign-ins first: if the second write fails, a lowered role has still been lowered.
  const { error } = await db.from('profiles')
    .update({ role, role_source: 'manual', ...(ROLE_RANK[role] < ROLE_RANK.staff ? { is_admin: false } : {}) })
    .eq('person_id', personId)
  if (error) throw error
  const { error: grantError } = await db.from('people').update({ granted_role: role }).eq('id', personId)
  if (grantError) throw grantError
}
