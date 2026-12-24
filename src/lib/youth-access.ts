import 'server-only'
import type { Viewer } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'

/** Which campuses' young people a viewer may see. null campusIds means every campus. */
export type YouthScope = { campusIds: string[] | null }

/**
 * Staff and pastors see every campus. A care leader needs to be, or be on, an active care team
 * marked "Youth ministry", and sees that team's campus only. Everyone else gets null: no access.
 */
export async function youthScope(v: Viewer): Promise<YouthScope | null> {
  if (v.role === 'staff' || v.role === 'pastor') return { campusIds: null }
  if (v.role !== 'care_leader' || !v.teamIds.length) return null
  const { data, error } = await createAdminClient().from('care_teams').select('campus_id').in('id', v.teamIds).eq('active', true).eq('serves_youth', true)
  if (error) throw error
  if (!data.length) return null
  const campusIds = data.map((t) => t.campus_id)
  return { campusIds: campusIds.includes(null) ? null : (campusIds as string[]) }
}
