import type { Metadata } from 'next'
import Link from 'next/link'
import { CalendarHeart, ChevronRight, MessageCircleHeart, PhoneCall, ShoppingBasket, Sofa } from 'lucide-react'
import { requireMember } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { Logo, cx } from '@/components/ui'
import { CHURCH_TZ, addDays, todayISO } from '@/lib/dates'
import { CHECKIN_LABELS } from '@/lib/types'
import { CrisisCard } from '@/components/crisis-help'
import { memberNoteIsUnsafe } from '@/lib/care/safety-words'
import { CheckinCard } from '../checkin-card'
import { Inbox } from '@/app/_inbox/inbox'

export const metadata: Metadata = { title: 'Home' }

function greeting() {
  const hour = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: CHURCH_TZ }).format(new Date()))
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
}

const HELP = [
  { href: '/pray', title: 'Prayer request', Icon: MessageCircleHeart, sub: 'Private or shared' },
  { href: '/pastor', title: 'Talk to a pastor', Icon: PhoneCall, sub: 'We call you within 24 hours' },
  { href: '/help', title: 'Practical help', Icon: ShoppingBasket, sub: 'Food, bills, a ride' },
  { href: '/counseling', title: 'Counseling', Icon: Sofa, sub: 'Confidential' },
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
        <Logo size={48} />
        <div className="min-w-0 flex-1">
          {v.campusName && <p className="text-base text-ink-muted">{v.campusName === 'Global' ? 'Global Campus' : `${v.campusName} campus`}</p>}
          <h1 className="font-serif text-2xl leading-tight font-semibold text-balance">{greeting()}, {v.firstName ?? 'friend'}</h1>
        </div>
      </header>

      <Inbox personId={v.personId} firstName={v.firstName} className="mb-5" />

      <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-8">
      <div className="space-y-5">
      {recent && (recent.score === 1 || (await memberNoteIsUnsafe(recent.note))) && <CrisisCard title="You don't have to carry this alone" />}
      {sent === 'checkin' || recent ? (
        <section className="rounded-xl bg-navy-900 p-6 text-white" aria-live="polite">
          <p className="text-sm font-semibold tracking-[0.12em] text-gold-500 uppercase">Weekly check-in</p>
          <h2 className="mt-2 text-2xl font-semibold">Thanks for checking in.</h2>
          <p className="mt-2 text-lg text-white/85">
            {recent ? `You said this week was ${CHECKIN_LABELS[recent.score].toLowerCase()}. ` : ''}
            {!recent || recent.wants_contact ? 'Your care team sees it, and someone will reach out if you asked.' : 'Your care team sees it. If you’d like someone to reach out, talk to a pastor.'}
          </p>
          {recent && !recent.wants_contact && (
            <Link href="/pastor" className={cx('mt-4 flex min-h-12 items-center justify-center gap-2 rounded-lg px-4 text-lg font-semibold', recent.score <= 2 ? 'bg-white text-navy-900 hover:bg-navy-50' : 'border border-white/45 text-white hover:bg-white/10')}>
              <PhoneCall className="size-5" aria-hidden /> Talk to a pastor
            </Link>
          )}
        </section>
      ) : (
        <CheckinCard />
      )}
      </div>

      <div>
      <h2 className="mt-8 mb-4 text-2xl font-semibold lg:mt-0">How can we help?</h2>
      <div className="grid grid-cols-2 gap-3">
        {HELP.map((h) => (
          <Link key={h.href} href={h.href} className="min-h-32 rounded-xl border border-line bg-white p-5 hover:border-navy-700">
            <h.Icon className="mb-3 size-6 text-navy-800" aria-hidden />
            <span className="block text-xl font-semibold">{h.title}</span>
            <span className="mt-1 block text-base text-ink-muted">{h.sub}</span>
          </Link>
        ))}
      </div>
      <Link href="/moment" className="mt-3 flex items-center gap-4 rounded-xl border border-line bg-white p-5 hover:border-navy-700">
        <CalendarHeart className="size-6 shrink-0 text-navy-800" aria-hidden />
        <span className="flex-1">
          <span className="block text-xl font-semibold">Share a life moment</span>
          <span className="mt-1 block text-base text-ink-muted">Baby, wedding, promotion, loss</span>
        </span>
        <ChevronRight className="size-5 text-ink-muted" />
      </Link>
      </div>
      </div>
    </div>
  )
}
