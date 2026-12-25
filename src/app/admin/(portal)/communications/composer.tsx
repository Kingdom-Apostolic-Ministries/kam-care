'use client'
import { useEffect, useState, useTransition } from 'react'
import { X } from 'lucide-react'
import { Button, Field, cx, inputClass } from '@/components/ui'
import { BUILT_IN_AUDIENCES, type BuiltInAudience } from '@/lib/audiences'
import { searchPeople, sendCommunication, type PersonHit, type SendState } from './actions'

type Group = { id: string; name: string; count: number }
type Channel = 'app' | 'email' | 'text'

const CHANNELS: { value: Channel; label: string; hint: string }[] = [
  { value: 'app', label: 'In the KAM Care app', hint: 'Shows on their home page next time they sign in' },
  { value: 'email', label: 'Email', hint: 'Subject + message' },
  { value: 'text', label: 'Text', hint: 'Message only, up to 1,200 characters' },
]

const STATUS_LABEL: Record<string, string> = {
  sent: 'sent', failed: 'failed', not_configured: 'not set up yet', opted_out: 'turned off', no_contact: 'no contact on file',
}

export function Composer({ groups, initialPeople, texting }: { groups: Group[]; initialPeople: PersonHit[]; texting: boolean }) {
  const [groupIds, setGroupIds] = useState<string[]>([])
  const [builtIns, setBuiltIns] = useState<BuiltInAudience[]>([])
  const [people, setPeople] = useState<PersonHit[]>(initialPeople)
  const [picked, setChannels] = useState<Channel[]>(['app', 'email'])
  const offered = CHANNELS.filter((c) => texting || c.value !== 'text')
  const channels = picked.filter((c) => texting || c !== 'text')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [state, setState] = useState<SendState>(null)
  const [confirming, setConfirming] = useState(false)
  const [pending, start] = useTransition()

  const toggle = <T,>(list: T[], set: (l: T[]) => void, v: T) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const estimate = groups.filter((g) => groupIds.includes(g.id)).reduce((n, g) => n + g.count, 0) + people.length
  const hasAudience = groupIds.length + builtIns.length + people.length > 0

  function send() {
    setConfirming(false)
    start(async () => {
      const res = await sendCommunication({ subject, body, channels, groupIds, builtIns, personIds: people.map((p) => p.id) })
      setState(res)
      if (res?.ok) {
        setSubject('')
        setBody('')
      }
    })
  }

  return (
    <div className="space-y-5 p-5 pt-0">
      <fieldset>
        <legend className="mb-2 text-sm font-medium">To</legend>
        <div className="flex flex-wrap gap-2">
          {groups.map((g) => (
            <Chip key={g.id} on={groupIds.includes(g.id)} onClick={() => toggle(groupIds, setGroupIds, g.id)}>
              {g.name} <span className="opacity-70">· {g.count}</span>
            </Chip>
          ))}
          {(Object.keys(BUILT_IN_AUDIENCES) as BuiltInAudience[]).map((k) => (
            <Chip key={k} on={builtIns.includes(k)} onClick={() => toggle(builtIns, setBuiltIns, k)}>{BUILT_IN_AUDIENCES[k]}</Chip>
          ))}
        </div>
        <div className="mt-3">
          <PersonPicker addedIds={people.map((p) => p.id)} onPick={(p) => setPeople((list) => (list.some((x) => x.id === p.id) ? list : [...list, p]))} />
          {!!people.length && (
            <div className="mt-2 flex flex-wrap gap-2">
              {people.map((p) => (
                <span key={p.id} className="inline-flex items-center gap-1 rounded-full bg-navy-100 py-1 pr-1 pl-3 text-sm text-navy-900">
                  {p.name}
                  <button type="button" onClick={() => setPeople((l) => l.filter((x) => x.id !== p.id))} className="rounded-full p-0.5 hover:bg-white/60" aria-label={`Remove ${p.name}`}>
                    <X className="size-3.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-sm font-medium">Send by</legend>
        <div className={cx('grid gap-2', texting ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
          {offered.map((c) => (
            <label key={c.value} className={cx('flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm', channels.includes(c.value) ? 'border-navy-700 bg-navy-50' : 'border-line')}>
              <input type="checkbox" checked={channels.includes(c.value)} onChange={() => toggle(channels, setChannels, c.value)} className="mt-0.5 size-5 shrink-0 accent-navy-800" />
              <span><b className="block">{c.label}</b><span className="text-ink-muted">{c.hint}</span></span>
            </label>
          ))}
        </div>
      </fieldset>

      <Field label="Subject" hint="Email subject and the headline in the app.">
        <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={150} className={inputClass} placeholder="Welcome to the KAM Care pilot" />
      </Field>
      <Field label="Message" hint={<>Personalise with {'{first_name}'}. {'{sign_in_link}'} adds the KAM Care sign-in address. {channels.includes('text') && `${body.length}/1200 for texts.`}</>}>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={7} maxLength={4000} className={inputClass} placeholder={'Hi {first_name}, …'} />
      </Field>

      {state?.error && <p className="rounded-lg bg-urgent-bg px-3 py-2 text-sm text-urgent" role="alert">{state.error}</p>}
      {state?.ok && (
        <div className="rounded-lg bg-ok-bg px-3 py-2 text-sm text-ok" role="status">
          <b>{state.ok}</b>
          {Object.entries(state.stats ?? {}).map(([ch, s]) => (
            <span key={ch} className="block">{ch === 'email' ? 'Email' : 'Text'}: {Object.entries(s).map(([k, n]) => `${n} ${STATUS_LABEL[k] ?? k}`).join(' · ')}</span>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3">
        {confirming ? (
          <>
            <span className="text-sm">
              Send to {builtIns.length ? 'everyone selected' : `about ${estimate} ${estimate === 1 ? 'person' : 'people'}`} by {channels.map((c) => CHANNELS.find((x) => x.value === c)!.label.toLowerCase()).join(', ')}?
            </span>
            <Button variant="secondary" onClick={() => setConfirming(false)}>Cancel</Button>
            <Button onClick={send}>Yes, send</Button>
          </>
        ) : (
          <Button onClick={() => { setState(null); setConfirming(true) }} disabled={pending || !hasAudience || !channels.length || !subject.trim() || !body.trim()}>
            {pending ? 'Sending…' : 'Send message'}
          </Button>
        )}
      </div>
    </div>
  )
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className={cx('rounded-full border px-3 py-1.5 text-sm', on ? 'border-navy-800 bg-navy-800 text-white' : 'border-line bg-white hover:border-navy-700')}>
      {children}
    </button>
  )
}

type Search = { q: string; people: PersonHit[]; more: boolean; failed?: boolean }

/** Search box that adds people one at a time. Always says what happened: searching, no match, or failed. */
export function PersonPicker({ onPick, placeholder = 'Search people to add', addedIds = [] }: { onPick: (p: PersonHit) => void; placeholder?: string; addedIds?: string[] }) {
  const [q, setQ] = useState('')
  const [result, setResult] = useState<Search | null>(null)
  const [open, setOpen] = useState(false)
  const term = q.trim()

  useEffect(() => {
    if (term.length < 2) return
    let stale = false
    const t = setTimeout(async () => {
      const res: Search = await searchPeople(term).then((r) => ({ q: term, ...r }), () => ({ q: term, people: [], more: false, failed: true }))
      if (!stale) setResult(res)
    }, 200)
    return () => { stale = true; clearTimeout(t) }
  }, [term])

  const current = result?.q === term ? result : null
  const note = !current ? 'Searching…'
    : current.failed ? 'Search didn’t work. Refresh the page and try again.'
      : !current.people.length ? `No one found for “${term}”. Try part of their first or last name.`
        : current.more ? 'More people match. Keep typing to narrow it down.' : null

  return (
    <div className="relative max-w-md">
      <input
        type="search"
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        className={inputClass}
        placeholder={placeholder}
        aria-label={placeholder}
        // Browser and password manager suggestions would cover the results.
        autoComplete="off"
        data-1p-ignore
        data-lpignore="true"
      />
      {open && term.length >= 2 && (
        <div className="absolute z-10 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-line bg-white shadow-lg">
          <ul>
            {current?.people.map((h) => {
              const added = addedIds.includes(h.id)
              return (
                <li key={h.id}>
                  <button type="button" disabled={added} className="block w-full px-3 py-2 text-left text-sm break-words hover:bg-canvas disabled:opacity-60" onMouseDown={(e) => e.preventDefault()} onClick={() => { onPick(h); setQ('') }}>
                    <b>{h.name}</b> <span className="text-ink-muted">{added ? 'Already added' : h.detail}</span>
                  </button>
                </li>
              )
            })}
          </ul>
          {note && <p role={current?.failed ? 'alert' : 'status'} className={cx('px-3 py-2 text-sm', current?.failed ? 'text-urgent' : 'text-ink-muted')}>{note}</p>}
        </div>
      )}
    </div>
  )
}
