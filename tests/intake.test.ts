import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { onCheckin } from '@/lib/care/engine'
import { retryMissedIntake, runIntake } from '@/lib/care/intake'
import { todayISO } from '@/lib/dates'
import { addPerson, casesFor, db, failingOnce, minutesAgo, ok } from './db'

let person: string
beforeEach(async () => {
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
  person = await addPerson()
})
afterEach(async () => {
  vi.restoreAllMocks()
  ok(await db.from('people').delete().eq('id', person).select())
})

const addCheckin = async (score: number, note: string | null = null, extra: { wants_contact?: boolean; created_at?: string } = {}) =>
  ok(await db.from('checkins').insert({ person_id: person, score, note, ...extra }).select('id').single()).id
const checkin = async (...args: Parameters<typeof addCheckin>) => onCheckin(db, await addCheckin(...args))
const addRequest = async (kind: 'prayer' | 'practical' | 'pastor_call', body: string, created_at?: string) =>
  ok(await db.from('care_requests').insert({ person_id: person, kind, body, created_at }).select('id').single()).id
const closeCases = async () => ok(await db.from('care_cases').update({ status: 'closed', closed_at: new Date().toISOString() }).eq('person_id', person).select())

describe('a second hard check-in in the same month', () => {
  test('opens a new case when the first was closed', async () => {
    await checkin(2, 'Tough week')
    await closeCases()
    await checkin(1, 'Worst week yet', { wants_contact: true })
    const open = (await casesFor(person)).filter((c) => c.status === 'open')
    expect(open).toMatchObject([{ urgency: 'urgent', tasks: [{ due_on: todayISO() }] }])
  })

  test('adds a task due today to a case that is still open', async () => {
    await checkin(2, 'Tough week')
    await checkin(1, 'Worst week yet')
    const cases = await casesFor(person)
    expect(cases).toHaveLength(1)
    expect(cases[0].urgency).toBe('urgent')
    expect(cases[0].tasks.filter((t) => t.title === 'Checked in again · reach out today')).toMatchObject([{ due_on: todayISO() }])
  })

  test('brings a snoozed case back', async () => {
    await checkin(2)
    ok(await db.from('care_cases').update({ snoozed_until: '2999-01-01' }).eq('person_id', person).select())
    await checkin(2, null, { wants_contact: true })
    expect((await casesFor(person))[0].snoozed_until).toBeNull()
  })

  test('does not add a task when nothing got worse', async () => {
    await checkin(2)
    await checkin(2)
    const cases = await casesFor(person)
    expect(cases).toHaveLength(1)
    expect(cases[0].tasks).toHaveLength(1)
  })

  test('keeps a private matter out of a case other staff can see', async () => {
    await checkin(2)
    await checkin(1, 'Afraid of a relapse')
    expect((await casesFor(person)).map((c) => c.sensitive).sort()).toEqual([false, true])
  })
})

describe('retrying what the care engine missed', () => {
  test('opens a safety case after the first attempt failed', async () => {
    const id = await addCheckin(1, 'I want to die', { created_at: minutesAgo(10) })
    await expect(runIntake(failingOnce('POST', 'care_cases'), 'checkins', id)).rejects.toThrow()
    expect(await casesFor(person)).toHaveLength(0)
    await retryMissedIntake(db)
    expect(await casesFor(person)).toMatchObject([{ sensitive_reason: 'Safety concern', tasks: [{ due_on: todayISO() }] }])
  })

  test('retries when the engine could not read the check-in', async () => {
    const id = await addCheckin(1, 'I want to die', { created_at: minutesAgo(10) })
    await expect(runIntake(failingOnce('GET', 'checkins'), 'checkins', id)).rejects.toThrow()
    await retryMissedIntake(db)
    expect(await casesFor(person)).toHaveLength(1)
  })

  test('adds the tasks when only the case was saved', async () => {
    const id = await addRequest('pastor_call', 'Please call', minutesAgo(10))
    await expect(runIntake(failingOnce('POST', 'tasks'), 'care_requests', id)).rejects.toThrow()
    expect(await casesFor(person)).toMatchObject([{ tasks: [] }])
    await retryMissedIntake(db)
    expect(await casesFor(person)).toMatchObject([{ tasks: [{ title: 'Pastor call back' }] }])
  })

  test('never leaves a safety call unassigned because the pastoral office could not be looked up', async () => {
    const id = await addCheckin(1, 'I want to die', { created_at: minutesAgo(10) })
    await expect(runIntake(failingOnce('GET', 'care_teams'), 'checkins', id)).rejects.toThrow()
    await retryMissedIntake(db)
    expect((await casesFor(person))[0].tasks[0].assignee_team_id).not.toBeNull()
  })

  test('sends the alert when the first attempt was cut off before it', async () => {
    const id = await addCheckin(1, 'I want to die', { created_at: minutesAgo(10) })
    await expect(runIntake(failingOnce('GET', 'care_team_members'), 'checkins', id)).rejects.toThrow()
    const [task] = ok(await db.from('tasks').select('id').eq('person_id', person))
    const alerts = async () => ok(await db.from('notification_log').select('id').contains('task_ids', [task.id])).length
    expect(await alerts()).toBe(0)
    await retryMissedIntake(db)
    expect(await alerts()).toBeGreaterThan(0)
  })

  test('finishes the grief follow-ups a loss needs', async () => {
    const id = ok(await db.from('life_moments').insert({ person_id: person, type: 'bereavement', moment_date: todayISO(), created_at: minutesAgo(10) }).select('id').single()).id
    const lateFailure = failingOnce('PATCH', 'life_moments')
    await expect(runIntake(lateFailure, 'life_moments', id)).rejects.toThrow()
    await retryMissedIntake(db)
    const [c] = await casesFor(person)
    expect(c.tasks.filter((t) => t.title === 'Grief follow-up · 6 months')).toHaveLength(1)
  })

  test('does nothing for a request that was already handled', async () => {
    const id = await addRequest('prayer', 'Pray for my interview', minutesAgo(10))
    await runIntake(db, 'care_requests', id)
    await closeCases()
    await retryMissedIntake(db)
    await runIntake(db, 'care_requests', id)
    expect(await casesFor(person)).toHaveLength(1)
    expect(ok(await db.from('signals').select('id').eq('person_id', person).eq('kind', 'prayer_request'))).toHaveLength(1)
  })

  test('does not repeat history entries when retried', async () => {
    const id = await addCheckin(2, 'Tough week', { created_at: minutesAgo(10) })
    await expect(runIntake(failingOnce('POST', 'care_cases'), 'checkins', id)).rejects.toThrow()
    await retryMissedIntake(db)
    expect(ok(await db.from('signals').select('id').eq('person_id', person).in('kind', ['checkin_low', 'checkin_drop']))).toHaveLength(1)
  })

  test('leaves a request alone while its first attempt may still be running', async () => {
    await addRequest('prayer', 'Pray for my interview')
    await retryMissedIntake(db)
    expect(await casesFor(person)).toHaveLength(0)
  })
})
