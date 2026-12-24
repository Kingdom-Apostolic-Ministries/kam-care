'use client'
import { useActionState, useState, type ChangeEvent } from 'react'
import { Button, Field, inputClass } from '@/components/ui'
import type { PersonAccess } from '@/lib/accounts'
import { CAMPUS_LABELS } from '@/lib/types'
import { updateLeader, type FormState } from './actions'

const ACCESS = [
  { value: 'member', label: 'Member', hint: 'Member portal only. They can’t see tasks assigned to them.' },
  { value: 'care_leader', label: 'Care leader', hint: 'Leader page: only their own assigned tasks.' },
  { value: 'staff', label: 'Staff', hint: 'Admin portal, minus pastors-only matters.' },
  { value: 'pastor', label: 'Pastor', hint: 'Everything, including sensitive matters.' },
] as const

export type LeaderDetails = { id: string; name: string; subtitle: string | null; kind: string; campus_id: string | null; weekly_capacity: number; gifted_for: string[]; serves_youth: boolean }

type Props = {
  /** Their care team entry, or null for someone who only has KAM Care access. */
  team: LeaderDetails | null
  personId: string | null
  name: string
  access: PersonAccess | null
  isSelf: boolean
  viewerIsPastor: boolean
}

/** One editor for a leader, used on Care teams and on their member page. */
export function EditLeader(props: Props) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="text-xs font-normal text-navy-800 hover:underline" aria-label={`Edit ${props.name}`}>Edit</button>
      {open && <EditDialog {...props} close={() => setOpen(false)} />}
    </>
  )
}

function EditDialog({ team, personId, name, access, isSelf, viewerIsPastor, close }: Props & { close: () => void }) {
  // Controlled, so a refused save keeps what was typed.
  const [details, setDetails] = useState({
    name: team?.name ?? '', subtitle: team?.subtitle ?? '', campus: team?.campus_id ?? 'all',
    capacity: String(team?.weekly_capacity ?? ''), gifted: team?.gifted_for.join(', ') ?? '',
  })
  const [servesYouth, setServesYouth] = useState(team?.serves_youth ?? false)
  const bind = (key: keyof typeof details) => ({
    name: key, value: details[key], className: inputClass,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setDetails((d) => ({ ...d, [key]: e.target.value })),
  })
  // The access they had when this opened; the server refuses if it has changed since.
  const [accessWas] = useState(access?.role)
  const [role, setRole] = useState(access?.role)
  const [state, action, pending] = useActionState<FormState, FormData>(async (prev, formData) => {
    const result = await updateLeader(prev, formData)
    if (result.ok) close()
    return result
  }, {})
  const isTeam = team?.kind === 'team'
  const titleId = `edit-${team?.id ?? personId}`

  const elevated = access?.role === 'staff' || access?.role === 'pastor' || access?.isAdmin
  const locked = isTeam ? 'A team has no sign-in of its own, so there’s no access to set.'
    : !access ? 'Not linked to a person in KAM Care, so there’s no access to set.'
      : isSelf ? 'You can’t change your own access. Ask another pastor.'
        : elevated && !viewerIsPastor ? 'Only pastors can change staff or pastor access.'
          : null
  const options = viewerIsPastor ? ACCESS : ACCESS.filter((a) => a.value === 'member' || a.value === 'care_leader')

  return (
    <div className="fixed inset-0 z-30 flex items-start justify-center overflow-y-auto bg-ink/40 p-4 text-sm font-normal sm:items-center" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <form action={action} className="w-full max-w-lg space-y-4 rounded-xl bg-white p-6 shadow-xl">
        <h2 id={titleId} className="font-serif text-xl font-semibold">Edit {name}</h2>
        {team ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <input type="hidden" name="teamId" value={team.id} />
            <Field label="Name"><input {...bind('name')} required minLength={2} maxLength={80} autoFocus /></Field>
            <Field label="Title" hint="Doesn’t affect access."><input {...bind('subtitle')} maxLength={80} placeholder="Care minister" /></Field>
            <Field label="Campus">
              <select {...bind('campus')}>
                <option value="all">All campuses</option>
                {Object.entries(CAMPUS_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </Field>
            <Field label="Weekly limit" hint="Open tasks before they count as full."><input {...bind('capacity')} type="number" min={1} max={200} required /></Field>
            <Field label="Gifted for" hint="Comma separated, e.g. hospital, seniors, men" className="sm:col-span-2"><input {...bind('gifted')} maxLength={200} /></Field>
            <label className="flex items-start gap-2 text-sm sm:col-span-2">
              <input type="checkbox" name="servesYouth" checked={servesYouth} onChange={(e) => setServesYouth(e.target.checked)} className="mt-0.5 size-4 accent-navy-800" />
              <span>Youth ministry<span className="block text-xs text-ink-muted">Care leaders here can open the youth page, which names minors at this campus.</span></span>
            </label>
          </div>
        ) : <input type="hidden" name="personId" value={personId ?? ''} />}
        {locked ? (
          <div>
            {access && <p className="font-medium">KAM Care access: {ACCESS.find((a) => a.value === access.role)?.label}</p>}
            <p className="text-ink-muted">{locked}</p>
          </div>
        ) : (
          <>
            <input type="hidden" name="accessWas" value={accessWas} />
            <Field label="KAM Care access" hint={ACCESS.find((a) => a.value === role)?.hint}>
              <select name="access" value={role} onChange={(e) => setRole(e.target.value as typeof role)} className={inputClass}>
                {options.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
              </select>
            </Field>
            {role !== accessWas && (
              <p className="rounded-lg bg-high-bg px-3 py-2 text-high">
                {access?.hasSignIn ? 'Takes effect right away.' : 'Takes effect when they first sign in.'} From then on their access is set here, and OneChurch groups won’t change it.
                {access?.isAdmin && (role === 'member' || role === 'care_leader') ? ' They also lose admin rights.' : ''}
              </p>
            )}
          </>
        )}
        {state.error && <p className="rounded-lg bg-urgent-bg px-3 py-2 text-urgent" role="alert">{state.error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={close}>Cancel</Button>
          <Button type="submit" disabled={pending || (!team && !!locked)}>{pending ? 'Saving…' : 'Save'}</Button>
        </div>
      </form>
    </div>
  )
}
