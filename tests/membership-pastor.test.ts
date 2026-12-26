import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { addDays, todayISO } from '@/lib/dates'
import { addTasks, escalateOverdue, handToPastor, openSafetyCase } from '@/lib/care/engine'
import { chooseMembershipPastor, levelTwoTasks, switchCampus } from '@/lib/care/membership-pastor'
import { reassignLateTask, sendMembershipPastorEmails } from '@/lib/care/notify'
import { sendEmail } from '@/lib/messaging'
import { db, ok, signedInAs } from './db'

vi.mock('@/lib/messaging', async (original) => ({ ...(await original<object>()), sendEmail: vi.fn(async () => 'sent'), sendSms: vi.fn(async () => 'sent') }))

// A campus of its own, so nothing here touches the demo members.
const today = todayISO()
const PASTOR = 'membership-pastor@example.test'
const LEADER = 'level-one@example.test'
const OFFICE = 'office-backup@example.test'
let campus: string
let member: string
let pastor: string
let leader: string
let office: string
let pastorTeam: string
let leaderTeam: string
let emptyTeam: string
let officeTeam: string

const addTo = async (first_name: string, extra: object = {}) => ok(await db.from('people').insert({ first_name, last_name: 'Tester', campus_id: campus, ...extra }).select('id').single()).id
const team = async (name: string, extra: object) => ok(await db.from('care_teams').insert({ slug: `test-mp-${crypto.randomUUID()}`, name, kind: 'person', ...extra }).select('id').single()).id
const task = async (team_id: string | null, daysLate: number, extra: object = {}) =>
  (await addTasks(db, null, member, [{ title: 'Home visit', task_type: 'visit', team_id, due_on: addDays(today, -daysLate), ...extra }]))[0].id
const level = async (id: string) => ok(await db.from('tasks').select('escalation_level').eq('id', id).single()).escalation_level
const mailTo = (address: string) => vi.mocked(sendEmail).mock.calls.filter((c) => c[0] === address)
const mine = async () => (await levelTwoTasks(db)).filter((t) => t.campusId === campus).map((t) => t.id)
const sendAll = async () => { vi.mocked(sendEmail).mockClear(); await sendMembershipPastorEmails(db) }
const turnOn = async () => {
  expect(await chooseMembershipPastor(db, 'pastor', campus, pastor)).toEqual({ ok: true })
  expect(await switchCampus(db, 'pastor', campus, true)).toEqual({ ok: true })
}

beforeEach(async () => {
  campus = `test-${crypto.randomUUID()}`
  ok(await db.from('campuses').insert({ id: campus, name: 'Testville', sort: 99 }).select())
  member = await addTo('Zebedee')
  pastor = await addTo('Mempastor', { email: PASTOR, granted_role: 'pastor' })
  leader = await addTo('Leader', { email: LEADER })
  office = await addTo('Office', { email: OFFICE })
  pastorTeam = await team('Mempastor Tester', { person_id: pastor })
  leaderTeam = await team('Leader Tester', { person_id: leader })
  emptyTeam = await team('Empty Team', { kind: 'team' })
  officeTeam = ok(await db.from('care_teams').select('id').eq('slug', 'pastoral-office').single()).id
  ok(await db.from('care_team_members').insert({ team_id: officeTeam, person_id: office }).select())
  vi.clearAllMocks()
})
afterEach(async () => {
  ok(await db.from('membership_pastors').delete().eq('campus_id', campus).select())
  ok(await db.from('people').delete().eq('campus_id', campus).select())
  ok(await db.from('care_teams').delete().in('id', [pastorTeam, leaderTeam, emptyTeam]).select())
  ok(await db.from('campuses').delete().eq('id', campus).select())
})

test('a campus that is switched off stays at level 1 and emails nobody', async () => {
  await chooseMembershipPastor(db, 'pastor', campus, pastor)
  const id = await task(leaderTeam, 10)
  await escalateOverdue(db)
  expect(await level(id)).toBe(1)
  await sendAll()
  expect(mailTo(PASTOR)).toEqual([])
})

