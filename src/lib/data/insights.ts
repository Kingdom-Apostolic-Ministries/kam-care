import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { CAMPUS_LABELS, type Channel } from '@/lib/types'
import { addDays, todayISO } from '@/lib/dates'

/**
 * Insights are aggregates (counts, medians, rates) over all care data, so they read with the
 * service-role client after the page has checked the viewer is staff. No member-level detail
 * leaves this module.
 */

type Db = SupabaseClient<Database>

export type Range = '30' | '90' | '365'
export const RANGE_LABEL: Record<Range, string> = { '30': 'last 30 days', '90': 'last 90 days', '365': 'last year' }

export const FIRST_TOUCH_GOAL_H = 24
const H72 = 72 * 3_600_000

/** Pages past the 1,000-row API cap. */
export async function all<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q(from, from + 999)
    if (error) throw error
    out.push(...(data ?? []))
    if (!data || data.length < 1000) return out
  }
}

export function median(xs: number[]) {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export const hoursToFirstTouch = (c: { opened_at: string; first_touch_at: string | null }) =>
  c.first_touch_at ? (Date.parse(c.first_touch_at) - Date.parse(c.opened_at)) / 3_600_000 : null

const closedIn72 = (c: { opened_at: string; closed_at: string | null }) =>
  !!c.closed_at && Date.parse(c.closed_at) - Date.parse(c.opened_at) <= H72

export const NEED_TYPES = [
  'Missed attendance', 'Low check-in', 'Sickness & hospital', 'Practical help',
  'Celebrations', 'Bereavement', 'Shut-in visits', 'Giving pattern change',
  'Prayer requests', 'Pastor & counseling', 'New guests',
] as const
type NeedType = (typeof NEED_TYPES)[number]

const CELEBRATIONS = new Set(['birth', 'wedding', 'promotion', 'award', 'anniversary', 'work_anniversary', 'birthday', 'moved'])

export function needType(c: { why_flagged: string; moment_type: string | null }): NeedType | null {
  const w = c.why_flagged.toLowerCase()
  // These start with fixed wording and then quote the person, so sort them before looking for keywords.
  // Safety concerns are counted here, not on their own line: one of them at a small campus could point to a person.
  if (/^safety concern|^asked (to talk to a pastor|for confidential counseling)|asked for a pastor while/.test(w)) return 'Pastor & counseling'
  if (/^prayer request/.test(w) && c.moment_type !== 'bereavement' && c.moment_type !== 'sickness') return 'Prayer requests'
  if (/guest/.test(w)) return 'New guests'
  if (c.moment_type === 'bereavement' || /bereave|passed/.test(w)) return 'Bereavement'
  if (/giving/.test(w)) return 'Giving pattern change'
  if (c.moment_type === 'shut_in' || /shut-in/.test(w)) return 'Shut-in visits'
  if (c.moment_type === 'sickness' || /hospital|surgery|sick/.test(w)) return 'Sickness & hospital'
  if (/practical|benevolence|groceries|holiday help/.test(w)) return 'Practical help'
  if (/check-in/.test(w)) return 'Low check-in'
  if (/missed|livestream|sundays/.test(w)) return 'Missed attendance'
  if (c.moment_type && CELEBRATIONS.has(c.moment_type)) return 'Celebrations'
  if (/baby|wedding|promot|anniversar|graduat/.test(w)) return 'Celebrations'
  return null
}

/** Had its full 72 hours (or closed sooner) and didn't make it. The misses behind rate72. */
export const missed72 = (c: { opened_at: string; closed_at: string | null }, now = Date.now()) =>
  (!!c.closed_at || now - Date.parse(c.opened_at) > H72) && !closedIn72(c)

/** Share of needs closed within 72 hours, leaving out ones too new to judge. */
export function rate72(cs: { opened_at: string; closed_at: string | null }[], now = Date.now()) {
  const eligible = cs.filter((c) => c.closed_at || now - Date.parse(c.opened_at) > H72)
  return eligible.length ? eligible.filter(closedIn72).length / eligible.length : null
}

export function parseRange(raw: string | undefined): Range {
  return raw === '30' || raw === '365' ? raw : '90'
}

export const parseCampus = (raw: string | undefined) => (raw && raw in CAMPUS_LABELS ? raw : null)

/** Everyone counted on the dashboard, with their campus. */
export const loadMembers = (db: Db) =>
  all((f, t) => db.from('people').select('id, campus_id').eq('archived', false).eq('deceased', false).eq('is_guest', false).order('id').range(f, t))

/** Smallest group worth comparing or calling out. Below this, one person swings the number. */
export const MIN_SAMPLE = 5
/** How long a lapsed member has to come back, and the window for a bereaved family's 90-day call. */
const RETURN_DAYS = 60
export const GRIEF_FROM = 75
export const GRIEF_TO = 120

/**
 * Bereaved families from the last 15 months whose 90-day window has fully passed, and whether anyone
 * logged a contact in it. Doesn't depend on the period on screen. Leaves out people since archived or deceased.
 */
export async function loadGrief(db: Db) {
  const now = Date.now()
  const ago = (d: number) => new Date(now - d * 86_400_000).toISOString()
  const cases = await all((f, t) => db.from('care_cases').select('id, person_id, opened_at, person:people!care_cases_person_id_fkey!inner(archived, deceased)')
    .eq('moment_type', 'bereavement').gt('opened_at', ago(455)).lt('opened_at', ago(GRIEF_TO)).eq('person.archived', false).eq('person.deceased', false).order('id').range(f, t))
  const ids = [...new Set(cases.map((c) => c.person_id))]
  const touches = (await Promise.all(Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) =>
    all((f, t) => db.from('touches').select('person_id, occurred_at').in('person_id', ids.slice(i * 100, (i + 1) * 100)).gte('occurred_at', ago(455)).order('id').range(f, t))))).flat()
  return cases.map((c) => {
    const days = touches.filter((t) => t.person_id === c.person_id).map((t) => ({ at: t.occurred_at, after: (Date.parse(t.occurred_at) - Date.parse(c.opened_at)) / 86_400_000 }))
    return {
      id: c.id, person_id: c.person_id,
      called: days.some((d) => d.after >= GRIEF_FROM && d.after <= GRIEF_TO),
      /** The latest contact since the loss, and whether it came once the window had passed. */
      lastContact: days.filter((d) => d.after >= 0).map((d) => d.at).sort().at(-1) ?? null,
      contactedLate: days.some((d) => d.after > GRIEF_TO),
    }
  })
}

