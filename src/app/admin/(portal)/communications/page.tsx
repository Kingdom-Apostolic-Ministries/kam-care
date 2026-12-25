import type { Metadata } from 'next'
import Link from 'next/link'
import { z } from 'zod'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { textingOn } from '@/lib/texting'
import { env } from '@/lib/env'
import { fmtShort } from '@/lib/dates'
import { Card, CardHeader, Empty, PageTitle, Pill, buttonClass } from '@/components/ui'
import { setTexting } from './actions'
import { Composer } from './composer'
import { NewGroup } from './new-group'
import { SubmitTexting } from './submit-texting'

export const metadata: Metadata = { title: 'Communications' }

const CHANNEL_LABEL: Record<string, string> = { app: 'App', email: 'Email', text: 'Text' }

/** The one switch for texting. Turning it off hides it everywhere and keeps everything saved. */
function TextingCard({ on, canEdit }: { on: boolean; canEdit: boolean }) {
  const { accountSid, authToken, messagingServiceSid } = env.twilio
  const ready = !!(accountSid && authToken && messagingServiceSid)
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Texting</h2>
        <Pill tone={on ? 'ok' : 'neutral'}>{on ? 'On' : 'Off'}</Pill>
      </div>
      <p className="mt-1 text-sm text-ink-muted">
        {on
          ? 'Staff can text members from KAM Care. Turning it off hides texting and stops every text. Nothing is deleted.'
          : 'Text options are hidden and no texts are sent. Past texts, templates and members’ choices are kept.'}
      </p>
      {!ready && <p className="mt-3 rounded-lg bg-gold-100 p-3 text-sm text-high">The texting service (Twilio) isn’t set up yet, so texts won’t send even when this is on.</p>}
      {canEdit ? (
        <form action={setTexting} className="mt-4">
          <input type="hidden" name="on" value={String(!on)} />
          <SubmitTexting on={on} />
        </form>
      ) : <p className="mt-3 text-sm text-ink-muted">Only admins can change this.</p>}
    </Card>
  )
}

export default async function CommunicationsPage({ searchParams }: { searchParams: Promise<{ to?: string }> }) {
  const viewer = await requireStaff()
  const { to } = await searchParams
  const sb = await createClient()

  const toId = z.guid().safeParse(to).success ? to! : null
  const [{ data: groups }, { data: history }, { data: toPerson }, texting] = await Promise.all([
    sb.from('contact_groups').select('id, name, members:contact_group_members(count)').order('name'),
    sb.from('communications').select('id, subject, channels, audience, recipient_count, stats, created_at').order('created_at', { ascending: false }).limit(25),
    toId ? sb.from('people').select('id, display_name, email, phone').eq('id', toId).maybeSingle() : Promise.resolve({ data: null }),
    textingOn(),
  ])
  const groupList = (groups ?? []).map((g) => ({ id: g.id, name: g.name, count: (g.members as unknown as { count: number }[])[0]?.count ?? 0 }))

  // In-app read counts for the history list.
  const ids = (history ?? []).map((h) => h.id)
  const { data: reads } = ids.length
    ? await sb.from('communication_recipients').select('communication_id').in('communication_id', ids).not('read_at', 'is', null)
    : { data: [] as { communication_id: string }[] }
  const readCount = new Map<string, number>()
  for (const r of reads ?? []) readCount.set(r.communication_id, (readCount.get(r.communication_id) ?? 0) + 1)

  return (
    <div className="mx-auto max-w-[1180px] space-y-6">
      <PageTitle
        title="Communications"
        subtitle={`Message leaders and members one by one or as groups, in the app${texting ? ', by email or by text' : ' or by email'}.`}
        right={<Link href="/admin/import" className={buttonClass('secondary')}>Import people</Link>}
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card>
          <CardHeader title="New message" />
          <Composer
            key={toId ?? 'new'}
            groups={groupList}
            texting={texting}
            initialPeople={toPerson ? [{ id: toPerson.id, name: toPerson.display_name ?? '', detail: toPerson.email ?? toPerson.phone ?? '' }] : []}
          />
        </Card>

        <div className="space-y-6">
        <Card>
          <CardHeader title="Groups" subtitle="Imports create these. Open one to add or remove people." />
          {groupList.length ? (
            <ul className="divide-y divide-line border-y border-line text-sm">
              {groupList.map((g) => (
                <li key={g.id}>
                  <Link href={`/admin/communications/groups/${g.id}`} className="flex justify-between px-5 py-2.5 hover:bg-canvas">
                    <span className="font-medium">{g.name}</span>
                    <span className="text-ink-muted">{g.count}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <Empty>No groups yet.</Empty>}
          <div className="pt-4"><NewGroup /></div>
        </Card>
        <TextingCard on={texting} canEdit={viewer.isAdmin} />
        </div>
      </div>

      <Card>
        <CardHeader title="Sent" />
        {history?.length ? (
          <ul className="divide-y divide-line border-t border-line text-sm">
            {history.map((h) => {
              const stats = h.stats as Record<string, Record<string, number>>
              return (
                <li key={h.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <p className="font-semibold">{h.subject}</p>
                    <p className="text-ink-muted">To {h.audience} · {h.recipient_count} {h.recipient_count === 1 ? 'person' : 'people'}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    {h.channels.map((c) => {
                      const s = stats?.[c]
                      const detail = c === 'app' ? `${readCount.get(h.id) ?? 0} read` : s ? `${s.sent ?? 0} sent${s.failed ? `, ${s.failed} failed` : ''}${s.not_configured ? ', not set up' : ''}` : ''
                      return <Pill key={c} tone={s?.failed ? 'warn' : 'neutral'}>{CHANNEL_LABEL[c]}{detail ? ` · ${detail}` : ''}</Pill>
                    })}
                    <span className="ml-1 text-ink-muted">{fmtShort(h.created_at)}</span>
                  </div>
                </li>
              )
            })}
          </ul>
        ) : <Empty>No messages sent yet.</Empty>}
      </Card>
    </div>
  )
}
