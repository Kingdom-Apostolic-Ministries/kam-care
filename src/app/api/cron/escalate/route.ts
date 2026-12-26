import { runCron } from '@/lib/cron-run'
import { escalateOverdue, promoteDueTasks } from '@/lib/care/engine'
import { sendDailyNotifications } from '@/lib/care/notify'

export const maxDuration = 60

/**
 * Hourly: scheduled tasks whose day has come become due; once a day at the chosen hour, the morning
 * email, membership pastor email and sign-in reminders go out; late tasks move to level 2.
 */
export function GET(request: Request) {
  return runCron(request, 'escalate', async (db) => ({
    tasksDue: await promoteDueTasks(db),
    escalated: await escalateOverdue(db),
    daily: await sendDailyNotifications(db),
  }))
}
