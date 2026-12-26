import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { Database } from '@/lib/database.types'
import { addTasks, openCase, openSafetyCase } from '@/lib/care/engine'
import { runIntake } from '@/lib/care/intake'
import { sendEmail } from '@/lib/messaging'
import { loadPulse } from '@/lib/data/queue'
import { addPerson, db, ok, signedInAs } from './db'

vi.mock('@/lib/messaging', async (original) => ({ ...(await original<object>()), sendEmail: vi.fn(async () => 'sent'), sendSms: vi.fn(async () => 'sent') }))

const EMAIL = 'leader-on-duty@example.test'
let staff: SupabaseClient<Database>
let pastor: SupabaseClient<Database>
let person: string
let leader: string
let team: string

beforeAll(async () => { [staff, pastor] = await Promise.all([signedInAs('staff@kam.test'), signedInAs('pastor@kam.test')]) })
beforeEach(async () => {
  vi.clearAllMocks()
  person = await addPerson()
  leader = ok(await db.from('people').insert({ first_name: 'Duty', last_name: 'Leader', email: EMAIL }).select('id').single()).id
  team = ok(await db.from('care_teams').insert({ slug: `test-${crypto.randomUUID()}`, name: 'Test Leader', kind: 'person', person_id: leader }).select('id').single()).id
})
afterEach(async () => {
  ok(await db.from('people').delete().eq('id', person).select())
  ok(await db.from('care_teams').delete().eq('id', team).select())
  ok(await db.from('people').delete().eq('id', leader).select())
})

const today = new Date().toISOString().slice(0, 10)
const newCase = (sensitive: boolean) => openCase(db, {
  personId: person, whyFlagged: 'Test', urgency: 'normal', sensitive, sensitiveReason: sensitive ? 'Family conflict' : null, sensitiveVisibility: 'pastors',
  channels: ['call'], actionTitle: 'Call', ownerTeamId: team, dueOn: today,
} as Parameters<typeof openCase>[1])
const touch = async (case_id: string, summary: string, occurred_at = new Date().toISOString()) =>
  ok(await db.from('touches').insert({ person_id: person, case_id, channel: 'call', summary, occurred_at }).select('id').single()).id
const lastTouch = async (as = staff) => ok(await as.from('person_care').select('last_touch_at, last_touch_summary').eq('person_id', person).single())

test('only pastors and the member can read a check-in', async () => {
  const id = ok(await db.from('checkins').insert({ person_id: person, score: 4, note: 'my private words' }).select('id').single()).id
  expect(ok(await staff.from('checkins').select('id, note').eq('id', id))).toEqual([])
  expect(ok(await pastor.from('checkins').select('note').eq('id', id))).toEqual([{ note: 'my private words' }])

  const member = await signedInAs('kevin@kam.test')
  const me = ok(await member.from('profiles').select('person_id').single()).person_id!
  const mine = ok(await db.from('checkins').insert({ person_id: me, score: 4, note: 'my own words' }).select('id').single()).id
  try {
    expect(ok(await member.from('checkins').select('note').eq('id', mine))).toEqual([{ note: 'my own words' }])
    expect(ok(await member.from('checkins').select('note').eq('id', id))).toEqual([])
  } finally {
    ok(await db.from('checkins').delete().eq('id', mine).select())
  }
})

test('the care pulse still works for staff', async () => {
  ok(await db.from('checkins').insert({ person_id: person, score: 5 }).select())
  expect(JSON.stringify(await loadPulse(staff as never))).toEqual(JSON.stringify(await loadPulse(pastor as never)))
})

test.each([['my wife wants a divorce', 0], ['tired but okay', 1]])('staff see a signal quoting "%s": %i', async (note, seen) => {
  const id = ok(await db.from('checkins').insert({ person_id: person, score: 2, note }).select('id').single()).id
  await runIntake(db, 'checkins', id)
  const signals = ok(await staff.from('signals').select('summary').eq('person_id', person).like('summary', 'Weekly check-in%'))
  expect(signals).toHaveLength(seen)
  expect(ok(await pastor.from('signals').select('summary').eq('person_id', person).like('summary', 'Weekly check-in%'))).toHaveLength(1)
})

test('last touch never says what a private matter was about', async () => {
  await openSafetyCase(db, { personId: person, where: 'in a prayer request', note: null, dedupeKey: `test-privacy:${person}` })
  const task = ok(await db.from('tasks').select('id').eq('person_id', person).single()).id
  expect((await pastor.rpc('log_task_outcome', { p_task: task, p_outcome: 'reached' })).error).toBeNull()
  const seen = await lastTouch()
  expect(seen.last_touch_at).toBeTruthy()
  expect(seen.last_touch_summary).toBe('Contacted by the care team')
  // Pastors still have the detail on the timeline; staff don't.
  expect(ok(await pastor.from('touches').select('summary').eq('person_id', person))).toEqual([{ summary: 'Pastor call · safety concern · reached' }])
  expect(ok(await staff.from('touches').select('summary').eq('person_id', person))).toEqual([])
})

test('last touch keeps its detail for ordinary care, until the matter is made private', async () => {
  const c = await newCase(false)
  await touch(c.id, 'Home visit · reached')
  expect((await lastTouch()).last_touch_summary).toBe('Home visit · reached')
  ok(await db.from('care_cases').update({ sensitive: true, sensitive_visibility: 'pastors' }).eq('id', c.id).select())
  expect((await lastTouch()).last_touch_summary).toBe('Contacted by the care team')
})

test('removing a touch goes back to the one before, still without private detail', async () => {
  const secret = await newCase(true)
  const plain = await newCase(false)
  await touch(secret.id, 'Marriage counseling', '2026-01-01T12:00:00Z')
  const later = await touch(plain.id, 'Card sent', '2026-01-02T12:00:00Z')
  ok(await db.from('touches').delete().eq('id', later).select())
  expect((await db.rpc('refresh_last_touch', { p_person: person })).error).toBeNull()
  const seen = await lastTouch()
  expect(Date.parse(seen.last_touch_at!)).toBe(Date.parse('2026-01-01T12:00:00Z'))
  expect(seen.last_touch_summary).toBe('Contacted by the care team')
  expect((await staff.rpc('refresh_last_touch', { p_person: person })).error).toBeTruthy()
})

test('a follow-up on a private case is private even when nobody says so', async () => {
  const c = await newCase(true)
  await addTasks(db, c.id, person, [{ title: 'Marriage follow-up', task_type: 'call', team_id: team, due_on: today, sensitive: false }], false)
  expect(ok(await db.from('tasks').select('sensitive').eq('case_id', c.id))).toEqual([{ sensitive: true }])
  const mail = vi.mocked(sendEmail).mock.calls.find((m) => m[0] === EMAIL)!
  expect(mail[1]).toBe('New private care task in KAM Care')
  expect(mail[2]).not.toMatch(/\bTest\b|Marriage/)
})

test('making a case private makes its existing tasks private, and ordinary follow-ups stay ordinary', async () => {
  const c = await newCase(false)
  await addTasks(db, c.id, person, [{ title: 'Phone call', task_type: 'call', team_id: team, due_on: today }])
  expect(ok(await db.from('tasks').select('sensitive').eq('case_id', c.id))).toEqual([{ sensitive: false }])
  ok(await db.from('care_cases').update({ sensitive: true, sensitive_visibility: 'pastors' }).eq('id', c.id).select())
  expect(ok(await db.from('tasks').select('sensitive').eq('case_id', c.id))).toEqual([{ sensitive: true }])
})
