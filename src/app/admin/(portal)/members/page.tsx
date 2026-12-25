import Link from 'next/link'
import type { Metadata } from 'next'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { personSearchFilters } from '@/lib/person-search'
import { fmtShort } from '@/lib/dates'
import { Card, Empty, PageTitle, Pill, SensitivePill, UrgencyPill, buttonClass, cx, inputClass } from '@/components/ui'
import type { Urgency } from '@/lib/types'

export const metadata: Metadata = { title: 'Members' }

const PAGE_SIZE = 50

export default async function MembersPage({ searchParams }: { searchParams: Promise<{ q?: string; campus?: string; page?: string }> }) {
  await requireStaff()
  const sp = await searchParams
  const q = (sp.q ?? '').trim()
  const campus = sp.campus || ''
  const page = Math.max(1, Number(sp.page) || 1)
  const sb = await createClient()

  let query = sb
    .from('people')
    .select('id, display_name, email, phone, campus:campuses(name), member_since, is_guest, care:person_care!person_care_person_id_fkey(care_score, last_touch_at, last_touch_summary)', { count: 'exact' })
    .eq('archived', false)
    .order('last_name')
    .order('first_name')
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)
  if (campus) query = query.eq('campus_id', campus)
  if (q) {
    const filters = personSearchFilters(q)
    if (filters) for (const f of filters) query = query.or(f)
  }

  const [{ data: people, count }, { data: campuses }] = await Promise.all([query, sb.from('campuses').select('id, name').order('sort')])
  const ids = (people ?? []).map((p) => p.id)
  const { data: cases } = ids.length
    ? await sb.from('care_cases').select('person_id, urgency, sensitive').eq('status', 'open').in('person_id', ids)
    : { data: [] as { person_id: string; urgency: Urgency; sensitive: boolean }[] }
  const openCase = new Map<string, { urgency: Urgency; sensitive: boolean }>()
  const rank = { urgent: 3, high: 2, normal: 1 }
  for (const c of cases ?? []) {
    const prev = openCase.get(c.person_id)
    if (!prev || rank[c.urgency] > rank[prev.urgency]) openCase.set(c.person_id, { urgency: c.urgency, sensitive: c.sensitive || !!prev?.sensitive })
  }

  const members = (people ?? []).map((p) => {
    const care = (Array.isArray(p.care) ? p.care[0] : p.care) as { care_score: number | null; last_touch_at: string | null; last_touch_summary: string | null } | null
    return {
      id: p.id,
      name: p.display_name,
      contact: p.email ?? p.phone ?? 'No contact on file',
      campus: (p.campus as { name: string } | null)?.name ?? '—',
      isGuest: p.is_guest,
      score: care?.care_score ?? null,
      lastTouch: care?.last_touch_at ? fmtShort(care.last_touch_at) : null,
      lastTouchSummary: care?.last_touch_summary,
      need: openCase.get(p.id),
    }
  })

  const total = count ?? 0
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const link = (p: number) => `/admin/members?${new URLSearchParams({ ...(q ? { q } : {}), ...(campus ? { campus } : {}), page: String(p) })}`

  return (
    <div className="mx-auto max-w-[1180px]">
      <PageTitle title="Members" subtitle={`${total.toLocaleString()} people from OneChurch`} />
      <form className="mb-4 flex flex-wrap gap-3" method="get">
        <input name="q" defaultValue={q} placeholder="Search by name, email or phone" className={cx(inputClass, 'max-w-sm')} aria-label="Search members" />
        <select name="campus" defaultValue={campus} className={cx(inputClass, 'w-auto')} aria-label="Campus">
          <option value="">All campuses</option>
          {(campuses ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button className={buttonClass('primary')}>Search</button>
      </form>

      <Card className="overflow-x-auto">
        {/* Phones: one block per person, so nothing is hidden off the side. */}
        <ul className="divide-y divide-line md:hidden">
          {members.map((m) => (
            <li key={m.id}>
              <Link href={`/admin/members/${m.id}`} className="block px-4 py-3.5 active:bg-canvas">
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block font-semibold">{m.name}</span>
                    <span className="block truncate text-sm text-ink-muted">{m.contact}</span>
                  </span>
                  {m.need && <span className="flex shrink-0 flex-wrap justify-end gap-1"><UrgencyPill urgency={m.need.urgency} />{m.need.sensitive && <SensitivePill />}</span>}
                </span>
                <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
                  <span>{m.campus}{m.isGuest && <Pill className="ml-2">Guest</Pill>}</span>
                  {m.score !== null && <span>Care score <b className={cx('font-semibold', m.score < 50 ? 'text-urgent' : 'text-ink')}>{m.score}</b></span>}
                  <span>{m.lastTouch ? `Last touch ${m.lastTouch}` : 'No touch yet'}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <table className="hidden w-full min-w-[720px] text-sm md:table">
          <thead className="bg-canvas text-left text-[11px] tracking-wide text-ink-muted uppercase">
            <tr>
              <th className="px-5 py-2.5 font-semibold">Member</th>
              <th className="px-3 py-2.5 font-semibold">Campus</th>
              <th className="px-3 py-2.5 font-semibold">Care score</th>
              <th className="px-3 py-2.5 font-semibold">Last touch</th>
              <th className="px-3 py-2.5 pr-5 font-semibold">Care need</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {members.map((m) => (
              <tr key={m.id}>
                <td className="px-5 py-3">
                  <Link href={`/admin/members/${m.id}`} className="font-semibold hover:underline">{m.name}</Link>
                  <span className="block text-xs text-ink-muted">{m.contact}</span>
                </td>
                <td className="px-3 py-3">
                  {m.campus}
                  {m.isGuest && <Pill className="ml-2">Guest</Pill>}
                </td>
                <td className={cx('px-3 py-3 font-semibold', m.score !== null && m.score < 50 && 'text-urgent')}>{m.score ?? '—'}</td>
                <td className="px-3 py-3 text-ink-muted">
                  {m.lastTouch ? (
                    <>
                      {m.lastTouch}
                      <span className="block max-w-[16rem] truncate text-xs">{m.lastTouchSummary}</span>
                    </>
                  ) : 'Never'}
                </td>
                <td className="px-3 py-3 pr-5">
                  {m.need ? (
                    <span className="flex gap-1"><UrgencyPill urgency={m.need.urgency} />{m.need.sensitive && <SensitivePill />}</span>
                  ) : <span className="text-ink-muted">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!members.length && <Empty>No members match that search.</Empty>}
      </Card>

      {pages > 1 && (
        <nav className="mt-4 flex items-center justify-between text-sm" aria-label="Pages">
          <span className="text-ink-muted">Page {page} of {pages}</span>
          <span className="flex gap-2">
            {page > 1 && <Link className={buttonClass('secondary', 'sm')} href={link(page - 1)}>Previous</Link>}
            {page < pages && <Link className={buttonClass('secondary', 'sm')} href={link(page + 1)}>Next</Link>}
          </span>
        </nav>
      )}
    </div>
  )
}
