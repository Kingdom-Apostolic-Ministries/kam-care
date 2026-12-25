'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import clsx from 'clsx'
import { Suspense } from 'react'
import { HandHeart, House, ListChecks, ShieldCheck } from 'lucide-react'

const TABS = [
  { href: '/home', label: 'Home', Icon: House },
  { href: '/requests', label: 'My requests', Icon: ListChecks },
  { href: '/give', label: 'Give', Icon: HandHeart },
  { href: '/privacy', label: 'Privacy', Icon: ShieldCheck },
]

export function MemberTabs() {
  return (
    <Suspense fallback={<Tabs path="" />}>
      <TabsWithPath />
    </Suspense>
  )
}

function TabsWithPath() {
  return <Tabs path={usePathname()} />
}

function Tabs({ path }: { path: string }) {
  return (
    <nav className="bottom-tabs fixed inset-x-0 bottom-0 z-10 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] lg:static lg:border-t-0 lg:border-b lg:pb-0" aria-label="Main">
      <div className="mx-auto grid max-w-md grid-cols-4 lg:max-w-none">
        {TABS.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            className={clsx('flex flex-col items-center gap-1 pt-2.5 pb-2 text-center text-sm lg:flex-row lg:justify-center lg:gap-2 lg:py-4 lg:text-[15px]', path.startsWith(t.href) ? 'font-semibold text-navy-800' : 'text-ink-muted')}
            aria-current={path.startsWith(t.href) ? 'page' : undefined}
          >
            <t.Icon className="size-6 lg:size-5" aria-hidden />
            {t.label}
          </Link>
        ))}
      </div>
    </nav>
  )
}
