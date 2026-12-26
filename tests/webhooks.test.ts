import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { POST } from '@/app/api/webhooks/onechurch/[token]/[event]/route'
import { processWebhook, retryFailedWebhooks } from '@/lib/onechurch/sync'
import { addPerson, casesFor, db, minutesAgo, ok } from './db'

// Next.js only runs after() inside a real request; here the work runs when the test asks for it.
const later: (() => Promise<void>)[] = []
vi.mock('next/server', async (original) => ({ ...(await original<object>()), after: (fn: () => Promise<void>) => later.push(fn) }))

const OC_PERSON = 987_654_321
const TEST_LOCATION = 999_999
let person: string
let events: number[]
let online: boolean
let entry: Record<string, unknown>
let asked: string[]

/** A form entry as OneChurch returns it. Its person number is 0 until someone links it to a member. */
const formEntry = (person: object, choice = 'I would like someone to pray for me', note = 'Please pray for my mother') => ({
  id: 555_001, form: 29, person: { id: 0, first: 'Test', last: 'Person', ...person },
  responses: [{ field: 235, response: { id: 292, text: choice } }, { field: 238, response: note }, { field: 239 }],
})
/** A delivery as OneChurch sends it: its own long id, and the records in a list. */
const delivery = (event: string, ...data: object[]) => ({ id: '639336590736718300', event, version: '1', timestamp: '2026-12-26T00:00:00Z', triggeredBy: { id: 1, name: 'Someone' }, data })
const prayerForm = delivery('form_entry_submitted', { id: 555_001, form: { id: 29, name: 'Prayer and Support Request' }, first: 'Test', email: 'private@example.test' })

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
    asked.push(url.pathname)
    if (!online) return Response.json({ message: 'not found' }, { status: 404 })
    if (url.pathname.startsWith('/api/forms/')) return Response.json(entry)
    if (url.pathname === '/api/contributions' || url.pathname.endsWith('/groups')) return Response.json({ total: 0, data: [] })
    const id = Number(url.pathname.split('/').at(-1))
    return Response.json({ id, first: 'Test', last: 'Refreshed' })
  })
  online = true
  asked = []
  later.length = 0
  entry = formEntry({ id: OC_PERSON, linkedTo: OC_PERSON })
  events = []
  person = await addPerson({ oc_person_id: OC_PERSON })
})
afterEach(async () => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  // Matching a campus by name saves its OneChurch number; put that back.
  ok(await db.from('campuses').update({ oc_location_id: null }).eq('oc_location_id', TEST_LOCATION).select())
  if (events.length) ok(await db.from('oc_webhook_events').delete().in('id', events).select())
  ok(await db.from('people').delete().or(`id.eq.${person},email.eq.visitor@example.test`).select())
})

