'use client'
import { useActionState } from 'react'
import { Button, buttonClass, cx, inputClass } from '@/components/ui'
import { reassignLate, type FormState } from '../actions'

export function ReassignLate({ taskId, name, teams, today }: { taskId: string; name: string; teams: { id: string; name: string; empty: boolean }[]; today: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(reassignLate, {})
  return (
    <details className="mt-2">
      <summary className={cx(buttonClass('secondary', 'sm'), 'cursor-pointer list-none')} aria-label={`Reassign the task for ${name}`}>Reassign</summary>
      <form action={action} className="mt-3 flex flex-wrap items-end gap-3 text-sm">
        <input type="hidden" name="taskId" value={taskId} />
        <label className="min-w-52 flex-1"><span className="mb-1 block font-medium">Give it to</span>
          <select name="teamId" required defaultValue="" className={inputClass}>
            <option value="" disabled>Pick a leader</option>
            {teams.map((t) => <option key={t.id} value={t.id} disabled={t.empty}>{t.name}{t.empty && ' (nobody to remind)'}</option>)}
          </select>
        </label>
        <label><span className="mb-1 block font-medium">New due date</span>
          <input type="date" name="dueOn" required min={today} defaultValue={today} className={inputClass} />
        </label>
        <Button type="submit" disabled={pending}>{pending ? 'Saving…' : 'Reassign'}</Button>
      </form>
      {state.error && <p className="mt-2 rounded-lg bg-urgent-bg px-3 py-2 text-sm text-urgent" role="alert">{state.error}</p>}
    </details>
  )
}
