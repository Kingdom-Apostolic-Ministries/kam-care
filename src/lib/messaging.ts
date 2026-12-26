import 'server-only'
import { env } from '@/lib/env'
import { textingOn } from '@/lib/texting'

/** not_configured also covers texting being switched off: nothing was sent. */
export type DeliveryStatus = 'sent' | 'failed' | 'not_configured'

/** Sends a text through Twilio. Returns not_configured when texting is off or Twilio isn't set up yet. */
export async function sendSms(to: string | null | undefined, body: string): Promise<DeliveryStatus> {
  const { accountSid, authToken, messagingServiceSid } = env.twilio
  if (!to) return 'failed'
  if (!(await textingOn())) return 'not_configured'
  if (!accountSid || !authToken || !messagingServiceSid) {
    console.info('[sms:not_configured]', to.slice(-4), body.slice(0, 60))
    return 'not_configured'
  }
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${accountSid}:${authToken}`).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ To: to, MessagingServiceSid: messagingServiceSid, Body: body }),
  })
  if (!res.ok) console.error('[sms:failed]', res.status, await res.text().catch(() => ''))
  return res.ok ? 'sent' : 'failed'
}

/** Sends an email through Resend. */
export async function sendEmail(to: string | null | undefined, subject: string, text: string): Promise<DeliveryStatus> {
  const { apiKey, from } = env.resend
  if (!to) return 'failed'
  if (!apiKey) {
    console.info('[email:not_configured]', subject)
    return 'not_configured'
  }
  const send = () => fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to, subject, text }),
  })
  let res = await send()
  // Resend allows only a few emails a second, so several leaders at once can hit the limit.
  for (let attempt = 1; res.status === 429 && attempt <= 4; attempt++) {
    const wait = Math.min(Number(res.headers.get('retry-after') ?? 1) || 0, 5)
    await new Promise((r) => setTimeout(r, wait * 1000 + Math.random() * 500 * attempt))
    res = await send()
  }
  if (!res.ok) console.error('[email:failed]', res.status, await res.text().catch(() => ''))
  return res.ok ? 'sent' : 'failed'
}

export function fillTemplate(body: string, vars: Record<string, string | number | undefined | null>) {
  return body.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m))
}

/**
 * Sends many emails through Resend's batch endpoint (up to 100 per request), so a group message
 * doesn't trip Resend's per-second rate limit. Returns one status per message, in order.
 */
export async function sendEmailBatch(messages: { to: string; subject: string; text: string }[]): Promise<DeliveryStatus[]> {
  const { apiKey, from } = env.resend
  if (!apiKey) {
    console.info('[email:not_configured]', messages.length, 'messages')
    return messages.map(() => 'not_configured')
  }
  const out: DeliveryStatus[] = []
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100)
    const res = await fetch('https://api.resend.com/emails/batch', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(chunk.map((m) => ({ from, to: m.to, subject: m.subject, text: m.text }))),
    })
    if (!res.ok) console.error('[email-batch:failed]', res.status, await res.text().catch(() => ''))
    out.push(...chunk.map(() => (res.ok ? 'sent' as const : 'failed' as const)))
    if (i + 100 < messages.length) await new Promise((r) => setTimeout(r, 600))
  }
  return out
}
