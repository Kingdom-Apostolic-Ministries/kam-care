import type { Metadata } from 'next'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { requireMember } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { Logo } from '@/components/ui'
import { CHURCH_TZ, addDays, todayISO } from '@/lib/dates'
import { CHECKIN_LABELS } from '@/lib/types'
import { CrisisCard } from '@/components/crisis-help'
import { hasSafetyConcern } from '@/lib/care/safety'
import { CheckinCard } from '../checkin-card'
import { Inbox } from '@/app/_inbox/inbox'

export const metadata: Metadata = { title: 'Home' }

function greeting() {
  const hour = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: CHURCH_TZ }).format(new Date()))
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
}

const HELP = [
  { href: '/pray', title: 'Prayer request', sub: 'Private or shared' },
  { href: '/pastor', title: 'Talk to a pastor', sub: 'We call you within 24 hours' },
  { href: '/help', title: 'Practical help', sub: 'Food, bills, a ride' },
  { href: '/counseling', title: 'Counseling', sub: 'Confidential' },
]

export default async function Home({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const v = await requireMember()
  const { sent } = await searchParams
  const supabase = await createClient()
  const weekAgo = addDays(todayISO(), -6)
  const { data: recent } = await supabase
    .from('checkins')
    .select('score, note, wants_contact, created_at')
    .eq('person_id', v.personId)
    .gte('created_at', weekAgo)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  return (
    <div className="px-5 pt-8 lg:px-8">
      <header className="mb-6 flex items-center gap-3">
        <Logo size={64} />
        <div className="min-w-0 flex-1">
          {v.campusName && <p className="text-[15px] text-ink-muted">{v.campusName === 'Global' ? 'Global Campus' : `${v.campusName} campus`}</p>}
          <h1 className="font-serif text-[1.7rem] leading-tight font-semibold text-balance">{greeting()}, {v.firstName ?? 'friend'}</h1>
        </div>
        <form action="/auth/signout" method="post">
          <button className="min-h-11 rounded-full border border-line bg-white px-4 text-[15px] font-semibold text-ink-muted hover:text-ink">Sign out</button>
        </form>
      </header>

      <Inbox personId={v.personId} firstName={v.firstName} className="mb-5" />

      <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-8">
      <div className="space-y-5">
      {recent && (recent.score === 1 || hasSafetyConcern(recent.note)) && <CrisisCard title="You don't have to carry this alone" />}
      {sent === 'checkin' || recent ? (
        <section className="rounded-3xl bg-navy-900 p-6 text-white" aria-live="polite">
          <p className="text-sm font-semibold tracking-[0.12em] text-gold-500 uppercase">Weekly check-in</p>
          <h2 className="mt-2 text-2xl font-semibold">Thanks for checking in.</h2>
          <p className="mt-2 text-[17px] text-white/85">
            {recent ? `You said this week was ${CHECKIN_LABELS[recent.score].toLowerCase()}. ` : ''}
            {!recent || recent.wants_contact ? 'Your care team sees it, and someone will reach out if you asked.' : 'Your care team sees it. If you’d like someone to reach out, tap “Talk to a pastor”.'}
          </p>
        </section>
      ) : (
        <CheckinCard />
      )}
      </div>

      <div>
      <h2 className="mt-8 mb-4 text-2xl font-semibold lg:mt-0">How can we help?</h2>
      <div className="grid grid-cols-2 gap-3">
        {HELP.map((h) => (
          <Link key={h.href} href={h.href} className="min-h-32 rounded-2xl border border-[#e5e2dc] bg-white p-5 hover:border-navy-700">
            <span className="block text-xl font-semibold">{h.title}</span>
            <span className="mt-1 block text-[17px] text-ink-muted">{h.sub}</span>
          </Link>
        ))}
      </div>
      <Link href="/moment" className="mt-3 flex items-center justify-between rounded-2xl border border-[#e5e2dc] bg-white p-5 hover:border-navy-700">
        <span>
          <span className="block text-xl font-semibold">Share a life moment</span>
          <span className="mt-1 block text-[15px] text-ink-muted">Baby, wedding, promotion, loss</span>
        </span>
        <ChevronRight className="size-5 text-ink-muted" />
      </Link>
      </div>
      </div>
    </div>
  )
}