/** Everything on the Insights overview, for one campus or all. The campus table always covers every campus. */
export async function loadInsights(db: Db, range: Range, campus: string | null = null) {
  const days = Number(range)
  const now = Date.now()
  const today = todayISO()
  const start = new Date(now - days * 86_400_000).toISOString()
  const priorStart = new Date(now - 2 * days * 86_400_000).toISOString()
  const sixMonthsAgo = new Date(new Date().getFullYear(), new Date().getMonth() - 5, 1).toISOString()
  const caseFrom = [priorStart, sixMonthsAgo, new Date(now - 455 * 86_400_000).toISOString()].sort()[0]

  const [allCases, allTouches, people, consents, checkins, allRatings, allPractical, attendance, allGrief] = await Promise.all([
    all((f, t) => db.from('care_cases').select('id, person_id, status, opened_at, first_touch_at, closed_at, why_flagged, moment_type').gte('opened_at', caseFrom).order('id').range(f, t)),
    all((f, t) => db.from('touches').select('person_id, channel, outcome, occurred_at').gte('occurred_at', priorStart).order('id').range(f, t)),
    loadMembers(db),
    all((f, t) => db.from('consents').select('person_id, weekly_checkin').order('person_id').range(f, t)),
    all((f, t) => db.from('checkins').select('person_id, score, created_at').gte('created_at', new Date(Math.min(Date.parse(priorStart), now - 28 * 86_400_000)).toISOString()).order('created_at').order('id').range(f, t)),
    all((f, t) => db.from('care_ratings').select('person_id, rating, created_at').order('id').range(f, t)),
    all((f, t) => db.from('care_requests').select('person_id, status, created_at').eq('kind', 'practical').in('status', ['approved', 'closed']).gte('created_at', start).order('id').range(f, t)),
    all((f, t) => db.from('attendance').select('person_id, meeting_date').gte('meeting_date', addDays(today, -(days + RETURN_DAYS))).order('id').range(f, t)),
    loadGrief(db),
  ])

  const inRange = (ts: string) => ts >= start
  const inPrior = (ts: string) => ts >= priorStart && ts < start
  const campusOf = new Map(people.map((p) => [p.id, p.campus_id]))

  const here = (personId: string) => !campus || campusOf.get(personId) === campus
  const cases = allCases.filter((c) => here(c.person_id))
  const touches = allTouches.filter((t) => here(t.person_id))
  const members = people.filter((p) => here(p.id))

  // ── KPIs ──
  const touchesNow = touches.filter((t) => inRange(t.occurred_at))
  const casesNow = cases.filter((c) => inRange(c.opened_at))
  const casesPrior = cases.filter((c) => inPrior(c.opened_at))
  // Only compare with the period before if care was being recorded for nearly all of it.
  const recordedSince = allCases.filter((c) => inPrior(c.opened_at)).map((c) => c.opened_at).sort()[0]
  const comparable = !!recordedSince && Date.parse(recordedSince) - Date.parse(priorStart) <= days * 0.2 * 86_400_000 && casesPrior.length >= MIN_SAMPLE
  const firstTouchOf = (cs: typeof cases) => median(cs.map(hoursToFirstTouch).filter((x): x is number => x !== null))
  const ftNow = firstTouchOf(casesNow)
  const ftPrior = comparable ? firstTouchOf(casesPrior) : null
  const c72Now = rate72(casesNow)
  const c72Prior = comparable ? rate72(casesPrior) : null
  const memberIds = new Set(members.map((m) => m.id))
  const contacted = new Set(touchesNow.map((t) => t.person_id).filter((id) => memberIds.has(id)))
  const responded = new Set(touchesNow.filter((t) => t.outcome === 'reached').map((t) => t.person_id).filter((id) => memberIds.has(id)))

  const kpis = {
    needs: casesNow.length,
    needsPrior: comparable ? casesPrior.length : null,
    contacted: contacted.size,
    contactedShare: members.length ? contacted.size / members.length : null,
    responded: responded.size,
    firstTouch: ftNow,
    firstTouchDelta: ftNow !== null && ftPrior !== null ? ftNow - ftPrior : null,
    closed72: c72Now,
    closed72Delta: c72Now !== null && c72Prior !== null ? c72Now - c72Prior : null,
  }

  // ── Monthly chart (last 6 months) ──
  const months: { key: string; label: string; flagged: number; met: number; pending: number }[] = []
  for (let i = 5; i >= 0; i--) {
    const d = new Date(new Date().getFullYear(), new Date().getMonth() - i, 1)
    months.push({ key: d.toISOString().slice(0, 7), label: d.toLocaleDateString('en-US', { month: 'short' }), flagged: 0, met: 0, pending: 0 })
  }
  for (const c of cases) {
    const m = months.find((x) => x.key === c.opened_at.slice(0, 7))
    if (!m) continue
    m.flagged++
    if (closedIn72(c)) m.met++
    else if (!missed72(c, now)) m.pending++
  }

  // ── Needs by type, most common first ──
  const byType = new Map<string, number>()
  for (const c of casesNow) { const n = needType(c) ?? 'Other'; byType.set(n, (byType.get(n) ?? 0) + 1) }
  const needs = [...byType.entries()].sort((a, b) => Number(a[0] === 'Other') - Number(b[0] === 'Other') || b[1] - a[1] || a[0].localeCompare(b[0]))

  // ── Campus scorecard ──
  const optedIn = new Set(consents.filter((c) => c.weekly_checkin).map((c) => c.person_id))
  const recentCheckins = checkins.filter((c) => Date.parse(c.created_at) >= now - 28 * 86_400_000)
  const casesEverywhere = allCases.filter((c) => inRange(c.opened_at))
  const scorecard = Object.keys(CAMPUS_LABELS).map((id) => {
    const mine = people.filter((p) => p.campus_id === id)
    const cs = casesEverywhere.filter((c) => campusOf.get(c.person_id) === id)
    const scores = recentCheckins.filter((c) => campusOf.get(c.person_id) === id).map((c) => c.score)
    return {
      id,
      members: mine.length,
      optedIn: mine.length ? mine.filter((m) => optedIn.has(m.id)).length / mine.length : null,
      flagged: cs.length,
      openNeeds: allCases.filter((c) => c.status === 'open' && campusOf.get(c.person_id) === id).length,
      firstTouch: median(cs.map(hoursToFirstTouch).filter((x): x is number => x !== null)),
      closed72: rate72(cs),
      pulse: scores.length ? Math.round(((scores.reduce((a, b) => a + b, 0) / scores.length - 1) / 4) * 100) : null,
    }
  })

  // ── Channels ──
  const channels: Channel[] = ['text', 'call', 'visit', 'app', 'email']
  const channelRates = channels.map((ch) => {
    const ts = touchesNow.filter((t) => t.channel === ch)
    return { channel: ch, total: ts.length, rate: ts.length ? ts.filter((t) => t.outcome === 'reached').length / ts.length : null }
  }).filter((c) => c.total).sort((a, b) => b.rate! - a.rate!)

  // ── Outcomes ──
  const attByPerson = new Map<string, string[]>()
  for (const a of attendance) attByPerson.set(a.person_id, [...(attByPerson.get(a.person_id) ?? []), a.meeting_date])
  // Only members first contacted at least 60 days ago, so everyone counted has had the full time to return.
  const daysAgo = (ts: string) => (now - Date.parse(ts)) / 86_400_000
  const lapsed = cases.filter((c) => needType(c) === 'Missed attendance' && c.first_touch_at && daysAgo(c.first_touch_at) >= RETURN_DAYS && daysAgo(c.first_touch_at) < days + RETURN_DAYS)
  const returned = lapsed.filter((c) => {
    const from = c.first_touch_at!.slice(0, 10)
    const to = addDays(from, RETURN_DAYS)
    return (attByPerson.get(c.person_id) ?? []).some((d) => d > from && d <= to)
  }).length

  const grief = allGrief.filter((g) => here(g.person_id))

  const ciByPerson = new Map<string, { score: number; at: number }[]>()
  for (const c of checkins) ciByPerson.set(c.person_id, [...(ciByPerson.get(c.person_id) ?? []), { score: c.score, at: Date.parse(c.created_at) }])
  const lifts: number[] = []
  for (const t of touchesNow) {
    const list = ciByPerson.get(t.person_id)
    if (!list) continue
    const at = Date.parse(t.occurred_at)
    const before = list.filter((c) => c.at <= at).at(-1)
    const after = list.find((c) => c.at > at && c.at <= at + 14 * 86_400_000)
    if (before && after) lifts.push((after.score - before.score) * 25)
  }
  const ratings = allRatings.filter((r) => inRange(r.created_at) && here(r.person_id))
  const outcomes = {
    lapsed: { back: returned, of: lapsed.length },
    grief: { called: grief.filter((g) => g.called).length, of: grief.length },
    helped: new Set(allPractical.filter((p) => here(p.person_id)).map((p) => p.person_id)).size,
    lift: { points: lifts.length ? lifts.reduce((a, b) => a + b, 0) / lifts.length : null, of: lifts.length },
    rating: { average: ratings.length ? ratings.reduce((a, r) => a + r.rating, 0) / ratings.length : null, of: ratings.length },
  }

  return { kpis, months, needs, scorecard, channelRates, outcomes, campusOf }
}

export function pct(x: number | null | undefined, digits = 0) {
  return x === null || x === undefined ? '—' : `${(x * 100).toFixed(digits)}%`
}

export function fmtHours(h: number | null | undefined) {
  if (h === null || h === undefined) return '—'
  return h >= 10 ? `${Math.round(h)}h` : `${h.toFixed(1)}h`
}
