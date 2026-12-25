'use client'
import { useEffect, useOptimistic, useState, useTransition } from 'react'
import { Check } from 'lucide-react'
import { saveConsent, type ConsentField } from '../actions'

export function ConsentToggle({ field, title, sub, initial }: { field: ConsentField; title: string; sub: string; initial: boolean }) {
  const [saved, setSaved] = useState(initial)
  const [value, setOptimistic] = useOptimistic(saved)
  const [, startTransition] = useTransition()
  const [error, setError] = useState(false)
  const [done, setDone] = useState(0)

  useEffect(() => {
    if (!done) return
    const t = setTimeout(() => setDone(0), 3000)
    return () => clearTimeout(t)
  }, [done])

  function toggle(next: boolean) {
    setError(false)
    setDone(0)
    startTransition(async () => {
      setOptimistic(next)
      try {
        await saveConsent(field, next)
        setSaved(next)
        setDone(Date.now())
      } catch {
        setError(true)
      }
    })
  }

  const id = `consent-${field}`
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line p-6 last:border-b-0">
      <label htmlFor={id} className="cursor-pointer">
        <span className="block text-xl font-semibold">{title}</span>
        <span className="mt-1 block text-base text-ink-muted">{sub}</span>
        {error && <span role="alert" className="mt-1 block text-sm text-urgent">Couldn&apos;t save. Try again.</span>}
      </label>
      <span className="mt-1 flex shrink-0 flex-col items-end gap-1">
      <input
        id={id}
        type="checkbox"
        role="switch"
        checked={value}
        onChange={(e) => toggle(e.target.checked)}
        className="relative h-8 w-14 cursor-pointer appearance-none rounded-full bg-field transition-colors duration-150 before:absolute before:top-1 before:left-1 before:size-6 before:rounded-full before:bg-white before:transition-transform before:duration-150 checked:bg-navy-800 checked:before:translate-x-6 motion-reduce:transition-none motion-reduce:before:transition-none"
      />
      <span role="status" className="flex h-5 items-center gap-1 text-sm font-semibold text-ok">{done > 0 && <><Check className="size-4" aria-hidden /> Saved</>}</span>
      </span>
    </div>
  )
}
