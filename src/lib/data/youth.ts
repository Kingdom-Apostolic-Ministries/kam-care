import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { addDays, daysBetween, nextAnniversary, todayISO } from '@/lib/dates'
import type { YouthScope } from '@/lib/youth-access'
import { UNKNOWN_YEAR } from '@/lib/onechurch/sync'
import { all, hoursToFirstTouch, median, needType, rate72, type Range } from './insights'

type Db = SupabaseClient<Database>

/** Ages in each group, inclusive. Change them here and the whole page follows. */
export const AGE_GROUPS = [
  { id: 'youth', label: 'Youth', min: 13, max: 17 },
  { id: 'young_adult', label: 'Young adults', min: 18, max: 29 },
] as const
type GroupId = (typeof AGE_GROUPS)[number]['id']

function ageOn(birthday: string, today: string) {
  return Number(today.slice(0, 4)) - Number(birthday.slice(0, 4)) - (today.slice(5) < birthday.slice(5) ? 1 : 0)
}

/**
 * Care for young people. This names minors, so pages must check youthScope() first and pass it on.
 * With forLeader, anyone with an open sensitive matter is left out of the follow-up list: a pastor
 * is handling it, and youth leaders shouldn't learn of it here.
 */
export async function loadYouth(db: Db, range: Range, scope: YouthScope, forLeader = false) {
  const now = Date.now()
  const today = todayISO()
  const start = new Date(now - Number(range) * 86_400_000).toISOString()
  const fourWeeks = addDays(today, -28)

  const [everyone, consents, care, cases, touches, checkins, attendance] = await Promise.all([
    all((f, t) => db.from('people').select('id, display_name, birthday, campus_id, household_id, family_position')
      .eq('archived', false).eq('deceased', false).eq('is_guest', false).order('id').range(f, t)),
    all((f, t) => db.from('consents').select('person_id, weekly_checkin').order('person_id').range(f, t)),
    all((f, t) => db.from('person_care').select('person_id, last_touch_at').order('person_id').range(f, t)),
    all((f, t) => db.from('care_cases').select('id, person_id, status, opened_at, first_touch_at, closed_at, why_flagged, moment_type, sensitive').or(`opened_at.gte.${start},status.eq.open`).order('id').range(f, t)),
    all((f, t) => db.from('touches').select('person_id').gte('occurred_at', start).order('id').range(f, t)),
    all((f, t) => db.from('checkins').select('person_id, score, created_at').gte('created_at', new Date(now - 28 * 86_400_000).toISOString()).order('created_at').order('id').range(f, t)),
    all((f, t) => db.from('attendance').select('person_id, meeting_date').gte('meeting_date', addDays(today, -84)).order('id').range(f, t)),
  ])

  const people = scope.campusIds ? everyone.filter((p) => p.campus_id && scope.campusIds!.includes(p.campus_id)) : everyone
  const hasYear = (p: { birthday: string | null }) => !!p.birthday && Number(p.birthday.slice(0, 4)) !== UNKNOWN_YEAR
  const groupOf = new Map<string, GroupId>()
  const age = new Map<string, number>()
  for (const p of people) {
    if (!hasYear(p)) continue
    const a = ageOn(p.birthday!, today)
    const g = AGE_GROUPS.find((x) => a >= x.min && a <= x.max)
    if (!g) continue
    groupOf.set(p.id, g.id)
    age.set(p.id, a)
  }
  const young = people.filter((p) => groupOf.has(p.id))

  const optedIn = new Set(consents.filter((c) => c.weekly_checkin).map((c) => c.person_id))
  const reached = new Set(touches.map((t) => t.person_id))
  const lastTouch = new Map(care.map((c) => [c.person_id, c.last_touch_at]))
  const lastSeen = new Map<string, string>()
  for (const a of attendance) if (a.meeting_date > (lastSeen.get(a.person_id) ?? '')) lastSeen.set(a.person_id, a.meeting_date)
  const latestCheckin = new Map(checkins.map((c) => [c.person_id, c])) // sorted oldest first, so the last one wins

  const summarize = (label: string, ages: string, members: typeof people) => {
    const ids = new Set(members.map((p) => p.id))
    const opened = cases.filter((c) => ids.has(c.person_id) && c.opened_at >= start)
    const scores = checkins.filter((c) => ids.has(c.person_id)).map((c) => c.score)
    const part = (test: (id: string) => boolean) => (members.length ? members.filter((p) => test(p.id)).length / members.length : null)
    return {
      label, ages, people: members.length,
      // With no attendance on file for anyone, 0% would be wrong; show nothing instead.
      attended: attendance.length ? part((id) => (lastSeen.get(id) ?? '') >= fourWeeks) : null,
      reached: part((id) => reached.has(id)),
      optedIn: part((id) => optedIn.has(id)),
      pulse: scores.length ? Math.round(((scores.reduce((a, b) => a + b, 0) / scores.length - 1) / 4) * 100) : null,
      openNeeds: cases.filter((c) => c.status === 'open' && ids.has(c.person_id)).length,
      firstTouch: median(opened.map(hoursToFirstTouch).filter((x): x is number => x !== null)),
      closed72: rate72(opened, now),
    }
  }
  const groups = [
    ...AGE_GROUPS.map((g) => summarize(g.label, `${g.min}–${g.max}`, young.filter((p) => groupOf.get(p.id) === g.id))),
    summarize('All members', 'every age', people),
  ]

  // An open sensitive matter may be about home (a teen who said they feel unsafe, for example), so
  // never point anyone to the parents. Pastors decide who is contacted.
  const sensitive = new Set(cases.filter((c) => c.status === 'open' && c.sensitive).map((c) => c.person_id))

  // Outreach to a minor goes through a parent, so show who that is.
  const parents = new Map<string, string[]>()
  for (const p of everyone) {
    if (p.household_id && (p.family_position === 'Head' || p.family_position === 'Spouse')) parents.set(p.household_id, [...(parents.get(p.household_id) ?? []), p.display_name ?? ''])
  }
  const card = (p: (typeof people)[number]) => ({
    id: p.id, name: p.display_name ?? 'Member', age: age.get(p.id)!, campusId: p.campus_id,
    sensitive: sensitive.has(p.id),
    parents: !sensitive.has(p.id) && groupOf.get(p.id) === 'youth' && p.household_id && p.family_position !== 'Head' && p.family_position !== 'Spouse' ? parents.get(p.household_id) ?? [] : null,
  })

  const followUps = young.flatMap((p) => {
    if (forLeader && sensitive.has(p.id)) return []
    const reasons: string[] = []
    const checkin = latestCheckin.get(p.id)
    if (checkin && checkin.score <= 2) reasons.push(checkin.score === 1 ? 'Last check-in: Very hard' : 'Last check-in: Hard')
    const seen = lastSeen.get(p.id)
    if (seen && seen < fourWeeks) reasons.push(`Not seen in ${Math.floor(daysBetween(seen, today) / 7)} weeks`)
    if (!reasons.length) return []
    return [{ ...card(p), reasons, lastTouch: lastTouch.get(p.id) ?? null, low: checkin && checkin.score <= 2 ? checkin.score : 9 }]
  }).sort((a, b) => a.low - b.low || b.reasons.length - a.reasons.length || (a.lastTouch ?? '').localeCompare(b.lastTouch ?? ''))

  // Birthdays in the next 30 days, including anyone turning 13, 18 or leaving the young adult group.
  const birthdays = people.filter(hasYear).flatMap((p) => {
    const next = nextAnniversary(p.birthday!, today)
    if (daysBetween(today, next.date) > 30) return []
    const first = AGE_GROUPS.find((g) => g.min === next.years)
    if (!first && !(groupOf.has(p.id) && next.years <= AGE_GROUPS[1].max + 1)) return []
    const moves = first ? `Joins ${first.label.toLowerCase()}` : next.years === AGE_GROUPS[1].max + 1 ? 'Leaves young adults' : null
    return [{ id: p.id, name: p.display_name ?? 'Member', date: next.date, turning: next.years, moves }]
  }).sort((a, b) => a.date.localeCompare(b.date))

  const needs = new Map<string, number>()
  for (const c of cases) {
    if (c.opened_at < start || !groupOf.has(c.person_id)) continue
    const n = needType(c) ?? 'Other'
    needs.set(n, (needs.get(n) ?? 0) + 1)
  }

  return {
    groups, followUps, birthdays,
    needs: [...needs.entries()].sort((a, b) => b[1] - a[1]),
    noBirthYear: people.filter((p) => !hasYear(p)).length,
    total: people.length,
  }
}
