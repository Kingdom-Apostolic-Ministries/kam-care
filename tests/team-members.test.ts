import { afterEach, beforeEach, expect, test } from 'vitest'
import { addTeamMember, removeTeamMember } from '@/lib/care/team-members'
import { addPerson, db, ok } from './db'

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
