import type { Metadata } from 'next'
import { CrisisCard } from '@/components/crisis-help'
import { requireMember } from '@/lib/auth'
import { submitCounseling } from '../actions'
import { BackHeader, StickySubmit, textareaClass } from '../parts'
import { SubmitButton } from '../submit-button'

export const metadata: Metadata = { title: 'Counseling' }

export default async function Counseling() {
  await requireMember()
  return (
    <div className="px-5 pt-8 lg:mx-auto lg:max-w-2xl">
      <BackHeader
        title="Confidential counseling"
        sub="KAM Counseling Services will reach out to set up a time. Only the counseling team and pastors know you asked."
      />
      <form action={submitCounseling}>
        <label className="block">
          <span className="mb-3 block text-[17px] font-semibold">What would you like help with? (optional)</span>
          <textarea name="body" rows={4} maxLength={2000} className={textareaClass} />
        </label>
        <CrisisCard className="mt-6" />
        <StickySubmit>
          <SubmitButton>Ask for counseling</SubmitButton>
        </StickySubmit>
      </form>
    </div>
  )
}
