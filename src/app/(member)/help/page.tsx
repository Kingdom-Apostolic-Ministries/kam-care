import type { Metadata } from 'next'
import { requireMember } from '@/lib/auth'
import { textingOn } from '@/lib/texting'
import { BackHeader, ErrorNote } from '../parts'
import { HelpForm } from './help-form'

export const metadata: Metadata = { title: 'Practical help' }

export default async function Help({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireMember()
  return (
    <div className="px-5 pt-8 lg:mx-auto lg:max-w-2xl">
      <BackHeader title="What would help right now?" sub="Pick all that apply. Our benevolence team, pastors and care staff see this, and there's no judgment here." />
      <ErrorNote searchParams={searchParams} messages={{ empty: 'Pick at least one kind of help.' }} />
      <HelpForm texting={await textingOn()} />
    </div>
  )
}
