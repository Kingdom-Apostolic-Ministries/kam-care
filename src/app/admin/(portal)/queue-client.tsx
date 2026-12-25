'use client'

import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useRef, useState, useTransition } from 'react'
import { Check, Mail, MessageCircle, Phone, RotateCcw } from 'lucide-react'
import { buttonClass, cx } from '@/components/ui'
import type { Channel } from '@/lib/types'
import { completeCase, logQuickTouch, reassignCase, reopenCase, runOutreach, unsnoozeCase } from './actions'

/** The nightly pass, on demand. It can message leaders, so it asks first. */
export function RunOutreachButton() {
  const [pending, start] = useTransition()
  const [asking, setAsking] = useState(false)
  const [result, setResult] = useState<{ ok?: string; error?: string } | null>(null)
  function run() {
    setAsking(false)
    start(async () => {
      try {
        await runOutreach()
        setResult({ ok: 'Done. The queue is up to date.' })
      } catch {
        setResult({ error: 'That didn’t finish. Try again in a few minutes.' })
      }
    })
  }
  if (asking) {
    return (
      <div role="group" aria-label="Check for new needs" className="max-w-sm rounded-xl border border-line bg-white p-4 text-sm">
        <p>This looks for new care needs and lets leaders know about tasks due today. It already runs by itself every morning.</p>
        <div className="mt-3 flex gap-2">
          <button className={buttonClass('primary', 'sm')} onClick={run}>Run it now</button>
          <button className={buttonClass('secondary', 'sm')} onClick={() => setAsking(false)}>Cancel</button>
        </div>
      </div>
    )
  }
  return (
    <span className="flex flex-wrap items-center gap-3">
      <button className={buttonClass('secondary')} disabled={pending} onClick={() => { setResult(null); setAsking(true) }}>
        {pending ? 'Checking…' : 'Check for new needs'}
      </button>
      {result && <span role="status" className={cx('text-sm', result.error ? 'text-urgent' : 'text-ok')}>{result.error ?? result.ok}</span>}
    </span>
  )
}

