'use client'
import { useState } from 'react'
import { PickedTick } from '@/components/ui'
import { submitPractical } from '../actions'
import { SubmitArea, optionCardClass, textareaClass } from '../parts'
import { SubmitButton } from '../submit-button'

const ITEMS = [
  { value: 'groceries', title: 'Groceries', sub: 'KAM Food Pantries' },
  { value: 'holiday', title: 'Holiday help', sub: 'Free Holiday Assistance' },
  { value: 'bills', title: 'Bills & rent', sub: 'Total Restoration' },
  { value: 'ride', title: 'A ride', sub: 'Church, doctor, errands' },
  { value: 'counseling', title: 'Counseling', sub: 'Confidential sessions' },
  { value: 'other', title: 'Other resources', sub: 'Community partners, 211' },
]

export function HelpForm({ texting }: { texting: boolean }) {
  const [picked, setPicked] = useState<string[]>([])
  return (
    <form action={submitPractical}>
      <fieldset>
        <legend className="sr-only">What would help</legend>
        <div className="grid grid-cols-2 gap-3">
          {ITEMS.map((i) => (
            <label key={i.value} className={optionCardClass + ' min-h-28 p-5'}>
              <input
                type="checkbox"
                name="items"
                value={i.value}
                className="sr-only"
                onChange={(e) => setPicked((p) => (e.target.checked ? [...p, i.value] : p.filter((x) => x !== i.value)))}
              />
              <PickedTick className="top-3 right-3 size-5 text-navy-800" />
              <span className="block pr-4 text-xl font-semibold">{i.title}</span>
              <span className="mt-1 block text-base text-ink-muted">{i.sub}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="mt-6 block">
        <span className="mb-3 block text-lg font-semibold">Anything we should know?</span>
        <textarea name="body" rows={3} maxLength={2000} className={textareaClass} />
      </label>
      <label className="mt-6 block">
        <span className="mb-3 block text-lg font-semibold">Best way to reach you</span>
        <select name="contact_pref" defaultValue={texting ? 'text' : 'call'} className={textareaClass + ' py-3'}>
          {texting && <option value="text">Text me</option>}
          <option value="call">Call me</option>
          <option value="email">Email me</option>
        </select>
      </label>
      <SubmitArea>
        <SubmitButton disabled={!picked.length}>{picked.length ? `Ask for help · ${picked.length} picked` : 'Pick at least one'}</SubmitButton>
      </SubmitArea>
    </form>
  )
}
