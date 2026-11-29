import { createClient } from '@/lib/supabase/server'
import { fmtShort } from '@/lib/dates'
import { fillTemplate } from '@/lib/messaging'
import { env } from '@/lib/env'
import { markMessageRead } from './actions'

/** Unread messages from the church, sent from Communications with "In the KAM Care app" ticked. */
export async function Inbox({ personId, firstName, className }: { personId: string; firstName: string | null; className?: string }) {
  const sb = await createClient()
  const { data } = await sb
    .from('communication_recipients')
    .select('communication:communications(id, subject, body, created_at)')
    .eq('person_id', personId)
    .eq('in_app', true)
    .is('read_at', null)
    .limit(10)
  const messages = (data ?? [])
    .map((r) => r.communication as unknown as { id: string; subject: string; body: string; created_at: string } | null)
    .filter((m): m is NonNullable<typeof m> => !!m)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
  if (!messages.length) return null
  const vars = { first_name: firstName ?? 'friend', name: firstName ?? 'friend', sign_in_link: `${env.siteUrl}/login` }

  return (
    <section className={className} aria-label="Messages from your church">
      {messages.map((m) => (
        <article key={m.id} className="mb-3 rounded-2xl border border-gold-500/40 bg-white p-5">
          <p className="text-sm font-semibold tracking-[0.12em] text-high uppercase">Message · {fmtShort(m.created_at)}</p>
          <h2 className="mt-1 text-xl font-semibold">{fillTemplate(m.subject, vars)}</h2>
          <p className="mt-2 text-[17px] whitespace-pre-line">{fillTemplate(m.body, vars)}</p>
          <form action={markMessageRead} className="mt-3">
            <input type="hidden" name="id" value={m.id} />
            <button className="rounded-full bg-navy-100 px-4 py-2 text-[15px] font-semibold text-navy-900 hover:opacity-85">Got it</button>
          </form>
        </article>
      ))}
    </section>
  )
}
