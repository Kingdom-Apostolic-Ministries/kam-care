'use client'

import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useRef, useState, useTransition } from 'react'
import { Check, Mail, MessageCircle, Phone, RotateCcw } from 'lucide-react'
import { buttonClass, cx } from '@/components/ui'
import type { Channel } from '@/lib/types'
import { completeCase, logQuickTouch, reassignCase, reopenCase, runOutreach, unsnoozeCase } from './actions'

export function RunOutreachButton() {
  const [pending, start] = useTransition()
  return (
    <button className={buttonClass('primary')} disabled={pending} onClick={() => start(() => runOutreach())}>
      {pending ? 'Running…' : "Run today's outreach"}
    </button>
  )
}

export function CampusSelect({ value, campuses }: { value: string; campuses: { id: string; name: string }[] }) {
  const ref = useRef<HTMLFormElement>(null)
  return (
    <form ref={ref} method="get">
      <label className="block text-xs text-ink-muted">
        Campus
        <select
          name="campus"
          defaultValue={value}
          onChange={() => ref.current?.requestSubmit()}
          className="mt-1 block rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink"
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
    <label className="block text-[11px] text-ink-muted">
      Assigned to
      <select
        name="teamId"
        value={selected}
        disabled={pending}
        onChange={(e) => change(e.target.value)}
        className="mt-0.5 block w-full max-w-[11rem] rounded-lg border border-line bg-white px-2 py-1.5 text-sm text-ink"
      >
        {!selected && <option value="" disabled>Unassigned</option>}
        {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      {error && <span className="mt-0.5 block text-urgent" role="alert">{error}</span>}
    </label>
  )
}

const iconBtn = 'inline-flex size-9 items-center justify-center rounded-lg border border-line bg-white text-ink hover:bg-canvas'

export function DoItButtons(props: { caseId: string; personId: string; phone: string | null; email: string | null; channel: Channel }) {
  const { caseId, personId, phone, email, channel } = props
  const [pending, start] = useTransition()
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const log = (c: Channel) => start(() => logQuickTouch({ caseId, personId, channel: c }))
  // After "Mark done" the row leaves the list, so the page shows an Undo banner for it.
  const markDone = (fd: FormData) =>
    start(async () => {
      await completeCase(fd)
      const next = new URLSearchParams(params)
      next.set('undo', caseId)
      router.replace(`${pathname}?${next}`, { scroll: false })
    })
  return (
    <div className="grid w-[5.25rem] grid-cols-2 gap-1.5">
      {phone ? (
        <a href={`tel:${phone}`} onClick={() => log('call')} className={iconBtn} aria-label="Call" title="Call">
          <Phone className="size-4" />
        </a>
      ) : (
        <span className={cx(iconBtn, 'opacity-40')} aria-label="No phone on file" title="No phone on file"><Phone className="size-4" /></span>
      )}
      <Link href={`/admin/members/${personId}#compose`} className={iconBtn} aria-label="Text" title="Text">
        <MessageCircle className="size-4" />
      </Link>
      {email ? (
        <a href={`mailto:${email}`} onClick={() => log('email')} className={iconBtn} aria-label="Email" title="Email">
          <Mail className="size-4" />
        </a>
      ) : (
        <span className={cx(iconBtn, 'opacity-40')} aria-label="No email on file" title="No email on file"><Mail className="size-4" /></span>
      )}
      <form action={markDone}>
        <input type="hidden" name="caseId" value={caseId} />
        <input type="hidden" name="personId" value={personId} />
        <input type="hidden" name="channel" value={channel} />
        <button disabled={pending} className={cx(iconBtn, 'border-navy-100 bg-navy-100 text-navy-900 hover:bg-navy-50')} aria-label="Mark done" title="Mark done">
          <Check className="size-4" />
        </button>
      </form>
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
export function QuerySelect({ name, label, value, options }: { name: string; label: string; value: string; options: { value: string; label: string }[] }) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  function change(v: string) {
    const next = new URLSearchParams(params)
    if (v) next.set(name, v)
    else next.delete(name)
    next.delete('page')
    next.delete('undo')
    router.push(`${pathname}${next.size ? `?${next}` : ''}`, { scroll: false })
  }
  return (
    <label className="flex items-center gap-2 text-sm text-ink-muted">
      {label}
      <select value={value} onChange={(e) => change(e.target.value)} className="rounded-lg border border-line bg-white px-2 py-1.5 text-sm text-ink">
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  )
}
