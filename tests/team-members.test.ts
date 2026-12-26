import { afterEach, beforeEach, expect, test } from 'vitest'
import { addTeamMember, removeTeamMember, teamLocked, teamRemovalLocked } from '@/lib/care/team-members'
import { addPerson, db, ok, signedInAs } from './db'

let team: string
let person: string
let second: string
const office = async () => ok(await db.from('care_teams').select('id').eq('slug', 'pastoral-office').single()).id
const members = async (id: string) => ok(await db.from('care_team_members').select('person_id').eq('team_id', id)).map((m) => m.person_id)
const newTeam = async (extra: object = {}) =>
  ok(await db.from('care_teams').insert({ slug: `test-${crypto.randomUUID()}`, name: 'Test Team', kind: 'team', ...extra }).select('id').single()).id

beforeEach(async () => { team = await newTeam(); person = await addPerson(); second = await addPerson() })
afterEach(async () => {
  ok(await db.from('people').delete().in('id', [person, second]).select())
  ok(await db.from('care_teams').delete().like('slug', 'test-%').select())
})

test('staff can add someone to a team and take them off again', async () => {
  expect(await addTeamMember(db, 'staff', team, person)).toEqual({ ok: true })
  expect(await members(team)).toEqual([person])
  expect(await removeTeamMember(db, 'staff', team, person)).toEqual({ ok: true })
  expect(await members(team)).toEqual([])
})

test('adding someone twice is refused and changes nothing', async () => {
  await addTeamMember(db, 'staff', team, person)
  expect((await addTeamMember(db, 'staff', team, person)).error).toMatch(/already/)
  expect(await members(team)).toEqual([person])
})

test.each(['pastoral-office', 'counseling-services'])('only pastors can change who is on %s', async (slug) => {
  const id = ok(await db.from('care_teams').select('id').eq('slug', slug).single()).id
  const before = await members(id)
  expect((await addTeamMember(db, 'staff', id, person)).error).toMatch(/pastor/i)
  expect(await members(id)).toEqual(before)
  expect(await addTeamMember(db, 'pastor', id, person)).toEqual({ ok: true })
  expect((await removeTeamMember(db, 'staff', id, person)).error).toMatch(/pastor/i)
  expect(await removeTeamMember(db, 'pastor', id, person)).toEqual({ ok: true })
})

test('the pastoral office always keeps someone to get safety alerts', async () => {
  const id = await office()
  const before = await members(id)
  try {
    ok(await db.from('care_team_members').delete().eq('team_id', id).select())
    await addTeamMember(db, 'pastor', id, person)
    expect((await removeTeamMember(db, 'pastor', id, person)).error).toMatch(/safety alerts/)
    expect(await members(id)).toEqual([person])
    await addTeamMember(db, 'pastor', id, second)
    expect(await removeTeamMember(db, 'pastor', id, person)).toEqual({ ok: true })
  } finally {
    ok(await db.from('care_team_members').upsert(before.map((person_id) => ({ team_id: id, person_id: person_id! }))).select())
  }
})

test('a team that follows a OneChurch group is changed there, not here', async () => {
  const linked = await newTeam({ oc_group_id: 987654 })
  expect((await addTeamMember(db, 'pastor', linked, person)).error).toMatch(/OneChurch/)
  expect(await members(linked)).toEqual([])
})

test('one-person entries, removed teams and archived people are refused', async () => {
  expect((await addTeamMember(db, 'pastor', await newTeam({ kind: 'person' }), person)).error).toBeTruthy()
  expect((await addTeamMember(db, 'pastor', await newTeam({ active: false }), person)).error).toBeTruthy()
  ok(await db.from('people').update({ archived: true }).eq('id', person).select())
  expect((await addTeamMember(db, 'pastor', team, person)).error).toBeTruthy()
})

test('nobody can remove the pastoral office, and only pastors can edit or remove counseling', () => {
  const at = (slug: string) => ({ slug })
  expect(teamRemovalLocked('staff', at('pastoral-office'))).toMatch(/safety alerts/)
  expect(teamRemovalLocked('pastor', at('pastoral-office'))).toMatch(/safety alerts/)
  expect(teamRemovalLocked('staff', at('counseling-services'))).toMatch(/pastor/i)
  expect(teamRemovalLocked('pastor', at('counseling-services'))).toBeNull()
  expect(teamRemovalLocked('staff', at('shut-in-team'))).toBeNull()
  expect(teamLocked('staff', at('pastoral-office'))).toMatch(/pastor/i)
  expect(teamLocked('pastor', at('pastoral-office'))).toBeNull()
  expect(teamLocked('staff', at('shut-in-team'))).toBeNull()
})

test.each(['pastoral-office', 'counseling-services'])('the database itself stops staff changing %s', async (slug) => {
  const staff = await signedInAs('staff@kam.test')
  const id = ok(await db.from('care_teams').select('id').eq('slug', slug).single()).id
  const before = ok(await db.from('care_teams').select('*').eq('id', id).single())
  const membersBefore = await members(id)

  expect((await staff.from('care_team_members').insert({ team_id: id, person_id: person })).error).toBeTruthy()
  // Moving a row from a team they may change onto this one.
  ok(await db.from('care_team_members').insert({ team_id: team, person_id: person }).select())
  expect((await staff.from('care_team_members').update({ team_id: id }).eq('team_id', team).eq('person_id', person)).error).toBeTruthy()
  await staff.from('care_team_members').delete().eq('team_id', id)
  // person_id and oc_group_id also decide who sees a team's tasks.
  await staff.from('care_teams').update({ active: false }).eq('id', id)
  await staff.from('care_teams').update({ person_id: person }).eq('id', id)
  await staff.from('care_teams').update({ slug: 'test-renamed' }).eq('id', id)
  await staff.from('care_teams').delete().eq('id', id)

  expect(ok(await db.from('care_teams').select('*').eq('id', id).single())).toEqual(before)
  expect(await members(id)).toEqual(membersBefore)
})

test('the database still lets pastors change those teams, and staff change the others', async () => {
  const [staff, pastor, id] = await Promise.all([signedInAs('staff@kam.test'), signedInAs('pastor@kam.test'), office()])
  expect(await addTeamMember(pastor, 'pastor', id, person)).toEqual({ ok: true })
  expect(await removeTeamMember(pastor, 'pastor', id, person)).toEqual({ ok: true })
  expect(await members(id)).not.toContain(person)
  expect(await addTeamMember(staff, 'staff', team, person)).toEqual({ ok: true })
  expect(await removeTeamMember(staff, 'staff', team, person)).toEqual({ ok: true })
  expect(await members(team)).toEqual([])
  expect(ok(await staff.from('care_teams').update({ name: 'Renamed' }).eq('id', team).select('name'))).toEqual([{ name: 'Renamed' }])
})
