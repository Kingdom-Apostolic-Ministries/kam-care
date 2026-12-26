'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Menu, X } from 'lucide-react'
import { Suspense, useState } from 'react'
import clsx from 'clsx'

const NAV = [
  { group: 'Care', items: [
    { href: '/admin', label: 'Care queue' },
    { href: '/leader', label: 'My assignments' },
    { href: '/admin/members', label: 'Members' },
    { href: '/admin/teams', label: 'Care teams' },
  ] },
  { group: 'Messages', items: [
    { href: '/admin/communications', label: 'Communications' },
    { href: '/admin/templates', label: 'Message templates' },
  ] },
  { group: 'Reports', items: [{ href: '/admin/insights', label: 'Insights' }] },
  { group: 'Setup', items: [
    { href: '/admin/signals', label: 'Signals & consent' },
    { href: '/admin/safety-words', label: 'Safety words' },
    { href: '/admin/import', label: 'Import people' },
    { href: '/admin/onechurch', label: 'OneChurch connection' },
  ] },
]

export function AdminNav() {
  return (
    <Suspense fallback={<NavInner path="" />}>
      <NavWithPath />
    </Suspense>
  )
}

function NavWithPath() {
  return <NavInner path={usePathname()} />
}

function NavInner({ path }: { path: string }) {
  const [open, setOpen] = useState(false)
  const isActive = (href: string) => (href === '/admin' ? path === '/admin' : path.startsWith(href))
  return (
    <>
      <button
        className="flex size-11 items-center justify-center rounded-lg text-white lg:hidden"
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? 'Close menu' : 'Open menu'}
        aria-expanded={open}
      >
        {open ? <X className="size-5" /> : <Menu className="size-5" />}
      </button>
      <nav className={clsx('flex-col px-3 lg:mt-5 lg:flex lg:px-0', open ? 'absolute inset-x-0 top-full z-20 flex bg-navy-900 pb-4' : 'hidden')}>
        {NAV.map((g) => (
          <div key={g.group} role="group" aria-label={g.group} className="mt-3 first:mt-0">
            <p className="px-3 pb-1 text-xs font-semibold text-white/75" aria-hidden>{g.group}</p>
            {g.items.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                onClick={() => setOpen(false)}
                className={clsx(
                  'block rounded-lg px-3 py-2.5 text-base transition-colors lg:py-2 lg:text-sm',
                  isActive(n.href) ? 'bg-navy-800 font-semibold text-white' : 'text-white/85 hover:bg-white/5 hover:text-white',
                )}
                aria-current={isActive(n.href) ? 'page' : undefined}
              >
                {n.label}
              </Link>
            ))}
          </div>
        ))}
        {/* The sidebar's own sign-out only shows on desktop. */}
        <form action="/auth/signout" method="post" className="mt-3 border-t border-white/15 pt-3 lg:hidden">
          <button className="w-full rounded-lg px-3 py-2.5 text-left text-base text-white/85 hover:bg-white/5">Sign out</button>
        </form>
      </nav>
    </>
  )
}
