'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { assertStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { SEND_HOURS } from '@/lib/care/notify'

const MOMENTS = ['birth', 'wedding', 'promotion', 'award', 'anniversary', 'work_anniversary', 'moved', 'sickness', 'bereavement', 'job_loss', 'shut_in', 'birthday', 'other'] as const

const TemplateSchema = z.object({
  id: z.union([z.literal(''), z.guid()]).optional(),
  name: z.string().trim().min(2).max(80),
  channel: z.enum(['text', 'call', 'visit', 'email', 'app', 'card']),
  momentType: z.union([z.literal(''), z.enum(MOMENTS)]).optional(),
  body: z.string().trim().min(2).max(1600),
})

export async function saveTemplate(formData: FormData) {
  await assertStaff()
  const v = TemplateSchema.parse(Object.fromEntries(formData))
  const supabase = await createClient()
  const row = { name: v.name, channel: v.channel, moment_type: v.momentType || null, body: v.body, updated_at: new Date().toISOString() }
  const { error } = v.id
    ? await supabase.from('message_templates').update(row).eq('id', v.id)
    : await supabase.from('message_templates').insert(row)
  if (error) throw error
  revalidatePath('/admin/templates')
}

export async function deleteTemplate(formData: FormData) {
  await assertStaff()
  const id = z.guid().parse(formData.get('id'))
  const supabase = await createClient()
  const { error } = await supabase.from('message_templates').delete().eq('id', id)
  if (error) throw error
  revalidatePath('/admin/templates')
}

const NotifySchema = z.object({
  sendHour: z.coerce.number().int().min(SEND_HOURS.min).max(SEND_HOURS.max),
  nudgeAfterHours: z.coerce.number().int().min(1).max(168),
  loginReminderDays: z.coerce.number().int().min(1).max(30),
})

/** Admins set when the daily overdue nudges and sign-in reminders go out. */
export async function saveNotificationSettings(formData: FormData) {
  await assertStaff({ admin: true })
  const v = NotifySchema.parse(Object.fromEntries(formData))
  const updated_at = new Date().toISOString()
  const { error } = await createAdminClient().from('app_settings').upsert([
    { key: 'notify_send_hour', value: v.sendHour, updated_at },
    { key: 'nudge_after_hours', value: v.nudgeAfterHours, updated_at },
    { key: 'login_reminder_days', value: v.loginReminderDays, updated_at },
  ])
  if (error) throw error
  revalidatePath('/admin/templates')
}
