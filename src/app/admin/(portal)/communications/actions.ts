'use server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { assertStaff } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { personSearchFilters } from '@/lib/person-search'
import { fillTemplate, sendEmailBatch, sendSms, type DeliveryStatus } from '@/lib/messaging'
import { TEXTING_KEY, textingOn } from '@/lib/texting'
import { env } from '@/lib/env'
import { BUILT_IN_AUDIENCES as BUILT_IN } from '@/lib/audiences'

export type SendState = { ok?: string; error?: string; stats?: Record<string, Record<string, number>> } | null
export type PersonHit = { id: string; name: string; detail: string }

const uuid = z.guid()
type Db = ReturnType<typeof createAdminClient>


async function builtInIds(db: Db, key: keyof typeof BUILT_IN): Promise<string[]> {
  if (key === 'care_leaders') {
    const { data: teams } = await db.from('care_teams').select('id, person_id').eq('active', true)
    const ids = (teams ?? []).map((t) => t.person_id).filter((x): x is string => !!x)
    const teamIds = (teams ?? []).map((t) => t.id)
    if (teamIds.length) {
      const { data: members } = await db.from('care_team_members').select('person_id').in('team_id', teamIds)
      ids.push(...(members ?? []).map((m) => m.person_id!).filter(Boolean))
    }
    return ids
  }
  const { data } = await db.from('profiles').select('person_id').in('role', ['staff', 'pastor']).not('person_id', 'is', null)
  return (data ?? []).map((p) => p.person_id!)
}

const SEARCH_LIMIT = 12

export async function searchPeople(q: string): Promise<{ people: PersonHit[]; more: boolean }> {
  await assertStaff()
  const filters = q.trim().length < 2 ? null : personSearchFilters(q)
  if (!filters) return { people: [], more: false }
  let query = createAdminClient().from('people').select('id, display_name, email, phone').eq('archived', false).eq('deceased', false)
  for (const f of filters) query = query.or(f)
  const { data, error } = await query.order('last_name').order('first_name').limit(SEARCH_LIMIT + 1)
  if (error) {
    console.error('[people search]', error)
    throw new Error('People search failed')
  }
  return {
    people: data.slice(0, SEARCH_LIMIT).map((p) => ({ id: p.id, name: p.display_name ?? '', detail: p.email ?? p.phone ?? 'No contact on file' })),
    more: data.length > SEARCH_LIMIT,
  }
}

const SendSchema = z.object({
  subject: z.string().trim().min(1, 'Add a subject').max(150),
  body: z.string().trim().min(1, 'Write a message').max(4000),
  channels: z.array(z.enum(['app', 'email', 'text'])).min(1, 'Pick at least one way to send'),
  groupIds: z.array(uuid).max(50),
  builtIns: z.array(z.enum(['care_leaders', 'staff'])).max(2),
  personIds: z.array(uuid).max(500),
})

async function pool<T, R>(items: T[], size: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  }))
  return out
}

/**
 * Sends one message to any mix of groups and individuals, by any of: in the KAM Care app, email,
 * text. Each person gets it once even if they're in several groups. Members who turned off texts
 * or emails on their Privacy page are skipped for that channel.
 */