export function CampusSelect({ value, campuses, range }: { value: string; campuses: { id: string; name: string }[]; range?: string }) {
  const ref = useRef<HTMLFormElement>(null)
  return (
    <form ref={ref} method="get">
      {range && <input type="hidden" name="range" value={range} />}
      <label className="block text-xs text-ink-muted">
        Campus
        <select
          name="campus"
          defaultValue={value}
          onChange={() => ref.current?.requestSubmit()}
          className="mt-1 block rounded-lg border border-field bg-white px-3 py-2 text-base text-ink lg:text-sm"
        >
          <option value="">All campuses</option>
          {campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
    </form>
  )
}

export function OwnerSelect({ caseId, value, teams }: { caseId: string; value: string | null; teams: { id: string; name: string }[] }) {
  // Controlled, and saved without a <form action>: React resets forms after an action, which
  // snapped the dropdown back to the old team even though the new one was saved.
  const [selected, setSelected] = useState(value ?? '')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  function change(teamId: string) {
    const previous = selected
    setSelected(teamId)
    setError(null)
    const fd = new FormData()
    fd.set('caseId', caseId)
    fd.set('teamId', teamId)
    start(async () => {
      try {
        await reassignCase(fd)
      } catch {
        setSelected(previous)
        setError("Couldn't reassign. Try again.")
      }
    })
  }
  return (
    <label className="block text-xs text-ink-muted">
      Assigned to
      <select
        name="teamId"
        value={selected}
        disabled={pending}
        onChange={(e) => change(e.target.value)}
        className="mt-0.5 block w-full min-h-11 rounded-lg border border-field bg-white px-2 py-1.5 text-base text-ink lg:min-h-9 lg:text-sm"
      >
        {!selected && <option value="" disabled>Unassigned</option>}
        {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      {error && <span className="mt-0.5 block text-urgent" role="alert">{error}</span>}
    </label>
  )
}

const actionBase = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-2 text-sm whitespace-nowrap lg:min-h-9'
const actionBtn = `${actionBase} border-line bg-white font-medium text-ink hover:bg-canvas`
const actionBtnMain = `${actionBase} border-navy-800 bg-navy-800 font-semibold text-white hover:bg-navy-900`

/**
 * Call, Text, Email and Mark done, with words on every button. The first way of reaching out the care
 * plan suggests is filled in; the rest stay quiet. Opening the dialer or an email isn't
 * contact, so staff say how it went before anything is logged. Mark done asks first.
 */
export function DoItButtons(props: { caseId: string; personId: string; name: string; phone: string | null; email: string | null; channels: Channel[]; laterTasks: number; texting: boolean }) {
  const { caseId, personId, name, phone, email, laterTasks, texting } = props
  // With texting off, a plan that only suggests a text falls back to a call, then an email.
  const planned = texting ? props.channels : props.channels.filter((c) => c !== 'text')
  const channels: Channel[] = planned.length ? planned : ['call', 'email']
  const channel = channels[0] ?? 'call'
  const suggested = channels.find((c) => (c === 'call' && phone) || (c === 'text' && phone) || (c === 'email' && email))
  const btn = (c: Channel) => (c === suggested ? actionBtnMain : actionBtn)
  const hint = (c: Channel) => (c === suggested ? ' (suggested)' : '')
  const [pending, start] = useTransition()
  const [step, setStep] = useState<'call' | 'email' | 'done' | null>(null)
  const [note, setNote] = useState<{ ok?: string; error?: string } | null>(null)
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()

  const open = (s: 'call' | 'email' | 'done') => { setNote(null); setStep(s) }
  const log = (c: 'call' | 'email', outcome: 'reached' | 'left_message') =>
    start(async () => {
      try {
        await logQuickTouch({ caseId, personId, channel: c, outcome })
        setStep(null)
        setNote({ ok: 'Logged. Still open until you mark it done.' })
      } catch {
        setNote({ error: 'That didn’t save. Try again.' })
      }
    })
  const finish = (keepLater: boolean) =>
    start(async () => {
      const fd = new FormData()
      fd.set('caseId', caseId)
      fd.set('personId', personId)
      fd.set('channel', channel)
      if (keepLater) fd.set('keepLater', 'on')
      try {
        const res = await completeCase(fd)
        // The row leaves the list, so the page shows a banner: Undo if it closed, or when it comes back.
        const next = new URLSearchParams(params)
        next.delete('undo')
        next.delete('kept')
        next.set(res.closed ? 'undo' : 'kept', caseId)
        router.replace(`${pathname}?${next}`, { scroll: false })
      } catch {
        setNote({ error: 'That didn’t save. Try again.' })
      }
    })

  const small = cx(buttonClass('secondary', 'sm'), 'min-h-11 lg:min-h-9')
  const main = cx(buttonClass('primary', 'sm'), 'min-h-11 lg:min-h-9')
  return (
    <div>
      {step === null ? (
        <div className="grid grid-cols-2 gap-2">
          {phone ? (
            <a href={`tel:${phone}`} onClick={() => open('call')} className={btn('call')} aria-label={`Call ${name}${hint('call')}`}><Phone className="size-4" aria-hidden /> Call</a>
          ) : <span className={cx(actionBtn, 'opacity-60')}>No phone</span>}
          {texting && <Link href={`/admin/members/${personId}#compose`} className={btn('text')} aria-label={`Text ${name}${hint('text')}`}><MessageCircle className="size-4" aria-hidden /> Text</Link>}
          {email ? (
            <a href={`mailto:${email}`} onClick={() => open('email')} className={btn('email')} aria-label={`Email ${name}${hint('email')}`}><Mail className="size-4" aria-hidden /> Email</a>
          ) : <span className={cx(actionBtn, 'opacity-60')}>No email</span>}
          <button type="button" onClick={() => open('done')} className={cx(actionBtn, !texting && 'col-span-2')} aria-label={`Mark ${name} done`}><Check className="size-4 text-ok" aria-hidden /> Mark done</button>
        </div>
      ) : (
        <div role="group" aria-label={step === 'done' ? 'Mark done' : 'How did it go?'} className="rounded-lg bg-canvas p-3 text-sm">
          {step === 'call' && (
            <>
              <p className="font-semibold">How did the call go?</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" disabled={pending} onClick={() => log('call', 'reached')} className={main}>We talked</button>
                <button type="button" disabled={pending} onClick={() => log('call', 'left_message')} className={small}>Left a message</button>
                <button type="button" disabled={pending} onClick={() => setStep(null)} className={small}>No answer</button>
              </div>
            </>
          )}
          {step === 'email' && (
            <>
              <p className="font-semibold">Did you send the email?</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" disabled={pending} onClick={() => log('email', 'left_message')} className={main}>Yes, log it</button>
                <button type="button" disabled={pending} onClick={() => setStep(null)} className={small}>No</button>
              </div>
            </>
          )}
          {step === 'done' && (
            <>
              <p className="font-semibold">{laterTasks ? `Keep the ${laterTasks === 1 ? 'follow-up' : `${laterTasks} follow-ups`} still to come?` : 'Finish this care need?'}</p>
              <p className="mt-0.5 text-ink-muted">{laterTasks ? 'Keeping them brings this back when the next one is due.' : 'Logs that they were cared for and takes it off the queue.'}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" disabled={pending} onClick={() => finish(laterTasks > 0)} className={main}>{pending ? 'Saving…' : laterTasks ? 'Done for now, keep them' : 'Yes, mark done'}</button>
                {laterTasks > 0 && <button type="button" disabled={pending} onClick={() => finish(false)} className={small}>Close everything</button>}
                <button type="button" disabled={pending} onClick={() => setStep(null)} className={small}>Cancel</button>
              </div>
            </>
          )}
        </div>
      )}
      {note && <p role={note.error ? 'alert' : 'status'} className={cx('mt-1.5 text-xs', note.error ? 'text-urgent' : 'text-ok')}>{note.error ?? note.ok}</p>}
    </div>
  )
}

/** Reopens a completed case (undoes "Mark done"). */
export function ReopenButton({ caseId, label = 'Reopen', onDark }: { caseId: string; label?: string; onDark?: boolean }) {
  const [pending, start] = useTransition()
  const [result, setResult] = useState<{ ok?: string; error?: string } | null>(null)
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  function reopen() {
    setResult(null)
    start(async () => {
      try {
        const r = await reopenCase(caseId)
        setResult(r)
        if (params.get('undo') === caseId) {
          const next = new URLSearchParams(params)
          next.delete('undo')
          router.replace(`${pathname}${next.size ? `?${next}` : ''}`, { scroll: false })
        }
      } catch (e) {
        setResult({ error: e instanceof Error ? e.message : "Couldn't reopen. Try again." })
      }
    })
  }
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button type="button" onClick={reopen} disabled={pending || !!result?.ok} className={cx(buttonClass(onDark ? 'onDark' : 'secondary', 'sm'), 'gap-1.5')}>
        <RotateCcw className="size-3.5" aria-hidden />
        {pending ? 'Reopening…' : label}
      </button>
      {result && <span role="status" className={cx('max-w-[14rem] text-xs', result.error ? 'text-urgent' : 'text-ok')}>{result.error ?? result.ok}</span>}
    </span>
  )
}

/** Brings a snoozed case back into the queue now. */
export function UnsnoozeButton({ caseId }: { caseId: string }) {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={pending}
        className={buttonClass('secondary', 'sm')}
        onClick={() => start(async () => {
          try { await unsnoozeCase(caseId) } catch { setError("Couldn't unsnooze. Try again.") }
        })}
      >
        {pending ? 'Unsnoozing…' : 'Unsnooze'}
      </button>
      {error && <span role="alert" className="text-xs text-urgent">{error}</span>}
    </span>
  )
}

/** A dropdown that reloads the page with its value in the URL, keeping the other filters. */
export function QuerySelect({ name, label, value, options, className }: { name: string; label: string; value: string; className?: string; options: { value: string; label: string }[] }) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  function change(v: string) {
    const next = new URLSearchParams(params)
    if (v) next.set(name, v)
    else next.delete(name)
    next.delete('page')
    next.delete('undo')
    next.delete('kept')
    router.push(`${pathname}${next.size ? `?${next}` : ''}`, { scroll: false })
  }
  return (
    <label className={cx('min-w-0 flex-col gap-1 text-sm text-ink-muted md:flex-row md:items-center md:gap-2', className ?? 'flex')}>
      {label}
      <select value={value} onChange={(e) => change(e.target.value)} className="min-h-11 w-full rounded-lg border border-field bg-white px-2 py-1.5 text-base text-ink md:min-h-0 md:w-auto lg:text-sm">
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  )
}
