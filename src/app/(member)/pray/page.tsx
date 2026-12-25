import type { Metadata } from 'next'
import { requireMember } from '@/lib/auth'
import { PickedTick } from '@/components/ui'
import { submitPrayer } from '../actions'
import { BackHeader, ErrorNote, StickySubmit, chipClass, optionCardClass, textareaClass } from '../parts'
import { SubmitButton } from '../submit-button'

export const metadata: Metadata = { title: 'Prayer request' }

const TOPICS = ['Health', 'Family', 'Work & finances', 'Grief', 'Spiritual growth', 'Salvation of a loved one', 'Thanksgiving']
const WHO = [
  { value: 'pastors', title: 'Pastors only', sub: 'Private. Only the pastoral team sees it.' },
  { value: 'prayer_team', title: 'Prayer team', sub: 'Our intercessors pray by first name only.' },
  { value: 'church', title: 'Church family', sub: 'Shared on Tuesday Bible Study prayer list.' },
]

export default async function Pray({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireMember()
  return (
    <div className="px-5 pt-8 lg:mx-auto lg:max-w-2xl">
      <BackHeader title="How can we pray with you?" sub="You choose who sees your request." />
      <ErrorNote searchParams={searchParams} messages={{ empty: 'Tell us what to pray about.' }} />
      <form action={submitPrayer}>
        <fieldset>
          <legend className="mb-3 text-lg font-semibold">It&apos;s about</legend>
          <div className="flex flex-wrap gap-2.5">
            {TOPICS.map((t) => (
              <label key={t} className={chipClass}>
                <input type="radio" name="topic" value={t} className="sr-only" />
                <PickedTick className="top-1/2 left-2 size-3.5 -translate-y-1/2" />
                {t}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="mt-6 block">
          <span className="mb-3 block text-lg font-semibold">Your request</span>
          <textarea name="body" rows={4} required maxLength={2000} className={textareaClass} />
        </label>
        <fieldset className="mt-6">
          <legend className="mb-3 text-lg font-semibold">Who can see it</legend>
          <div className="space-y-3">
            {WHO.map((w, i) => (
              <label key={w.value} className={optionCardClass}>
                <input type="radio" name="visibility" value={w.value} defaultChecked={i === 0} className="sr-only" />
                <PickedTick className="top-4 right-4 size-5 text-navy-800" />
                <span className="block pr-7 text-lg font-semibold">{w.title}</span>
                <span className="block text-base text-ink-muted">{w.sub}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="mt-5 flex items-center gap-3 text-lg">
          <input type="checkbox" name="wants_call" className="size-6 accent-navy-800" />
          I&apos;d like a pastor or minister to call me
        </label>
        <StickySubmit>
          <SubmitButton>Send prayer request</SubmitButton>
        </StickySubmit>
      </form>
    </div>
  )
}
