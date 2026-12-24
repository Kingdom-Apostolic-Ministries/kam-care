import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { Button, Card, CardHeader, Empty, PageTitle, buttonClass, cx, inputClass } from '@/components/ui'
import { deleteGroup, removeFromGroup, renameGroup } from '../../actions'
import { AddMember } from './add-member'

export const metadata: Metadata = { title: 'Group' }

export default async function GroupPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff()
  const { id } = await params
  if (!z.guid().safeParse(id).success) notFound()
  const sb = await createClient()
  const [{ data: group }, { data: members }] = await Promise.all([
    sb.from('contact_groups').select('id, name').eq('id', id).maybeSingle(),
    sb.from('contact_group_members').select('person:people(id, display_name, email, phone, last_name, first_name)').eq('group_id', id),
  ])
  if (!group) notFound()
  type P = { id: string; display_name: string; email: string | null; phone: string | null; last_name: string; first_name: string }
  const people = (members ?? []).map((m) => m.person as unknown as P | null).filter((p): p is P => !!p)
    .sort((a, b) => a.last_name.localeCompare(b.last_name) || a.first_name.localeCompare(b.first_name))

  return (
    <div className="mx-auto max-w-[900px] space-y-6">
      <PageTitle
        eyebrow={<Link href="/admin/communications" className="hover:underline">← Communications</Link>}
        title={group.name}
        subtitle={`${people.length} ${people.length === 1 ? 'person' : 'people'}`}
      />

      <Card>
        <CardHeader title="People" />
        <AddMember groupId={group.id} memberIds={people.map((p) => p.id)} />
        {people.length ? (
          <ul className="divide-y divide-line border-t border-line text-sm">
            {people.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                <span className="min-w-0">
                  <Link href={`/admin/members/${p.id}`} className="font-medium hover:underline">{p.display_name}</Link>
                  <span className="block text-xs text-ink-muted">{[p.email, p.phone].filter(Boolean).join(' · ') || 'No contact on file'}</span>
                </span>
                <span className="flex shrink-0 gap-2">
                  <Link href={`/admin/communications?to=${p.id}`} className={buttonClass('ghost', 'sm')}>Message</Link>
                  <form action={removeFromGroup}>
                    <input type="hidden" name="groupId" value={group.id} />
                    <input type="hidden" name="personId" value={p.id} />
                    <Button variant="secondary" size="sm">Remove</Button>
                  </form>
                </span>
              </li>
            ))}
          </ul>
        ) : <Empty>No one in this group yet.</Empty>}
      </Card>

      <Card className="p-5">
        <form action={renameGroup} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="groupId" value={group.id} />
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Rename group</span>
            <input name="name" defaultValue={group.name} minLength={2} maxLength={80} required className={cx(inputClass, 'w-72')} />
          </label>
          <Button variant="secondary">Save name</Button>
        </form>
        <form action={deleteGroup} className="mt-5 border-t border-line pt-5">
          <input type="hidden" name="groupId" value={group.id} />
          <p className="mb-2 text-sm text-ink-muted">Deleting the group removes the list only. The people stay in KAM Care, and sent messages keep their history.</p>
          <Button variant="danger" size="sm">Delete group</Button>
        </form>
      </Card>
    </div>
  )
}
