'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'

/** Marks one of the viewer's own in-app messages read (the database function checks it's theirs). */
export async function markMessageRead(fd: FormData) {
  const id = z.guid().parse(fd.get('id'))
  const sb = await createClient()
  await sb.rpc('mark_message_read', { p_communication: id })
  revalidatePath('/home')
  revalidatePath('/leader')
}
