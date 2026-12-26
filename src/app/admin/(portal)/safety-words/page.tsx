import type { Metadata } from 'next'
import { requireStaff } from '@/lib/auth'
import { SAFETY_GROUPS } from '@/lib/care/safety'
import { safetyWords } from '@/lib/care/safety-words'
import { fmtShort } from '@/lib/dates'
import { createAdminClient } from '@/lib/supabase/admin'
import { Card, CardHeader, Empty, PageTitle, Pill } from '@/components/ui'
import { AddedPhrase, AddPhrase, ToggleWord, TrySentence } from './controls'

export const metadata: Metadata = { title: 'Safety words' }

export default async function SafetyWordsPage() {
  const viewer = await requireStaff()
  const words = await safetyWords(createAdminClient())
  const canEdit = viewer.role === 'pastor'

  return (
    <div className="mx-auto max-w-5xl">
      <PageTitle title="Safety words" subtitle="When a note or request contains one of these, a pastor gets an urgent alert to call that day, and the member sees 988 and 911." />
      {!canEdit && <p className="mb-6 rounded-lg bg-gold-100 p-3 text-sm text-high">Only pastors can change this list.</p>}

      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <div className="space-y-6">
          <Card className="pb-2">
            <CardHeader title="Phrases you added" />
            {!words.added.length && <Empty>None yet.</Empty>}
            <ul className="divide-y divide-line px-5">
              {words.added.map((p) => <li key={p} className="py-3">{canEdit ? <AddedPhrase phrase={p} /> : p}</li>)}
            </ul>
          </Card>
          {SAFETY_GROUPS.map((g) => (
            <Card key={g.title} className="pb-2">
              <CardHeader title={g.title} />
              <ul className="divide-y divide-line px-5">
                {g.items.map((i) => {
                  const on = !words.off.includes(i.id)
                  return (
                    <li key={i.id} className="flex items-start justify-between gap-4 py-3">
                      <span className={on ? '' : 'text-ink-muted line-through'}>{i.label}</span>
                      <span className="flex shrink-0 items-center gap-3">
                        {!on && <Pill tone="warn">Off</Pill>}
                        {canEdit && <ToggleWord id={i.id} label={i.label} on={on} />}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </Card>
          ))}
        </div>

        <div className="space-y-6">
          {canEdit && <Card className="h-fit p-5"><h2 className="mb-3 text-lg font-semibold">Add a phrase</h2><AddPhrase /></Card>}
          <Card className="h-fit p-5"><h2 className="mb-3 text-lg font-semibold">Try a sentence</h2><TrySentence /></Card>
          <Card className="h-fit p-5 text-sm">
            <h2 className="text-lg font-semibold">How the list works</h2>
            <p className="mt-2 text-ink-muted">Built-in entries also catch close variations, like “himself” for “myself”. To reword one, turn it off and add your own phrase. Changes apply to new notes right away.</p>
            <p className="mt-2 text-ink-muted">No list catches everything. Keep reading what people write.</p>
          </Card>
          {!!words.log.length && (
            <Card className="h-fit p-5 text-sm">
              <h2 className="text-lg font-semibold">Recent changes</h2>
              <ul className="mt-2 space-y-2">
                {words.log.slice(0, 10).map((l) => <li key={l.at}>{l.what}<span className="block text-xs text-ink-muted">{l.by}, {fmtShort(l.at)}</span></li>)}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
