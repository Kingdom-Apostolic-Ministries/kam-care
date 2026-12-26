import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { onCareRequest, onCheckin, onLifeMoment } from './engine'

type Db = SupabaseClient<Database>

const ENGINE = { checkins: onCheckin, care_requests: onCareRequest, life_moments: onLifeMoment }
export type IntakeTable = keyof typeof ENGINE

/** Long enough that a first attempt has finished or been cut off. */
const RETRY_AFTER_MIN = 5

/**
 * Runs the care engine for something a person sent in, and records that it finished. Until then
 * the row stays unhandled and retryMissedIntake picks it up. The engine can safely run twice.
 */
export async function runIntake(db: Db, table: IntakeTable, id: string) {
  const { data: row, error } = await db.from(table).select('handled_at').eq('id', id).maybeSingle()
  if (error) throw error
  if (!row || row.handled_at) return
  await ENGINE[table](db, id)
  const { error: markError } = await db.from(table).update({ handled_at: new Date().toISOString() }).eq('id', id)
  if (markError) throw markError
}

/** Tries again with every check-in, request and life moment the care engine never finished. */
export async function retryMissedIntake(db: Db) {
  const before = new Date(Date.now() - RETRY_AFTER_MIN * 60_000).toISOString()
  const stats = { retried: 0, failed: 0 }
  for (const table of Object.keys(ENGINE) as IntakeTable[]) {
    let query = db.from(table).select('id').is('handled_at', null).lt('created_at', before)
    // Moments from OneChurch profiles wait for their date; the daily engine starts those.
    if (table === 'life_moments') query = query.in('source' as never, ['portal', 'leader'] as never)
    const { data, error } = await query.order('created_at').limit(200)
    if (error) throw error
    for (const { id } of data) {
      try {
        await runIntake(db, table, id)
        stats.retried++
      } catch (e) {
        // One bad row shouldn't hold up the rest.
        stats.failed++
        console.error('[care-engine] retry failed', table, id, e)
      }
    }
  }
  return stats
}
