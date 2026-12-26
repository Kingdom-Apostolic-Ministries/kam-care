'use client'
import { linkButtonClass } from '@/components/ui'
import { useActionState } from 'react'
import { removeTeam, type FormState } from './actions'

export function RemoveLeader({ teamId, name, openTasks, isTeam = false }: { teamId: string; name: string; openTasks: number; isTeam?: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(removeTeam, {})
  return (
    <form
      action={action}
      onSubmit={(e) => {
        const tasks = openTasks ? `\n\nTheir ${openTasks} open task${openTasks === 1 ? '' : 's'} will go back to Unassigned.` : ''
        if (!confirm(`Remove ${name} from care teams?${tasks}\n\nThis doesn’t change what they can sign in to. Use Edit for that.`)) e.preventDefault()
      }}
    >
      <input type="hidden" name="teamId" value={teamId} />
      <button disabled={pending} className={linkButtonClass('urgent')}>
        {pending ? 'Removing…' : isTeam ? 'Remove team' : 'Remove'}
      </button>
      {state.error && <p role="status" className="text-xs font-normal text-urgent">{state.error}</p>}
    </form>
  )
}
