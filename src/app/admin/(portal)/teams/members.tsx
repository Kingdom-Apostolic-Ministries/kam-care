'use client'
import { useActionState, useState } from 'react'
import { Button, linkButtonClass } from '@/components/ui'
import type { PersonHit } from '../communications/actions'
import { PersonPicker } from '../communications/composer'
import { addMember, removeMember, type FormState } from './actions'

export function AddMember({ teamId, teamName, memberIds }: { teamId: string; teamName: string; memberIds: string[] }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={linkButtonClass()} aria-label={`Add member to ${teamName}`}>Add member</button>
      {open && <AddDialog teamId={teamId} teamName={teamName} memberIds={memberIds} close={() => setOpen(false)} />}
    </>
  )
}

function AddDialog({ teamId, teamName, memberIds, close }: { teamId: string; teamName: string; memberIds: string[]; close: () => void }) {
  const [person, setPerson] = useState<PersonHit | null>(null)
  const [state, action, pending] = useActionState<FormState, FormData>(async (prev, formData) => {
    const result = await addMember(prev, formData)
    if (result.ok) close()
    return result
  }, {})
  const titleId = `add-member-${teamId}`
  return (
    <div className="fixed inset-0 z-30 flex items-start justify-center overflow-y-auto bg-ink/40 p-4 text-sm font-normal sm:items-center" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <form action={action} className="w-full max-w-lg space-y-4 rounded-xl bg-white p-6 shadow-xl">
        <h2 id={titleId} className="text-lg font-semibold">Add a member to {teamName}</h2>
        <p className="text-ink-muted">They’ll get an email for each new task given to this team, and can see its open tasks, including private ones.</p>
        <input type="hidden" name="teamId" value={teamId} />
        <input type="hidden" name="personId" value={person?.id ?? ''} />
        {person ? (
          <div className="flex items-center justify-between gap-3 rounded-lg bg-canvas px-3 py-2">
            <span className="min-w-0 break-words"><b>{person.name}</b> <span className="text-ink-muted">{person.detail}</span></span>
            <button type="button" onClick={() => setPerson(null)} className={linkButtonClass()}>Change</button>
          </div>
        ) : <PersonPicker onPick={setPerson} placeholder="Search by name or email" addedIds={memberIds} />}
        <p className="text-ink-muted">To see tasks they also need at least Care leader access. Set it with Edit on their member page.</p>
        {state.error && <p className="rounded-lg bg-urgent-bg px-3 py-2 text-urgent" role="alert">{state.error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={close}>Cancel</Button>
          <Button type="submit" disabled={pending || !person}>{pending ? 'Adding…' : 'Add member'}</Button>
        </div>
      </form>
    </div>
  )
}

export function RemoveMember({ teamId, teamName, personId, name }: { teamId: string; teamName: string; personId: string; name: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(removeMember, {})
  return (
    <form
      action={action}
      className="inline"
      onSubmit={(e) => { if (!confirm(`Remove ${name} from ${teamName}?\n\nThey’ll stop getting its alerts and seeing its tasks. The tasks stay with the team.`)) e.preventDefault() }}
    >
      <input type="hidden" name="teamId" value={teamId} />
      <input type="hidden" name="personId" value={personId} />
      <button disabled={pending} className={`${linkButtonClass('urgent')} ml-1 text-xs`} aria-label={`Remove ${name} from ${teamName}`}>{pending ? 'Removing…' : 'Remove'}</button>
      {state.error && <span role="alert" className="block text-urgent">{state.error}</span>}
    </form>
  )
}
