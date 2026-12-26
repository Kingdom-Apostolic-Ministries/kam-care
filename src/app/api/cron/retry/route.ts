import { runCron } from '@/lib/cron-run'
import { retryMissedIntake } from '@/lib/care/intake'
import { resendSafetyAlerts } from '@/lib/care/notify'
import { isOneChurchConfigured } from '@/lib/onechurch/client'
import { retryFailedWebhooks } from '@/lib/onechurch/sync'

export const maxDuration = 300

/** Every 10 minutes: try again with anything the care engine, an urgent alert or a OneChurch delivery missed. */
export function GET(request: Request) {
  return runCron(request, 'retry', async (db) => {
    const intake = await retryMissedIntake(db)
    const alerts = await resendSafetyAlerts(db)
    const webhooks = isOneChurchConfigured() ? await retryFailedWebhooks(db) : { retried: 0, failed: 0 }
    // Shows the run as failed, so someone looks into requests that keep failing.
    if (intake.failed) throw new Error(`${intake.failed} member requests still could not be handled (${intake.retried} were)`)
    return { intake, alerts, webhooks }
  })
}
