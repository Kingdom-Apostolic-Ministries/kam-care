'use client'
import Link from 'next/link'
import { useActionState, useState } from 'react'
import { Button, Card, linkButtonClass, Pill } from '@/components/ui'
import type { PersonHit } from '../communications/actions'
import { PersonPicker } from '../communications/composer'
import { setCampusEscalation, setMembershipPastor, type FormState } from './actions'

type Campus = { id: string; name: string; pastor: string | null; active: boolean }

const LEVELS = [
  ['Care team', 'The assigned leader or team gets the task, and a morning reminder while it’s late.'],
  ['Membership pastor', 'Gets a daily email of tasks 3 or more days late, or with nobody to remind.'],
]

export function EscalationCard({ campuses, canEdit }: { campuses: Campus[]; canEdit: boolean }) {
  return (
    <Card className="p-5">
      <h2 className="text-lg font-semibold">Escalation path</h2>
      <ol className="mt-4 space-y-3">
        {LEVELS.map(([title, about], i) => (
          <li key={title} className="flex gap-3 text-sm">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-navy-100 text-xs font-semibold text-navy-900">{i + 1}</span>
            <span><b className="font-semibold">{title}</b><span className="block text-ink-muted">{about}</span></span>
          </li>
        ))}
      </ol>
      <p className="mt-4 rounded-lg bg-urgent-bg p-3 text-sm text-urgent">A safety concern alerts the pastoral office right away, at every campus.</p>
      <Link href="/admin/teams/late" className={`${linkButtonClass()} mt-3`}>See late tasks</Link>
      <h3 className="mt-4 text-sm font-semibold">Membership pastors</h3>
      <ul className="mt-1 divide-y divide-line">
        {campuses.map((c) => <CampusRow key={c.id} campus={c} canEdit={canEdit} />)}
      </ul>
      <p className="mt-2 text-xs text-ink-muted">Where level 2 is off, late tasks stay with the care team{canEdit ? '.' : '. Only pastors can change this.'}</p>
    </Card>
  )
}

function CampusRow({ campus: c, canEdit }: { campus: Campus; canEdit: boolean }) {
  const [choosing, setChoosing] = useState(false)
  const [person, setPerson] = useState<PersonHit | null>(null)
  const [chosen, choose, saving] = useActionState<FormState, FormData>(async (prev, formData) => {
    const result = await setMembershipPastor(prev, formData)
    if (result.ok) { setChoosing(false); setPerson(null) }
    return result
  }, {})
  const [switched, toggle, switching] = useActionState<FormState, FormData>(setCampusEscalation, {})
  const error = choosing ? chosen.error : switched.error
  return (
    <li className="py-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <span><b className="font-semibold">{c.name}</b><span className="block text-ink-muted">{c.pastor ?? (c.active ? 'Pastoral office is covering' : 'Not chosen')}</span></span>
        <Pill tone={c.active ? 'ok' : 'neutral'}>{c.active ? 'Level 2 on' : 'Off'}</Pill>
      </div>
      {canEdit && !choosing && (
        <div className="mt-1 flex gap-4">
          <button type="button" onClick={() => setChoosing(true)} className={linkButtonClass()} aria-label={`${c.pastor ? 'Change' : 'Choose'} the membership pastor for ${c.name}`}>{c.pastor ? 'Change' : 'Choose'}</button>
          {(c.active || c.pastor) && (
            <form action={toggle}>
              <input type="hidden" name="campusId" value={c.id} />
              <input type="hidden" name="on" value={c.active ? 'no' : 'yes'} />
              <button disabled={switching} className={linkButtonClass()} aria-label={`Turn level 2 ${c.active ? 'off' : 'on'} for ${c.name}`}>{switching ? 'Saving…' : c.active ? 'Turn off' : 'Turn on'}</button>
            </form>
          )}
        </div>
      )}
      {choosing && (
        <form action={choose} className="mt-2 space-y-2">
          <input type="hidden" name="campusId" value={c.id} />
          <input type="hidden" name="personId" value={person?.id ?? ''} />
          {person
            ? <p className="rounded-lg bg-canvas px-3 py-2 break-words"><b>{person.name}</b> <span className="text-ink-muted">{person.detail}</span></p>
            : <PersonPicker onPick={setPerson} placeholder={`Search for ${c.name}’s pastor`} />}
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={saving || !person}>{saving ? 'Saving…' : 'Save'}</Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => { setChoosing(false); setPerson(null) }}>Cancel</Button>
          </div>
        </form>
      )}
      {error && <p className="mt-2 rounded-lg bg-urgent-bg px-3 py-2 text-urgent" role="alert">{error}</p>}
    </li>
  )
}
