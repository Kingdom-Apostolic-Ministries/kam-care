import type { Metadata } from 'next'
import { CrisisCard } from '@/components/crisis-help'
import { requireMember } from '@/lib/auth'
import { submitPastorCall } from '../actions'
import { BackHeader, StickySubmit, textareaClass } from '../parts'
import { SubmitButton } from '../submit-button'

export const metadata: Metadata = { title: 'Talk to a pastor' }

export default async function Pastor() {
  await requireMember()
  return (
    <div className="px-5 pt-8 lg:mx-auto lg:max-w-2xl">
      <BackHeader title="Talk to a pastor" sub="A pastor will call you back within 24 hours. What you share stays with the pastoral team." />
      <form action={submitPastorCall}>
        <label className="block">
          <span className="mb-3 block text-[17px] font-semibold">Anything you&apos;d like them to know first? (optional)</span>
          <textarea name="body" rows={4} maxLength={2000} className={textareaClass} />
        </label>
        <CrisisCard className="mt-6" />
        <StickySubmit>
          <SubmitButton>Request a call back</SubmitButton>
        </StickySubmit>
      </form>
    </div>
  )
}
