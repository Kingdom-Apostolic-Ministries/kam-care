'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { assertStaff } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { applyGrantedRole } from '@/lib/accounts'
import { rowsFromTable } from '@/lib/people-import'

export type ImportResult = {
  ok?: boolean
  error?: string
  created?: number
  updated?: number
  skipped?: number
  results?: { row: number; name: string; outcome: 'created' | 'updated' | 'skipped'; detail: string; personId?: string }[]
}

const Input = z.object({
  fileName: z.string().max(200).optional(),
  table: z.array(z.array(z.union([z.string(), z.number(), z.null()]))).max(5001),
  access: z.enum(['member', 'care_leader', 'staff', 'pastor']),
  groupName: z.string().trim().max(80).optional(),
  addToCareTeams: z.boolean(),
  overwrite: z.boolean().default(false),
})

type Db = ReturnType<typeof createAdminClient>

async function groupId(db: Db, name: string, userId: string): Promise<string> {
  const { data: existing } = await db.from('contact_groups').select('id').ilike('name', likeEscape(name)).maybeSingle()
  if (existing) return existing.id
  const { data, error } = await db.from('contact_groups').insert({ name, created_by: userId }).select('id').single()
  if (error) throw error
  return data.id
}

const likeEscape = (s: string) => s.replace(/[%_\\]/g, '\\$&')
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)
const RANK = { member: 0, care_leader: 1, staff: 2, pastor: 3 } as const

/**
 * Adds or updates people from a spreadsheet, silently: no invite or email goes out. People are
 * matched to existing records by email (or by phone when there's no email). Existing details from
 * OneChurch are never overwritten; only blanks are filled. When the OneChurch sync later finds the
 * same email, it links the record rather than creating a duplicate.
 */
