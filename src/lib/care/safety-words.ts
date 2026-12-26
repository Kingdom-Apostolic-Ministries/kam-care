import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import type { Database } from '@/lib/database.types'
import { createAdminClient } from '@/lib/supabase/admin'
import { hasSafetyConcern, phraseProblem, SAFETY_GROUPS, samePhrase } from './safety'

type Db = SupabaseClient<Database>
const KEY = 'safety_words'
const MAX_ADDED = 200
const LOG_KEPT = 100

const Saved = z.object({
  off: z.array(z.string()),
  added: z.array(z.string()),
  log: z.array(z.object({ at: z.string(), by: z.string(), what: z.string() })),
})
export type SafetyWords = z.infer<typeof Saved>

async function read(db: Db) {
  const { data, error } = await db.from('app_settings').select('value, updated_at').eq('key', KEY).maybeSingle()
  if (error) throw error
  return { words: data ? Saved.parse(data.value) : { off: [], added: [], log: [] }, version: data?.updated_at ?? null }
}

/** The pastors' changes to the safety words. Throws if they can't be read, so the care engine tries again later. */
export async function safetyWords(db: Db): Promise<SafetyWords> {
  return (await read(db)).words
}

/** For member pages, which must show crisis numbers even when the pastors' changes can't be read. */
export async function memberNoteIsUnsafe(text: string | null | undefined) {
  if (!text) return false
  const words = await safetyWords(createAdminClient()).catch((e) => {
    console.error('[safety-words] using the built-in list', e)
    return undefined
  })
  return hasSafetyConcern(text, words)
}

export type SafetyWordChange =
  | { type: 'off'; id: string }
  | { type: 'on'; id: string }
  | { type: 'add'; phrase: string }
  | { type: 'remove'; phrase: string }
  | { type: 'edit'; from: string; phrase: string }

/** Saves one change and who made it. Returns why it couldn't, or null. Check the person's role first. */
export async function changeSafetyWords(db: Db, by: string, change: SafetyWordChange): Promise<string | null> {
  const { words, version } = await read(db)
  let { off, added } = words
  let what: string

  if (change.type === 'off' || change.type === 'on') {
    const item = SAFETY_GROUPS.flatMap((g) => g.items).find((i) => i.id === change.id)
    if (!item) return 'That entry is no longer on the list. Refresh the page.'
    off = off.filter((id) => id !== item.id)
    if (change.type === 'off') off = [...off, item.id]
    what = `Turned ${change.type} “${item.label}”`
  } else if (change.type === 'remove') {
    if (!added.includes(change.phrase)) return 'That phrase was already removed. Refresh the page.'
    added = added.filter((p) => p !== change.phrase)
    what = `Removed “${change.phrase}”`
  } else {
    const phrase = change.phrase.replace(/\s+/g, ' ').trim()
    const problem = phraseProblem(phrase)
    if (problem) return problem
    const from = change.type === 'edit' ? change.from : null
    if (from !== null && !added.includes(from)) return 'That phrase was changed by someone else. Refresh the page.'
    if (added.some((p) => p !== from && samePhrase(p, phrase))) return 'That phrase is already on the list.'
    if (from === null && added.length >= MAX_ADDED) return `The list holds up to ${MAX_ADDED} added phrases. Remove one first.`
    added = from === null ? [...added, phrase] : added.map((p) => (p === from ? phrase : p))
    what = from === null ? `Added “${phrase}”` : `Changed “${from}” to “${phrase}”`
  }

  const at = new Date().toISOString()
  const row = { value: { off, added, log: [{ at, by, what }, ...words.log].slice(0, LOG_KEPT) }, updated_at: at }
  // Only saves over the version it read, so two people can't undo each other's changes.
  const { data, error } = version === null
    ? await db.from('app_settings').upsert({ key: KEY, ...row }, { onConflict: 'key', ignoreDuplicates: true }).select('key')
    : await db.from('app_settings').update(row).eq('key', KEY).eq('updated_at', version).select('key')
  if (error) throw error
  return data.length ? null : 'Someone else just changed the list. Refresh the page and try again.'
}