test('a task 3 days late goes to level 2 and stays with its leader', async () => {
  await turnOn()
  const [late, notYet] = [await task(leaderTeam, 3), await task(leaderTeam, 2)]
  await escalateOverdue(db)
  await escalateOverdue(db)
  expect([await level(late), await level(notYet)]).toEqual([2, 1])
  expect(ok(await db.from('tasks').select('assignee_team_id').eq('id', late).single()).assignee_team_id).toBe(leaderTeam)
})

test('the membership pastor gets one email listing them, with nothing private in it', async () => {
  await turnOn()
  await task(leaderTeam, 5)
  await task(leaderTeam, 4, { title: 'Marriage secret', sensitive: true })
  await sendAll()
  expect(mailTo(PASTOR)).toHaveLength(1)
  const [, subject, text] = mailTo(PASTOR)[0]
  expect(subject).toBe('KAM Care: 2 tasks need a membership pastor')
  expect(text).toContain('Home visit for Zebedee (5 days overdue) · with Leader Tester')
  expect(text).toContain('A private care task (4 days overdue) · with Leader Tester')
  expect(text).not.toMatch(/Marriage/)
  expect(text).toContain('/admin/teams/late')
  expect(mailTo(LEADER)).toEqual([])
})

test('a task with nobody to remind goes straight to level 2, but not one due weeks away', async () => {
  await turnOn()
  const ids = [await task(emptyTeam, 0), await task(null, 0)]
  await task(emptyTeam, -30)
  expect((await mine()).sort()).toEqual(ids.sort())
  await sendAll()
  expect(mailTo(PASTOR)[0][2]).toContain('Empty Team has nobody to remind')
  expect(mailTo(PASTOR)[0][2]).toContain('nobody assigned')
})

test('the membership pastor’s own late tasks go to the rest of the pastoral office', async () => {
  await turnOn()
  ok(await db.from('care_team_members').insert({ team_id: officeTeam, person_id: pastor }).select())
  await task(pastorTeam, 5)
  await sendAll()
  expect(mailTo(PASTOR)).toEqual([])
  expect(mailTo(OFFICE)[0][2]).toContain('with Mempastor Tester')
})

test('if the membership pastor can no longer be emailed, the pastoral office gets the list', async () => {
  await turnOn()
  ok(await db.from('people').update({ archived: true }).eq('id', pastor).select())
  await task(leaderTeam, 5)
  await sendAll()
  expect(mailTo(OFFICE)).toHaveLength(1)
})

test('finished tasks and tasks already handed to a pastor are left out', async () => {
  await turnOn()
  const [done, handed] = [await task(leaderTeam, 5), await task(leaderTeam, 5)]
  ok(await db.from('tasks').update({ status: 'done' }).eq('id', done).select())
  ok(await db.from('tasks').update({ outcome: 'needs_pastor' }).eq('id', handed).select())
  expect(await mine()).toEqual([])
})

const handoffTeam = async (id: string, userId: string) => {
  await handToPastor(db, id, { name: 'Leader', userId })
  return ok(await db.from('tasks').select('assignee_team_id').eq('person_id', member).eq('title', 'Pastor follow-up').single()).assignee_team_id
}
const demoUser = async () => ok(await db.from('profiles').select('user_id').not('person_id', 'is', null).limit(1).single()).user_id

test('"Needs a pastor" goes to the membership pastor where switched on', async () => {
  await turnOn()
  expect(await handoffTeam(await task(leaderTeam, 0), await demoUser())).toBe(pastorTeam)
})
test('"Needs a pastor" goes to the pastoral office where switched off', async () => {
  expect(await handoffTeam(await task(leaderTeam, 0), await demoUser())).toBe(officeTeam)
})
test('the membership pastor’s own "Needs a pastor" goes to the pastoral office', async () => {
  await turnOn()
  expect(await handoffTeam(await task(pastorTeam, 0), await demoUser())).toBe(officeTeam)
})