export async function sendCommunication(input: z.input<typeof SendSchema>): Promise<SendState> {
  let v
  try {
    v = await assertStaff()
  } catch {
    return { error: 'You need staff access to send messages.' }
  }
  const parsed = SendSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check the form.' }
  const { subject, body, channels, groupIds, builtIns, personIds } = parsed.data
  if (channels.includes('text') && !(await textingOn())) return { error: 'Texting is turned off. Refresh the page and pick another way to send.' }
  if (channels.includes('text') && body.length > 1200) return { error: 'Texts can be at most 1,200 characters.' }

  const db = createAdminClient()
  const ids = new Set(personIds)
  const labels: string[] = []
  if (groupIds.length) {
    const [{ data: groups }, { data: members }] = await Promise.all([
      db.from('contact_groups').select('name').in('id', groupIds),
      db.from('contact_group_members').select('person_id').in('group_id', groupIds),
    ])
    labels.push(...(groups ?? []).map((g) => g.name))
    for (const m of members ?? []) ids.add(m.person_id)
  }
  for (const b of builtIns) {
    labels.push(BUILT_IN[b])
    for (const id of await builtInIds(db, b)) ids.add(id)
  }
  if (!ids.size) return { error: 'Choose who should get this message.' }

  const all = [...ids]
  const people: { id: string; first_name: string; display_name: string | null; email: string | null; phone: string | null }[] = []
  for (let i = 0; i < all.length; i += 200) {
    const { data } = await db.from('people').select('id, first_name, display_name, email, phone').in('id', all.slice(i, i + 200)).eq('archived', false).eq('deceased', false)
    people.push(...(data ?? []))
  }
  if (!people.length) return { error: 'None of the chosen people can be messaged.' }
  if (personIds.length) labels.push(personIds.length === 1 ? people.find((p) => p.id === personIds[0])?.display_name ?? '1 person' : `${personIds.length} people`)

  const consents = new Map<string, { texts: boolean; emails: boolean }>()
  for (let i = 0; i < people.length; i += 200) {
    const { data } = await db.from('consents').select('person_id, texts, emails').in('person_id', people.slice(i, i + 200).map((p) => p.id))
    for (const c of data ?? []) consents.set(c.person_id, c)
  }

  const { data: comm, error } = await db.from('communications').insert({
    subject, body, channels, audience: labels.join(', ').slice(0, 500), recipient_count: people.length, created_by: v.userId,
  }).select('id').single()
  if (error) return { error: error.message }

  const signIn = `${env.siteUrl}/login`
  const vars = (p: (typeof people)[number]) => ({ first_name: p.first_name, name: p.display_name, sign_in_link: signIn })
  const from = v.displayName ? `\n\n— ${v.displayName}, Kingdom Apostolic Ministries` : '\n\n— Kingdom Apostolic Ministries'

  type Status = DeliveryStatus | 'opted_out' | 'no_contact'
  const emailStatus = new Map<string, Status>()
  const textStatus = new Map<string, Status>()

  if (channels.includes('email')) {
    const sendable = people.filter((p) => {
      if (consents.get(p.id)?.emails === false) return emailStatus.set(p.id, 'opted_out'), false
      if (!p.email) return emailStatus.set(p.id, 'no_contact'), false
      return true
    })
    const results = await sendEmailBatch(sendable.map((p) => ({
      to: p.email!, subject: fillTemplate(subject, vars(p)),
      text: `${fillTemplate(body, vars(p))}${from}\n\nKAM Care: ${signIn}`,
    })))
    sendable.forEach((p, i) => emailStatus.set(p.id, results[i]))
  }
  if (channels.includes('text')) {
    const sendable = people.filter((p) => {
      if (consents.get(p.id)?.texts === false) return textStatus.set(p.id, 'opted_out'), false
      if (!p.phone) return textStatus.set(p.id, 'no_contact'), false
      return true
    })
    const results = await pool(sendable, 5, (p) => sendSms(p.phone, fillTemplate(body, vars(p))))
    sendable.forEach((p, i) => textStatus.set(p.id, results[i]))
  }

  const rows = people.map((p) => ({
    communication_id: comm.id, person_id: p.id, in_app: channels.includes('app'),
    email_status: emailStatus.get(p.id) ?? null, text_status: textStatus.get(p.id) ?? null,
  }))
  for (let i = 0; i < rows.length; i += 500) {
    const { error: e } = await db.from('communication_recipients').insert(rows.slice(i, i + 500))
    if (e) return { error: `Sent, but the delivery log failed to save: ${e.message}` }
  }

  const tally = (m: Map<string, Status>) => [...m.values()].reduce<Record<string, number>>((acc, s) => ((acc[s] = (acc[s] ?? 0) + 1), acc), {})
  const stats: Record<string, Record<string, number>> = {}
  if (channels.includes('email')) stats.email = tally(emailStatus)
  if (channels.includes('text')) stats.text = tally(textStatus)
  await db.from('communications').update({ stats }).eq('id', comm.id)
  revalidatePath('/admin/communications')
  return { ok: `Sent to ${people.length} ${people.length === 1 ? 'person' : 'people'}.`, stats }
}

// ─── Groups ─────────────────────────────────────────────────────────────────

export async function createGroup(name: string): Promise<{ id?: string; error?: string }> {
  const v = await assertStaff()
  const n = z.string().trim().min(2).max(80).safeParse(name)
  if (!n.success) return { error: 'Group names are 2 to 80 characters.' }
  const { data, error } = await createAdminClient().from('contact_groups').insert({ name: n.data, created_by: v.userId }).select('id').single()
  if (error) return { error: /duplicate|unique/i.test(error.message) ? 'A group with that name already exists.' : error.message }
  revalidatePath('/admin/communications')
  return { id: data.id }
}

export async function addToGroup(groupId: string, personIds: string[]) {
  await assertStaff()
  const g = uuid.parse(groupId)
  const ids = z.array(uuid).max(500).parse(personIds)
  if (ids.length) {
    const { error } = await createAdminClient().from('contact_group_members').upsert(ids.map((person_id) => ({ group_id: g, person_id })), { onConflict: 'group_id,person_id', ignoreDuplicates: true })
    if (error) throw error
  }
  revalidatePath(`/admin/communications/groups/${g}`)
  revalidatePath('/admin/communications')
}

export async function removeFromGroup(fd: FormData) {
  await assertStaff()
  const g = uuid.parse(fd.get('groupId'))
  const p = uuid.parse(fd.get('personId'))
  await createAdminClient().from('contact_group_members').delete().eq('group_id', g).eq('person_id', p)
  revalidatePath(`/admin/communications/groups/${g}`)
  revalidatePath('/admin/communications')
}

export async function renameGroup(fd: FormData) {
  await assertStaff()
  const g = uuid.parse(fd.get('groupId'))
  const name = z.string().trim().min(2).max(80).parse(fd.get('name'))
  await createAdminClient().from('contact_groups').update({ name }).eq('id', g)
  revalidatePath(`/admin/communications/groups/${g}`)
  revalidatePath('/admin/communications')
}

/** Deletes the list only. The people stay in KAM Care, and past messages keep their history. */
export async function deleteGroup(fd: FormData) {
  await assertStaff()
  const g = uuid.parse(fd.get('groupId'))
  await createAdminClient().from('contact_groups').delete().eq('id', g)
  revalidatePath('/admin/communications')
  redirect('/admin/communications')
}

/** Admins switch texting on or off for the whole app. Nothing else is changed or deleted. */
export async function setTexting(formData: FormData) {
  await assertStaff({ admin: true })
  const { error } = await createAdminClient().from('app_settings').upsert({ key: TEXTING_KEY, value: formData.get('on') === 'true', updated_at: new Date().toISOString() })
  if (error) throw error
  revalidatePath('/', 'layout')
}
