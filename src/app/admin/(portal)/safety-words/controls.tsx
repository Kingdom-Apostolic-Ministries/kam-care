'use client'
import { useActionState, useState } from 'react'
import { Button, Field, inputClass, linkButtonClass } from '@/components/ui'
import { saveSafetyWord, trySentence, type SaveState, type TryState } from './actions'

const Problem = ({ state }: { state: SaveState }) => state.error ? <p role="alert" className="mt-1 text-sm text-urgent">{state.error}</p> : null

/** Turns a built-in entry on or off. Turning one off asks first. */
export function ToggleWord({ id, label, on }: { id: string; label: string; on: boolean }) {
  const [state, action, pending] = useActionState(saveSafetyWord, {})
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (on && !window.confirm(`Turn off “${label}”?\n\nNotes with these words will no longer alert a pastor.`)) e.preventDefault()
      }}
    >
      <input type="hidden" name="type" value={on ? 'off' : 'on'} />
      <input type="hidden" name="id" value={id} />
      <button disabled={pending} className={linkButtonClass(on ? 'urgent' : undefined)} aria-label={`Turn ${on ? 'off' : 'on'} ${label}`}>{pending ? 'Saving…' : on ? 'Turn off' : 'Turn on'}</button>
      <Problem state={state} />
    </form>
  )
}

export function AddPhrase() {
  // Controlled, so a refused phrase stays in the box.
  const [phrase, setPhrase] = useState('')
  const [state, action, pending] = useActionState<SaveState, FormData>(async (prev, formData) => {
    const result = await saveSafetyWord(prev, formData)
    if (result.saved) setPhrase('')
    return result
  }, {})
  return (
    <form action={action}>
      <input type="hidden" name="type" value="add" />
      <Field label="New word or phrase" hint="Matches whole words, exactly as typed. Capitals, accents and apostrophes don’t matter. Add each variation on its own.">
        <input name="phrase" required maxLength={80} value={phrase} onChange={(e) => setPhrase(e.target.value)} className={inputClass} />
      </Field>
      <Problem state={state} />
      <Button size="sm" disabled={pending} className="mt-3">{pending ? 'Saving…' : 'Add phrase'}</Button>
      {state.saved && <span role="status" className="ml-3 text-sm text-ok">Added</span>}
    </form>
  )
}

export function AddedPhrase({ phrase }: { phrase: string }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(phrase)
  const [state, action, pending] = useActionState(saveSafetyWord, {})
  if (!editing) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span>{phrase}</span>
        <div className="flex gap-3">
          <button type="button" onClick={() => setEditing(true)} className={linkButtonClass()} aria-label={`Edit ${phrase}`}>Edit</button>
          <form action={action} onSubmit={(e) => { if (!window.confirm(`Remove “${phrase}”?\n\nNotes with this phrase will no longer alert a pastor.`)) e.preventDefault() }}>
            <input type="hidden" name="type" value="remove" />
            <input type="hidden" name="phrase" value={phrase} />
            <button disabled={pending} className={linkButtonClass('urgent')} aria-label={`Remove ${phrase}`}>Remove</button>
          </form>
        </div>
        <Problem state={state} />
      </div>
    )
  }
  return (
    <form action={action}>
      <input type="hidden" name="type" value="edit" />
      <input type="hidden" name="from" value={phrase} />
      <div className="flex flex-wrap items-center gap-3">
        <input name="phrase" required maxLength={80} aria-label="Phrase" value={value} onChange={(e) => setValue(e.target.value)} className={`${inputClass} min-w-0 flex-1`} />
        <Button size="sm" disabled={pending}>Save</Button>
        <button type="button" onClick={() => { setValue(phrase); setEditing(false) }} className={linkButtonClass()}>Cancel</button>
      </div>
      <Problem state={state} />
    </form>
  )
}

export function TrySentence() {
  const [state, action, pending] = useActionState<TryState, FormData>(trySentence, null)
  return (
    <form action={action}>
      <Field label="Type what someone might write"><textarea name="text" required rows={3} maxLength={1000} className={inputClass} /></Field>
      <Button size="sm" variant="secondary" disabled={pending} className="mt-3">Check</Button>
      {state && (
        <p role="status" className="mt-3 text-sm">
          “{state.text}” {state.match ? <strong className="text-urgent">alerts a pastor, because of “{state.match}”.</strong> : <strong>does not raise an alert.</strong>}
        </p>
      )}
    </form>
  )
}
