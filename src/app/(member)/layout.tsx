import { Suspense } from 'react'
import { CrisisLine } from '@/components/crisis-help'
import { MemberTabs } from '@/components/member-tabs'
import { ViewSwitcher } from '@/components/view-switcher'

// Member portal: phone-first with tabs at the bottom; on desktop, wider with tabs at the top.
export default function MemberLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto min-h-dvh max-w-md pb-4 lg:max-w-5xl">
      <Suspense fallback={null}>
        <ViewSwitcher current="member" className="bg-navy-900 px-5 py-2 text-white" />
      </Suspense>
      <MemberTabs />
      {children}
      <CrisisLine className="mt-8 px-5" />
      <form action="/auth/signout" method="post" className="mt-4 text-center">
        <button className="min-h-11 rounded-full border border-line bg-white px-5 text-base font-semibold text-ink-muted hover:text-ink">Sign out</button>
      </form>
    </div>
  )
}
