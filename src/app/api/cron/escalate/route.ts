import { runCron } from '@/lib/cron-run'
import { escalateOverdue, promoteDueTasks } from '@/lib/care/engine'
import { sendLoginReminders, sendOverdueNudges } from '@/lib/care/notify'

export const maxDuration = 60

/**
 * Hourly: tasks that come due notify their leader; tasks past due get an email nudge (daytime);
 * tasks 48h overdue move up a level; leaders who hold tasks but never signed in get a reminder (daytime).
 */
export function GET(request: Request) {
  return runCron(request, 'escalate', async (db) => ({
    tasksDue: await promoteDueTasks(db),
    nudges: await sendOverdueNudges(db),
    escalated: await escalateOverdue(db),
    loginReminders: await sendLoginReminders(db),
  }))
}