export async function importPeople(input: z.input<typeof Input>): Promise<ImportResult> {
  let v
  try {
    v = await assertStaff()
  } catch {
    return { error: 'You need staff access to import people.' }
  }
  const parsed = Input.safeParse(input)
  if (!parsed.success) return { error: 'That file couldn’t be read. Check it has a header row and at most 5,000 rows.' }
  const { table, access, groupName, addToCareTeams, fileName, overwrite } = parsed.data
  if ((access === 'pastor' || access === 'staff') && v.role !== 'pastor') return { error: 'Only pastors can grant staff or pastor access.' }

  const { rows, error } = rowsFromTable(table)
  if (error) return { error }
  if (!rows.length) return { error: 'No people found under the header row.' }

  const db = createAdminClient()
  const results: NonNullable<ImportResult['results']> = []
  const groupIds = new Map<string, string>()
  const groupFor = async (name: string) => {
    const k = name.toLowerCase()
    if (!groupIds.has(k)) groupIds.set(k, await groupId(db, name, v.userId))
    return groupIds.get(k)!
  }
  const mainGroup = groupName ? await groupFor(groupName) : null

  for (const r of rows) {
    const name = [r.title, r.firstName, r.lastName].filter(Boolean).join(' ')
    if (r.problems.length) {
      results.push({ row: r.row, name: name || '(blank)', outcome: 'skipped', detail: r.problems.join('; ') })
      continue
    }
    try {
      // Match: email first; phone only when the row has no email (families often share a phone).
      let match: { id: string; email: string | null; phone: string | null; campus_id: string | null; title: string | null; granted_role: string | null; oc_person_id: number | null } | null = null
      const cols = 'id, email, phone, campus_id, title, granted_role, oc_person_id'
      if (r.email) {
        const { data } = await db.from('people').select(cols).ilike('email', likeEscape(r.email)).eq('archived', false).limit(2)
        if (data && data.length > 1) {
          results.push({ row: r.row, name, outcome: 'skipped', detail: `${r.email} is shared by ${data.length} people already. Add them by hand.` })
          continue
        }
        match = data?.[0] ?? null
      } else if (r.phone) {
        const { data } = await db.from('people').select(cols).eq('phone', r.phone).eq('archived', false).limit(2)
        if (data?.length === 1) match = data[0]
      }

      const raisesRole = access !== 'member' && RANK[access] > RANK[(match?.granted_role ?? 'member') as keyof typeof RANK]
      let personId: string
      let outcome: 'created' | 'updated'
      const notes: string[] = []
      if (match) {
        // Default: only blanks are filled. With "overwrite", the sheet's non-blank values replace
        // what's on file (a blank cell never clears anything). Email can't change: it's the match key.
        const take = (have: string | null, sheet: string | null) => !!sheet && (overwrite ? sheet !== have : !have)
        const fill: { email?: string; phone?: string; campus_id?: string; title?: string; granted_role?: typeof access } = {}
        if (take(match.email, r.email)) fill.email = r.email!
        if (take(match.phone, r.phone)) fill.phone = r.phone!
        if (take(match.campus_id, r.campusId)) fill.campus_id = r.campusId!
        if (take(match.title, r.title)) fill.title = r.title!
        const replaced = (['phone', 'campus_id', 'title'] as const).filter((k) => fill[k] && match[k])
        if (replaced.length) {
          notes.push(`replaced ${replaced.map((k) => (k === 'campus_id' ? 'campus' : k)).join(', ')}`)
          if (match.oc_person_id) notes.push('linked to OneChurch: correct it there too, or the nightly sync puts the old details back')
        }
        if (raisesRole) fill.granted_role = access
        if (Object.keys(fill).length) {
          const { error } = await db.from('people').update(fill).eq('id', match.id)
          if (error) throw error
        }
        personId = match.id
        outcome = 'updated'
      } else {
        const { data, error } = await db.from('people').insert({
          title: r.title, first_name: r.firstName, last_name: r.lastName, email: r.email, phone: r.phone,
          campus_id: r.campusId, granted_role: access === 'member' ? null : access,
        }).select('id').single()
        if (error) throw error
        personId = data.id
        outcome = 'created'
        await db.from('consents').upsert({ person_id: personId }, { onConflict: 'person_id', ignoreDuplicates: true })
      }

      const memberships = [mainGroup, ...(await Promise.all(r.groups.map(groupFor)))].filter((g): g is string => !!g)
      if (memberships.length) {
        const { error } = await db.from('contact_group_members').upsert(
          [...new Set(memberships)].map((group_id) => ({ group_id, person_id: personId })),
          { onConflict: 'group_id,person_id', ignoreDuplicates: true },
        )
        if (error) throw error
      }

      if (addToCareTeams && access !== 'member') {
        const { data: team } = await db.from('care_teams').select('id').eq('person_id', personId).eq('active', true).limit(1).maybeSingle()
        if (!team) {
          const { error } = await db.from('care_teams').insert({
            slug: `${slugify(name)}-${Math.random().toString(36).slice(2, 6)}`,
            name, subtitle: r.roleLine, kind: 'person', person_id: personId, campus_id: r.campusId, weekly_capacity: 6,
          })
          if (error) throw error
          notes.push('added to Care teams')
        }
      }
      // Someone who already signs in gets the new access straight away.
      if (raisesRole) await applyGrantedRole(personId)
      if (r.warnings.length) notes.push(...r.warnings)
      results.push({ row: r.row, name, outcome, detail: notes.join('; '), personId })
    } catch (e) {
      results.push({ row: r.row, name, outcome: 'skipped', detail: e instanceof Error ? e.message : 'Could not save' })
    }
  }

  const count = (o: string) => results.filter((x) => x.outcome === o).length
  const stats = { created: count('created'), updated: count('updated'), skipped: count('skipped') }
  await db.from('people_imports').insert({ file_name: fileName ?? null, granted_role: access, group_id: mainGroup, stats: { ...stats, overwrite }, results, created_by: v.userId })
  revalidatePath('/admin/members')
  revalidatePath('/admin/teams')
  revalidatePath('/admin/communications')
  return { ok: true, ...stats, results }
}
