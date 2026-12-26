import { describe, expect, test } from 'vitest'
import { hasSafetyConcern } from '@/lib/care/safety'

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
