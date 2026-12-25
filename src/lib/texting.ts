import 'server-only'
import { cache } from 'react'
import { createAdminClient } from '@/lib/supabase/admin'

export const TEXTING_KEY = 'texting_enabled'

/**
 * Whether KAM Care offers and sends texts. Admins switch it under Communications. Off until someone
 * turns it on, and off if the setting can't be read, so a text is never sent by accident.
 */
export const textingOn = cache(async (): Promise<boolean> => {
  const { data } = await createAdminClient().from('app_settings').select('value').eq('key', TEXTING_KEY).maybeSingle()
  return data?.value === true
})
