import { describe, expect, test } from 'vitest'
import { hasSafetyConcern, phraseProblem, SAFETY_GROUPS } from '@/lib/care/safety'

describe('hasSafetyConcern', () => {
  test.each([
    'I want to die', 'He said he would kill himself', 'I don’t want to be here anymore', 'my husband hits me', 'I am not safe',
    'wish I was dead', 'I wish I were never born', "I can't go on", 'I cant go on like this', 'I cannot go on living', 'I feel hopeless', "I'm so hopeless",
    'thinking about ending it', 'I keep thinking of ending things', 'i might kms', 'I want to disappear', 'I am going to shoot myself',
    'I have nothing to live for', 'they would be better off without me', 'I  want\nto die',
    'he hurts me', 'My boyfriend slapped me', 'I am scared to go home', 'afraid of my husband',
    'Quiero morir', 'no quiero vivir', 'pienso en quitarme la vida', 'mi esposo me pega', 'tengo miedo de volver a casa',
  ])('flags "%s"', (note) => expect(hasSafetyConcern(note)).toBe(true))

  test.each([
    'I can’t go on the retreat', 'We walked 5 kms for charity', 'He hurt his knee', 'My back hurts me', 'ending things on a good note',
    'Please pray for my job interview', 'Thankful for a great week', '', null,
  ])('leaves "%s" alone', (note) => expect(hasSafetyConcern(note)).toBe(false))
})

describe('phrases the church added in its review', () => {
  test.each([
    'He threatened to kill me', 'I am in danger', 'I have a plan and pills', 'I bought a gun', 'he has a gun',
    'life is not worth living', "I'm tired of living", "I'd rather be dead", "I'm done with life", 'nobody would miss me',
    'I am cutting again', 'he strangled me', 'he grabbed me', 'my ex hurts me', 'my uncle hurts me', 'he forced me', 'he touched me',
    'he won’t let me leave', 'he controls my money', "I'm being stalked", 'I want to hurt him', 'I will kill him',
    'a child is being neglected', 'she was trafficked', 'ya no puedo más', 'ya no puedo mas', 'me quiero matar', 'me viola', 'hay violencia en casa',
  ])('flags "%s"', (note) => expect(hasSafetyConcern(note)).toBe(true))

  test.each([
    // Left out on purpose: too common in everyday notes.
    "I can't do this anymore", 'I want it to be over', 'I give up',
    'I am in danger of losing my job', 'tired of living with my parents', 'My knee grabbed my attention', 'we have a plan and a budget',
  ])('leaves "%s" alone', (note) => expect(hasSafetyConcern(note)).toBe(false))
})

describe('changes made on the Safety words page', () => {
  test('a word turned off no longer flags, and the rest still do', () => {
    const words = { off: ['violent'], added: [] }
    expect(hasSafetyConcern('a violent storm')).toBe(true)
    expect(hasSafetyConcern('a violent storm', words)).toBe(false)
    expect(hasSafetyConcern('I want to die', words)).toBe(true)
  })

  test.each([
    ["can't do this", 'I CAN’T   do\nthis today', true], ["can't do this", 'i cant do this', true],
    ['ya basta', 'Ya bastá', true], ['give up', 'I will never give upwards', false], ['a.c', 'abc', false], ['pills (all)', 'took pills (all) today', true],
  ])('the added phrase "%s" against "%s" is %s', (phrase, note, expected) =>
    expect(hasSafetyConcern(note, { off: [], added: [phrase] })).toBe(expected))

  test.each(['', 'ab', '!!!', 'x'.repeat(81)])('"%s" is not a usable phrase', (p) => expect(phraseProblem(p)).toBeTruthy())
  test('an ordinary phrase is usable', () => expect(phraseProblem('no way out')).toBeNull())

  test('every built-in entry has its own id', () => {
    const ids = SAFETY_GROUPS.flatMap((g) => g.items.map((i) => i.id))
    expect(new Set(ids).size).toBe(ids.length)
  })
})