async function addEvent(extra: { status?: string; attempts?: number; received_at?: string } = {}) {
  const { id } = ok(await db.from('oc_webhook_events')
    .insert({ event: 'form_entry_submitted', payload: prayerForm as never, status: 'failed', received_at: minutesAgo(30), ...extra }).select('id').single())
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

const requests = async (personId: string) => ok(await db.from('care_requests').select('kind, body, visibility').eq('person_id', personId))
const visitors = async () => ok(await db.from('people').select('id, first_name, last_name, phone, campus_id, is_guest').eq('email', 'visitor@example.test'))
const visitor = { first: 'New', last: 'Visitor', email: 'Visitor@example.test', phone: '(313) 555-0142', campus: { id: TEST_LOCATION, name: 'Detroit' } }

test('a prayer form opens a pastors-only request with every answer', async () => {
  await processWebhook(db, 'form_entry_submitted', prayerForm)
  expect(await requests(person)).toEqual([{ kind: 'prayer', visibility: 'pastors', body: 'Please pray for my mother\nI would like someone to pray for me' }])
})

test('asking to talk with a pastor opens an urgent call back', async () => {
  entry = formEntry({ id: OC_PERSON, linkedTo: OC_PERSON }, 'I would like to talk with a pastor')
  await processWebhook(db, 'form_entry_submitted', prayerForm)
  expect(await casesFor(person)).toMatchObject([{ urgency: 'urgent', tasks: [{ title: 'Pastor call back' }] }])
})

test('forms that are not care forms are ignored without being read', async () => {
  const summary = await processWebhook(db, 'form_entry_submitted', delivery('form_entry_submitted', { id: 555_001, form: { id: 36 } }))
  expect(summary).toBe('Not a care form; ignored')
  expect(asked).toEqual([])
})

test('someone OneChurch has not linked is added as a guest, so their request is not lost', async () => {
  entry = formEntry(visitor)
  await processWebhook(db, 'form_entry_submitted', prayerForm)
  const [added, ...rest] = await visitors()
  expect(rest).toEqual([])
  expect(added).toMatchObject({ first_name: 'New', last_name: 'Visitor', phone: '+13135550142', campus_id: 'detroit', is_guest: true })
  expect(await requests(added.id)).toHaveLength(1)
})

test('an unlinked entry goes to the member with the same name and email', async () => {
  const known = ok(await db.from('people').insert({ first_name: 'New', last_name: 'Visitor', email: 'visitor@example.test' }).select('id').single()).id
  entry = formEntry(visitor)
  await processWebhook(db, 'form_entry_submitted', prayerForm)
  expect(await visitors()).toHaveLength(1)
  expect(await requests(known)).toHaveLength(1)
})

test('a shared family email does not show one person’s request to another', async () => {
  const spouse = ok(await db.from('people').insert({ first_name: 'Other', last_name: 'Visitor', email: 'visitor@example.test' }).select('id').single()).id
  entry = formEntry(visitor)
  await processWebhook(db, 'form_entry_submitted', prayerForm)
  expect(await requests(spouse)).toEqual([])
  expect(await visitors()).toHaveLength(2)
})

test('a person update refreshes everyone in the delivery', async () => {
  await processWebhook(db, 'person_updated', delivery('person_updated', { id: OC_PERSON }))
  expect(ok(await db.from('people').select('last_name').eq('id', person).single()).last_name).toBe('Refreshed')
  asked = []
  online = false
  await processWebhook(db, 'person_updated', delivery('person_updated', { id: OC_PERSON }, { id: 11 })).catch(() => {})
  expect(asked).toContain(`/api/people/${OC_PERSON}`)
  expect(asked).toContain('/api/people/11')
})

test('a gift refreshes the giver and never looks up the delivery number', async () => {
  await processWebhook(db, 'contribution_created', delivery('contribution_created', { id: 88, amount: 250, person: { id: OC_PERSON } }))
  expect(asked).toEqual(['/api/contributions'])
})

test('a new group member and an event sign-up find their person', async () => {
  expect(await processWebhook(db, 'group_member_added', delivery('group_member_added', { id: 12, person: OC_PERSON }))).toBe('Connections and leader roles updated')
  const signUp = delivery('event_registration_created', { id: 13, person: OC_PERSON })
  await processWebhook(db, 'event_registration_created', signUp)
  await processWebhook(db, 'event_registration_created', signUp)
  expect(ok(await db.from('signals').select('id').eq('person_id', person).eq('kind', 'engagement'))).toHaveLength(1)
})

test('only record numbers are saved from a delivery, never gift amounts or personal details', async () => {
  vi.stubEnv('ONECHURCH_WEBHOOK_TOKEN', 'test-token')
  const body = delivery('contribution_created', { id: 88, amount: 250, name: 'Private Name', email: 'private@example.test', person: { id: OC_PERSON, name: 'Private Name' } })
  const request = new Request('http://localhost/x', { method: 'POST', body: JSON.stringify(body) })
  const since = new Date(Date.now() - 5_000).toISOString()
  const res = await POST(request as never, { params: Promise.resolve({ token: 'test-token', event: 'contribution_created' }) })
  expect(res.status).toBe(200)
  const [row] = ok(await db.from('oc_webhook_events').select('id, payload').eq('event', 'contribution_created').gte('received_at', since).order('id', { ascending: false }).limit(1))
  events.push(row.id)
  expect(row.payload).toEqual({ data: [{ id: 88, person: OC_PERSON }] })
  await later[0]()
  expect(await eventRow(row.id)).toMatchObject({ status: 'processed' })
})
