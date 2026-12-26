import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { openSafetyCase } from '@/lib/care/engine'
import { runIntake } from '@/lib/care/intake'
import { resendSafetyAlerts, taskLine } from '@/lib/care/notify'
import { sendEmail, sendSms } from '@/lib/messaging'
import { addPerson, db, ok } from './db'

vi.mock('@/lib/messaging', async (original) => ({ ...(await original<object>()), sendEmail: vi.fn(async () => 'sent'), sendSms: vi.fn(async () => 'sent') }))

const EMAIL = 'pastor-on-call@example.test'
const PHONE = '+13135550199'
let person: string
let pastor: string

beforeEach(async () => {
  vi.clearAllMocks()
  person = await addPerson()
  pastor = ok(await db.from('people').insert({ first_name: 'Oncall', last_name: 'Pastor', email: EMAIL, phone: PHONE }).select('id').single()).id
  const office = ok(await db.from('care_teams').select('id').eq('slug', 'pastoral-office').single()).id
  ok(await db.from('care_team_members').insert({ team_id: office, person_id: pastor }).select())
})
afterEach(async () => { ok(await db.from('people').delete().in('id', [person, pastor]).select()) })

const email = () => vi.mocked(sendEmail).mock.calls.find((c) => c[0] === EMAIL)!
const sms = () => vi.mocked(sendSms).mock.calls.find((c) => c[0] === PHONE)!

test('a safety concern is marked urgent by email and text, without saying who or what', async () => {
  await openSafetyCase(db, { personId: person, where: 'in a prayer request', note: 'secret words', dedupeKey: `test-alert:${person}` })
  expect(email()[1]).toBe('URGENT: call needed today in KAM Care')
  expect(email()[2]).toContain('today')
  expect(sms()[1]).toMatch(/^URGENT/)
  for (const text of [email()[1], email()[2], sms()[1]]) expect(text).not.toMatch(/secret|\bTest\b|Person|safety/i)
})

test('other private tasks keep the ordinary alert', async () => {
  const id = ok(await db.from('care_requests').insert({ person_id: person, kind: 'pastor_call', visibility: 'pastors' }).select('id').single()).id
  await runIntake(db, 'care_requests', id)
  expect(email()[1]).toBe('New private care task in KAM Care')
})

test('the morning email marks it urgent too', () => {
  const task = { id: '1', title: 'Pastor call · safety concern', due_on: '2026-12-25', sensitive: true, first: 'Test' }
  expect(taskLine({ ...task, urgent: true }, '2026-12-26')).toBe('• URGENT: a private call (1 day overdue)')
  expect(taskLine(task, '2026-12-26')).toBe('• A private care task (1 day overdue)')
})

test('an urgent alert that failed to send is sent again, once', async () => {
  vi.mocked(sendEmail).mockResolvedValue('failed')
  vi.mocked(sendSms).mockResolvedValue('failed')
  await openSafetyCase(db, { personId: person, where: 'in a prayer request', note: null, dedupeKey: `test-alert:${person}` })
  vi.mocked(sendEmail).mockReset().mockResolvedValue('sent')
  await resendSafetyAlerts(db)
  expect(email()[1]).toMatch(/^URGENT/)
  vi.mocked(sendEmail).mockClear()
  await resendSafetyAlerts(db)
  expect(email()).toBeUndefined()
})
