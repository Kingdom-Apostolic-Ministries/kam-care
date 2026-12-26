import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { retryFailedWebhooks } from '@/lib/onechurch/sync'
import { addPerson, casesFor, db, minutesAgo, ok } from './db'

const OC_PERSON = 987_654_321
let person: string
let events: number[]
let online: boolean

beforeEach(async () => {
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubEnv('ONECHURCH_API_KEY', 'test')
  // OneChurch is the one thing we can't run locally, so its replies are stubbed.
  const real = fetch
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (!url.hostname.endsWith('onechurchsoftware.com')) return real(input, init)
    if (!online) return Response.json({ message: 'not found' }, { status: 404 })
    return Response.json({ id: 555_001, person: { id: OC_PERSON }, responses: [{ response: 'Please pray for my mother' }] })
  })
  online = true
  events = []
  person = await addPerson({ oc_person_id: OC_PERSON })
})
afterEach(async () => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  if (events.length) ok(await db.from('oc_webhook_events').delete().in('id', events).select())
  ok(await db.from('people').delete().eq('id', person).select())
})

async function addEvent(extra: { status?: string; attempts?: number; received_at?: string } = {}) {
  const { id } = ok(await db.from('oc_webhook_events')
    .insert({ event: 'form_entry_submitted', payload: { form: 77, entry: 555_001 }, status: 'failed', received_at: minutesAgo(30), ...extra }).select('id').single())
  events.push(id)
  return id
}
const eventRow = async (id: number) => ok(await db.from('oc_webhook_events').select('status, attempts').eq('id', id).single())

test('a website prayer form that failed becomes a care case on retry', async () => {
  const id = await addEvent()
  await retryFailedWebhooks(db)
  expect(await casesFor(person)).toHaveLength(1)
  expect(await eventRow(id)).toMatchObject({ status: 'processed' })
})

test('a delivery that was cut off partway is picked up', async () => {
  const id = await addEvent({ status: 'received' })
  await retryFailedWebhooks(db)
  expect(await eventRow(id)).toMatchObject({ status: 'processed' })
})

test('a retry that fails is counted and stays failed', async () => {
  online = false
  const id = await addEvent()
  await retryFailedWebhooks(db)
  expect(await eventRow(id)).toEqual({ status: 'failed', attempts: 1 })
})

test('it stops after too many attempts', async () => {
  const id = await addEvent({ attempts: 48 })
  await retryFailedWebhooks(db)
  expect(await eventRow(id)).toEqual({ status: 'failed', attempts: 48 })
})
