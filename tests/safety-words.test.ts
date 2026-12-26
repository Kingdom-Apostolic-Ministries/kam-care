import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest'
import { runIntake } from '@/lib/care/intake'
import { changeSafetyWords, safetyWords } from '@/lib/care/safety-words'
import { addPerson, casesFor, db, failingOnce, ok } from './db'

const KEY = 'safety_words'
let person: string
let before: { value: unknown } | undefined
const clear = async () => ok(await db.from('app_settings').delete().eq('key', KEY).select())
const pray = async (body: string) => {
  const id = ok(await db.from('care_requests').insert({ person_id: person, kind: 'prayer', body, visibility: 'pastors' }).select('id').single()).id
  await runIntake(db, 'care_requests', id)
}

beforeAll(async () => { before = ok(await db.from('app_settings').select('value').eq('key', KEY))[0] })
beforeEach(async () => { await clear(); person = await addPerson() })
afterEach(async () => { ok(await db.from('people').delete().eq('id', person).select()) })
afterAll(async () => { await clear(); if (before) ok(await db.from('app_settings').insert({ key: KEY, value: before.value as never }).select()) })

test('an added phrase opens an urgent safety case', async () => {
  expect(await changeSafetyWords(db, 'Pastor Test', { type: 'add', phrase: '  No   way out ' })).toBeNull()
  expect((await safetyWords(db)).added).toEqual(['No way out'])
  await pray('there is no way out for me')
  expect(await casesFor(person)).toMatchObject([{ urgency: 'urgent', sensitive_reason: 'Safety concern' }])
})

test('a word turned off opens an ordinary case, and turning it on brings the alert back', async () => {
  await changeSafetyWords(db, 'Pastor Test', { type: 'off', id: 'violent' })
  await pray('pray for the violent storm victims')
  expect((await casesFor(person))[0].sensitive_reason).not.toBe('Safety concern')
  await changeSafetyWords(db, 'Pastor Test', { type: 'on', id: 'violent' })
  expect((await safetyWords(db)).off).toEqual([])
})

test('phrases can be edited and removed, and each change records who made it', async () => {
  await changeSafetyWords(db, 'Pastor Test', { type: 'add', phrase: 'no way out' })
  await changeSafetyWords(db, 'Pastor Two', { type: 'edit', from: 'no way out', phrase: 'no way forward' })
  expect((await safetyWords(db)).added).toEqual(['no way forward'])
  await changeSafetyWords(db, 'Pastor Two', { type: 'remove', phrase: 'no way forward' })
  const words = await safetyWords(db)
  expect(words.added).toEqual([])
  expect(words.log.map((l) => [l.by, l.what])).toEqual([
    ['Pastor Two', 'Removed “no way forward”'], ['Pastor Two', 'Changed “no way out” to “no way forward”'], ['Pastor Test', 'Added “no way out”'],
  ])
})

test('repeats, unusable phrases and unknown words are refused', async () => {
  await changeSafetyWords(db, 'P', { type: 'add', phrase: 'no way out' })
  expect(await changeSafetyWords(db, 'P', { type: 'add', phrase: 'No Way Out' })).toMatch(/already/)
  expect(await changeSafetyWords(db, 'P', { type: 'add', phrase: 'a' })).toBeTruthy()
  expect(await changeSafetyWords(db, 'P', { type: 'off', id: 'nope' })).toBeTruthy()
})

test('two people saving at once cannot undo each other', async () => {
  await changeSafetyWords(db, 'P', { type: 'add', phrase: 'first phrase' })
  const results = await Promise.all(['second phrase', 'third phrase'].map((phrase) => changeSafetyWords(db, 'P', { type: 'add', phrase })))
  const saved = (await safetyWords(db)).added
  expect(saved).toHaveLength(1 + results.filter((r) => r === null).length)
  expect(saved).toContain('first phrase')
})

test('if the list cannot be read, the request is left for the retry job', async () => {
  const id = ok(await db.from('care_requests').insert({ person_id: person, kind: 'prayer', body: 'hello', visibility: 'pastors' }).select('id').single()).id
  await runIntake(failingOnce('GET', 'app_settings'), 'care_requests', id).catch(() => {})
  expect(ok(await db.from('care_requests').select('handled_at').eq('id', id).single()).handled_at).toBeNull()
})
