'use client'
import { useActionState, useState } from 'react'
import { buttonClass, cx } from '@/components/ui'
import { logOutcome, type OutcomeState } from './actions'

type Outcome = 'reached' | 'left_message' | 'needs_pastor'
const CONTACT = ['call', 'text', 'coffee']

/** "How did it go?" Two taps, because "reached" closes the task and "needs a pastor" texts one. */
export function TaskOutcome({ taskId, taskType, name, handedOff }: { taskId: string; taskType: string; name: string; handedOff: boolean }) {
  const [picked, setPicked] = useState<Outcome | null>(null)
  const [state, action, pending] = useActionState(async (prev: OutcomeState, fd: FormData) => {
    const res = await logOutcome(prev, fd)
    if (!res?.error) setPicked(null)
    return res
  }, null)

  const doneLabel = CONTACT.includes(taskType) ? 'We talked' : 'It’s done'
  const options: { value: Outcome; label: string; cls: string; confirm: string; button: string }[] = [
    { value: 'reached', label: doneLabel, cls: 'border-ok/40 bg-ok-bg text-ok', confirm: `This finishes the task, and ${name} leaves your list.`, button: 'Yes, finish it' },
    { value: 'left_message', label: 'Left a message', cls: 'border-high/30 bg-high-bg text-high', confirm: 'The task stays on your list so you can try again.', button: 'Save' },
    ...(handedOff ? [] : [{ value: 'needs_pastor' as const, label: 'Needs a pastor', cls: 'border-urgent/30 bg-urgent-bg text-urgent', confirm: `The pastoral office gets a task to follow up with ${name} today.`, button: 'Ask a pastor' }]),
  ]
  const choice = options.find((o) => o.value === picked)

  return (
    <form action={action} className="mt-5">
      <input type="hidden" name="task_id" value={taskId} />
      <input type="hidden" name="task_type" value={taskType} />
      <input type="hidden" name="outcome" value={picked ?? ''} />
      <p className="mb-2 text-[16px] font-semibold">How did it go?</p>
      {choice ? (
        <div className="rounded-xl bg-canvas p-4" role="group" aria-label={choice.label}>
          <p className="text-lg font-semibold">{choice.label}</p>
          <p className="mt-0.5 text-[16px] text-ink-muted">{choice.confirm}</p>
          <div className="mt-3 flex flex-wrap gap-2.5">
            <button disabled={pending} className={cx(buttonClass('primary', 'lg'), 'grow')}>{pending ? 'Saving…' : choice.button}</button>
            <button type="button" disabled={pending} onClick={() => setPicked(null)} className={buttonClass('secondary', 'lg')}>Go back</button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          {options.map((o) => (
            <button key={o.value} type="button" onClick={() => setPicked(o.value)} className={cx('min-h-12 rounded-xl border px-3 py-3 text-[17px] font-semibold hover:opacity-85', o.value === 'needs_pastor' && 'col-span-2', o.cls)}>
              {o.label}
            </button>
          ))}
        </div>
      )}
      {state?.error && <p role="alert" className="mt-3 text-[16px] text-urgent">{state.error}</p>}
      {state?.ok && !picked && <p role="status" className="mt-3 text-[16px] text-ok">{state.ok}</p>}
    </form>
  )
}
