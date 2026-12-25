'use client'
import { useState } from 'react'
import { useFormStatus } from 'react-dom'
import clsx from 'clsx'
import { PickedTick } from '@/components/ui'
import { CrisisCard } from '@/components/crisis-help'
import { submitCheckin } from './actions'

const OPTIONS = [
  { score: 5, label: 'Great' },
  { score: 4, label: 'Good' },
  { score: 3, label: 'Okay' },
  { score: 2, label: 'Hard' },
  { score: 1, label: 'Very hard' },
]

function Submit() {
  const { pending } = useFormStatus()
  return (
    <button disabled={pending} className="w-full rounded-lg bg-white py-4 text-lg font-semibold text-navy-900 hover:bg-navy-50 disabled:opacity-60">
      {pending ? 'Sending…' : 'Send check-in'}
    </button>
  )
}

export function CheckinCard() {
  const [score, setScore] = useState<number | null>(null)
  return (
    <form action={submitCheckin} className="rounded-xl bg-navy-900 p-6 text-white">
      <p className="text-sm font-semibold tracking-[0.12em] text-gold-500 uppercase">Weekly check-in</p>
      <h2 className="mt-2 text-2xl font-semibold">How&apos;s your week going?</h2>
      <fieldset className="mt-5">
        <legend className="sr-only">How&apos;s your week going?</legend>
        <div className="grid grid-cols-5 gap-2">
          {OPTIONS.map((o) => (
            <label
              key={o.score}
              className={clsx(
                'group relative flex min-h-20 cursor-pointer items-center justify-center rounded-xl border-2 px-1 text-center text-sm leading-tight font-semibold transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-white',
                score === o.score ? 'border-white bg-white text-navy-900' : 'border-white/45 bg-navy-800 text-white hover:bg-navy-700',
              )}
            >
              <input type="radio" name="score" value={o.score} className="sr-only" checked={score === o.score} onChange={() => setScore(o.score)} />
              <PickedTick className="top-1.5 left-1/2 size-4 -translate-x-1/2" />
              {o.label}
            </label>
          ))}
        </div>
      </fieldset>
      {score === null && <p className="mt-4 text-base text-white/80">Tap one. You can add a note before you send.</p>}
      {score !== null && (
      <>
      {score === 1 && <CrisisCard className="mt-5" title="We're so sorry it's this hard">If you might hurt yourself or you aren&apos;t safe, please reach someone now. You can still send your check-in below.</CrisisCard>}
      <label className="mt-5 block">
        <span className="text-lg text-white/85">Want to share more? Only your care team will see it.</span>
        <textarea name="note" rows={3} maxLength={1000} className="mt-3 w-full rounded-lg border border-white/45 bg-navy-800 p-3 text-lg text-white placeholder:text-white/75 focus:border-white focus-visible:outline-white" />
      </label>
      <label className="mt-4 flex min-h-12 items-center gap-3 text-lg">
        <input type="checkbox" name="wants_contact" defaultChecked={false} className="size-6 shrink-0 accent-gold-500" />
        Have someone from my care team reach out
      </label>
      <div className="mt-6">
        <Submit />
      </div>
      </>
      )}
    </form>
  )
}
