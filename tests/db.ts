import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
// These tests write and delete rows, so they only ever run against a database on this computer.
if (!['127.0.0.1', 'localhost'].includes(URL.canParse(url) ? new URL(url).hostname : '')) {
  throw new Error('Database tests need local Supabase. Run "npm run db:start" and point .env.local at it.')
}
const key = process.env.SUPABASE_SECRET_KEY!

export const db = createClient<Database>(url, key)

/** A client whose first matching request fails, as it would if the database dropped out for a moment. */
export function failingOnce(method: string, table: string) {
  let failed = false
  return createClient<Database>(url, key, {
    global: {
      fetch: async (input, init) => {
        const path = new URL(input instanceof Request ? input.url : String(input)).pathname
        if (!failed && init?.method === method && path === `/rest/v1/${table}`) {
          failed = true
          return new Response(JSON.stringify({ message: 'simulated outage', code: 'TEST' }), { status: 400, headers: { 'Content-Type': 'application/json' } })
        }
        return fetch(input, init)
      },
    },
  })
}

export function ok<T>({ data, error }: { data: T; error: unknown }) {
  if (error) throw error
  return data as NonNullable<T>
}

export const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString()

export async function addPerson(extra: { oc_person_id?: number } = {}) {
  return ok(await db.from('people').insert({ first_name: 'Test', last_name: 'Person', campus_id: 'detroit', ...extra }).select('id').single()).id
}

export async function casesFor(personId: string) {
  return ok(await db.from('care_cases').select('*, tasks!tasks_case_id_fkey(title, due_on, assignee_team_id)').eq('person_id', personId).order('opened_at'))
}

/** A client signed in as one of the demo accounts, so the database's own access rules apply. */
export async function signedInAs(email: string) {
  const client = createClient<Database>(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } })
  const { error } = await client.auth.signInWithPassword({ email, password: 'kamcare-demo' })
  if (error) throw error
  return client
}
