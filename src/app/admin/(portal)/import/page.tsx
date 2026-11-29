import type { Metadata } from 'next'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { fmtShort } from '@/lib/dates'
import { Card, CardHeader, PageTitle } from '@/components/ui'
import { ImportClient } from './import-client'

export const metadata: Metadata = { title: 'Import people' }

const ACCESS_LABEL: Record<string, string> = { member: 'Members', care_leader: 'Care leaders', staff: 'Staff', pastor: 'Pastors' }

export default async function ImportPage() {
  const v = await requireStaff()
  const sb = await createClient()
  const { data: imports } = await sb
    .from('people_imports')
    .select('id, file_name, granted_role, stats, created_at, group:contact_groups(name)')
    .order('created_at', { ascending: false })
    .limit(10)

  return (
    <div className="mx-auto max-w-[1180px] space-y-6">
      <PageTitle title="Import people" subtitle="Bulk add members and leaders from a spreadsheet. Silent: nobody is emailed." />
      <ImportClient isPastor={v.role === 'pastor'} />
      {!!imports?.length && (
        <Card>
          <CardHeader title="Recent imports" />
          <ul className="divide-y divide-line text-sm">
            {imports.map((i) => {
              const s = i.stats as { created?: number; updated?: number; skipped?: number }
              const group = (i.group as { name: string } | null)?.name
              return (
                <li key={i.id} className="flex flex-wrap justify-between gap-2 px-5 py-3">
                  <span>
                    <b>{i.file_name ?? 'Spreadsheet'}</b> · {ACCESS_LABEL[i.granted_role]}{group ? ` · group “${group}”` : ''}
                  </span>
                  <span className="text-ink-muted">
                    {s.created ?? 0} added · {s.updated ?? 0} already here · {s.skipped ?? 0} skipped · {fmtShort(i.created_at)}
                  </span>
                </li>
              )
            })}
          </ul>
        </Card>
      )}
    </div>
  )
}