test('and so does one they ask for on a shared team’s task', async () => {
  const hayes = ok(await db.from('profiles').select('user_id, person_id').eq('person_id', 'a0000000-0000-0000-0000-000000000101').single())
  ok(await db.from('membership_pastors').insert({ campus_id: campus, person_id: hayes.person_id, active: true }).select())
  expect(await handoffTeam(await task(leaderTeam, 0), hayes.user_id)).toBe(officeTeam)
})

test('a safety concern still alerts the pastoral office right away', async () => {
  await turnOn()
  await openSafetyCase(db, { personId: member, where: 'in a prayer request', note: null, dedupeKey: `test-mp:${member}` })
  expect(mailTo(OFFICE)[0][1]).toMatch(/^URGENT/)
  expect(ok(await db.from('tasks').select('assignee_team_id').eq('person_id', member).single()).assignee_team_id).toBe(officeTeam)
})

test('reassigning a late task restarts it with the new leader and alerts them', async () => {
  await turnOn()
  const id = await task(emptyTeam, 6)
  await escalateOverdue(db)
  vi.mocked(sendEmail).mockClear()
  expect(await reassignLateTask(db, id, leaderTeam, today)).toEqual({ ok: true })
  expect(ok(await db.from('tasks').select('assignee_team_id, due_on, escalation_level').eq('id', id).single())).toEqual({ assignee_team_id: leaderTeam, due_on: today, escalation_level: 1 })
  expect(mailTo(LEADER)).toHaveLength(1)
  expect(await mine()).toEqual([])
  expect((await reassignLateTask(db, id, emptyTeam, today)).error).toMatch(/nobody to remind/)
  expect((await reassignLateTask(db, id, leaderTeam, addDays(today, -1))).error).toMatch(/today or later/)
})

test('only a pastor can choose the membership pastor or switch a campus', async () => {
  expect((await chooseMembershipPastor(db, 'staff', campus, pastor)).error).toMatch(/Only pastors/)
  expect((await switchCampus(db, 'staff', campus, true)).error).toMatch(/Only pastors/)
  const staff = await signedInAs('staff@kam.test')
  expect((await staff.from('membership_pastors').insert({ campus_id: campus, person_id: pastor, active: true })).error).toBeTruthy()
  const member1 = await signedInAs('kevin@kam.test')
  await chooseMembershipPastor(db, 'pastor', campus, pastor)
  expect(ok(await member1.from('membership_pastors').select('campus_id'))).toEqual([])
})

test('a campus can’t be switched on until its pastor can act on the tasks', async () => {
  expect((await switchCampus(db, 'pastor', campus, true)).error).toMatch(/Choose/)
  await chooseMembershipPastor(db, 'pastor', campus, pastor)
  const blocked = async (change: () => PromiseLike<unknown>, why: RegExp) => { await change(); expect((await switchCampus(db, 'pastor', campus, true)).error).toMatch(why) }
  await blocked(() => db.from('people').update({ granted_role: 'care_leader' }).eq('id', pastor).select(), /Pastor access/)
  await blocked(() => db.from('people').update({ granted_role: 'pastor', email: null }).eq('id', pastor).select(), /email/)
  await blocked(async () => { await db.from('people').update({ email: PASTOR }).eq('id', pastor).select(); await db.from('care_teams').update({ active: false }).eq('id', pastorTeam).select() }, /Care teams/)
})
test('a switched-on campus can’t be given a pastor who isn’t ready', async () => {
  await turnOn()
  expect((await chooseMembershipPastor(db, 'pastor', campus, leader)).error).toMatch(/Pastor access/)
  expect(await switchCampus(db, 'pastor', campus, false)).toEqual({ ok: true })
  expect(await chooseMembershipPastor(db, 'pastor', campus, leader)).toEqual({ ok: true })
})
