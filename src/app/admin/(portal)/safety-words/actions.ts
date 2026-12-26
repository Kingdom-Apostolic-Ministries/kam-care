'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { assertStaff } from '@/lib/auth'
import { findSafetyConcern } from '@/lib/care/safety'
import { changeSafetyWords, safetyWords } from '@/lib/care/safety-words'
import { createAdminClient } from '@/lib/supabase/admin'

const Change = z.discriminatedUnion('type', [
  z.object({ type: z.enum(['off', 'on']), id: z.string().max(60) }),
  z.object({ type: z.enum(['add', 'remove']), phrase: z.string().max(200) }),
  z.object({ type: z.literal('edit'), from: z.string().max(200), phrase: z.string().max(200) }),
])

export type SaveState = { error?: string; saved?: boolean }

/** Pastors only: a change here decides who gets an urgent call. */
export async function saveSafetyWord(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const v = await assertStaff({ pastor: true })
  const change = Change.safeParse(Object.fromEntries(formData))
  if (!change.success) return { error: 'That could not be saved. Check the phrase and try again.' }
  const error = await changeSafetyWords(createAdminClient(), v.displayName ?? v.email ?? 'A pastor', change.data)
  if (error) return { error }
  revalidatePath('/admin/safety-words')
  return { saved: true }
}

export type TryState = { text: string; match: string | null } | null

/** Checks a sentence against the saved list. Nothing is stored. */
export async function trySentence(_prev: TryState, formData: FormData): Promise<TryState> {
  await assertStaff()
  const text = String(formData.get('text') ?? '').trim().slice(0, 1000)
  return text ? { text, match: findSafetyConcern(text, await safetyWords(createAdminClient())) } : null
}
