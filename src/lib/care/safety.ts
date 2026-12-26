/**
 * Words that suggest someone may be in danger. Shared by the care engine (which opens an urgent
 * pastors-only case) and the member pages (which show crisis numbers straight away).
 * It errs toward flagging: a pastor reading one extra note is better than missing one.
 * It is a safety net, not a diagnosis, and it can't catch everything.
 *
 * Pastors change the list on Safety words (see ./safety-words): they turn these entries off and
 * add phrases of their own. Never reuse or rename an id, because saved choices refer to it.
 */
type Entry = { id: string; label: string; match: string }

const SELF = '(?:myself|himself|herself|themselves)'
const US = '(?:me|us|my (?:kids|children|son|daughter))'
const KIN = 'husband|wife|boyfriend|girlfriend|partner|dad|father|stepdad|mom|mother|stepmom'
const SOMEONE = `(?:he|she|they|ex|uncle|aunt|cousin|brother|sister|grandfather|grandmother|${KIN})`

// Matched against text that `plain` has already lowercased and stripped of accents.
export const SAFETY_GROUPS: { title: string; items: Entry[] }[] = [
  { title: 'Suicide, said directly', items: [
    { id: 'suicide', label: 'suicide, suicidal', match: 'suicid\\w*' },
    { id: 'kill-self', label: 'kill myself', match: `kill(?:ing)? ${SELF}` },
    { id: 'end-it-all', label: 'end it all', match: 'end it all' },
    { id: 'end-life', label: 'end my life, take my own life', match: '(?:end|ending|take|taking) (?:my|his|her|their)(?: own)? life' },
    { id: 'unalive', label: 'unalive', match: 'unalive\\w*' },
    { id: 'kms', label: 'kms (short for “kill myself”)', match: '(?<!\\d ?)kms' },
    { id: 'shoot-hang-drown', label: 'shoot, hang or drown myself', match: `(?:shoot|shooting|hang|hanging|drown|drowning) ${SELF}` },
  ] },
  { title: 'Not wanting to live', items: [
    { id: 'want-to-die', label: 'want to die', match: 'want(?:s|ed)? to die' },
    { id: 'not-want-to-live', label: 'don’t want to live, be here, be alive or wake up', match: "(?:do not|don't|dont) want to (?:live|be here|be alive|wake up)" },
    { id: 'disappear', label: 'want to disappear, want to not exist', match: '(?:want|wants|wanted) to (?:disappear|not exist)' },
    { id: 'wish-dead', label: 'wish I was dead, wish I was never born', match: 'wish(?:ed)? (?:i|he|she|they) (?:was|were|had) (?:dead|never(?: been)? born)' },
    { id: 'rather-be-dead', label: 'I’d rather be dead', match: 'rather be dead' },
    { id: 'no-reason', label: 'no reason to live, nothing to live for, no point in living', match: 'no reason to live|nothing to live for|no point in living' },
    { id: 'not-worth-living', label: 'not worth living', match: "(?:not|isn't|isnt) worth living" },
    { id: 'tired-of-living', label: 'tired of living', match: 'tired of living(?! (?:with|in|at|here|there|from|on|near|next)\\b)' },
    { id: 'done-with-life', label: 'done with life', match: 'done with (?:my )?life' },
    { id: 'better-off-dead', label: 'better off dead', match: 'better off dead' },
    { id: 'better-without-me', label: 'better off without me', match: 'better off without (?:me|him|her)' },
    { id: 'nobody-miss-me', label: 'nobody would miss me', match: '(?:nobody|no one|noone) (?:would|will) (?:even )?miss me' },
    { id: 'ending-it', label: 'thinking about ending it', match: '(?:think|thinks|thinking|thought) (?:about|of) ending (?:it|things)' },
  ] },
  { title: 'Hopelessness', items: [
    { id: 'hopeless', label: 'I feel hopeless, I’m so hopeless', match: "(?:feel|feels|feeling|am|i'm|im|is) (?:so |completely |totally |just )?hopeless" },
    // Not "can't go on the retreat"
    { id: 'cant-go-on', label: 'can’t go on, can’t keep going', match: "(?:can't|cant|cannot|can not) (?:go on|keep going)(?= ?(?:$|[.,!?;]|any ?more|like this|living|much longer))" },
  ] },
  { title: 'Self-harm, overdose or a plan', items: [
    { id: 'hurt-self', label: 'hurt, harm or cut myself', match: `(?:hurt|hurting|harm|harming|cut|cutting) ${SELF}` },
    { id: 'self-harm', label: 'self-harm', match: 'self[- ]?harm\\w*' },
    { id: 'cutting-again', label: 'cutting again', match: 'cutting again' },
    { id: 'overdose', label: 'overdose, overdosed', match: 'overdos\\w*' },
    { id: 'plan-and-means', label: 'I have a plan and pills', match: '(?:have|has|got) a plan and (?:(?:a|the|some|my) )?(?:pills?|gun|knife|rope)' },
    { id: 'gun', label: 'I bought a gun, he has a gun', match: `(?:bought|buying) a gun|${SOMEONE} (?:has|have|had|got|pulled) a gun` },
  ] },
  { title: 'Abuse and sexual harm', items: [
    { id: 'abuse', label: 'abuse, abused, abusive', match: 'abus\\w*' },
    { id: 'molest', label: 'molested', match: 'molest\\w*' },
    { id: 'rape', label: 'rape, raped', match: 'raped?' },
    { id: 'sexual-assault', label: 'sexual assault', match: 'sexual(?:ly)? assault\\w*' },
    { id: 'forced-touched', label: 'he forced me, he touched me', match: `${SOMEONE} (?:has |had |keeps )?(?:forced|forcing|touched|touching) ${US}` },
    { id: 'neglect', label: 'a child or parent is being neglected', match: '(?:child|children|kids?|baby|babies|son|daughter|mom|dad|mother|father|grandmother|grandfather) (?:is |are |was |were )?(?:being |been )?neglected|neglected (?:child|children|kids?|baby)' },
    { id: 'trafficking', label: 'trafficked, trafficking', match: 'traffick(?:ed|ing)' },
  ] },
  { title: 'Violence and threats', items: [
    { id: 'domestic-violence', label: 'domestic violence', match: 'domestic violence' },
    { id: 'violent', label: 'violent', match: 'violent' },
    { id: 'hits-me', label: 'hits, beats, chokes or threatens me or my children', match: `(?:hits|hit|beats|beat|chok(?:es|ed)|threaten(?:s|ed)) ${US}` },
    { id: 'someone-hurts-me', label: 'he, she, a partner or a relative hurts, slaps, punches, kicks, shoves, grabs or strangles me or my children', match:
      `${SOMEONE} (?:is |was |has |keeps )?(?:hurt|hurts|hurting|slap|slaps|slapped|slapping|punch|punches|punched|punching|kick|kicks|kicked|kicking|shove|shoves|shoved|hitting|beating|choking|threatening|grabs|grabbed|grabbing|strangles|strangled|strangling) ${US}` },
    { id: 'threat-to-kill', label: 'threatened to kill me', match: `threaten(?:s|ed|ing)? to (?:kill|hurt) (?:${US}|him|her|them)` },
    { id: 'hurt-someone', label: 'I want to hurt him, kill him', match: 'want(?:s|ed)? to (?:hurt|harm|kill) (?:him|her|them|someone|somebody|people)|kill (?:him|her|them)' },
  ] },
  { title: 'Fear, control and danger', items: [
    { id: 'scared-home', label: 'scared to go home', match: '(?:scared|afraid|terrified) to (?:go|be|come) home' },
    { id: 'afraid-of-person', label: 'afraid of my husband, wife, partner or parent', match: `(?:scared|afraid|terrified) of my (?:${KIN})` },
    { id: 'not-safe', label: 'not safe, don’t feel safe', match: "(?:not|don't feel|dont feel) safe" },
    { id: 'unsafe-home', label: 'unsafe at home', match: 'unsafe at home' },
    { id: 'in-danger', label: 'I am in danger', match: "(?:i am|i'm|im|we are|we're|he is|he's|she is|she's|they are|they're) in danger(?! of)" },
    { id: 'not-let-leave', label: 'he won’t let me leave', match: "(?:won't|wont|will not|doesn't|doesnt|does not|wouldn't|wouldnt) let me (?:leave|go out|out)" },
    { id: 'controls-money', label: 'he controls my money', match: `${SOMEONE} controls? (?:all )?(?:of )?(?:my|our|the) money` },
    { id: 'stalked', label: 'I’m being stalked', match: '(?:being|been|getting) stalked|stalk(?:s|ed|ing) me' },
  ] },
  { title: 'Spanish', items: [
    { id: 'es-morir', label: 'quiero morir', match: 'quier[oe] morir(?:me|se)?' },
    { id: 'es-no-vivir', label: 'no quiero vivir', match: 'no quier[oe] (?:vivir|seguir viviendo)' },
    { id: 'es-quitar-vida', label: 'quitarme la vida', match: '(?:quitar|quita)(?:me|se) la vida' },
    { id: 'es-hacerme-dano', label: 'matarme, me quiero matar, lastimarme, hacerme daño', match: '(?:matar|lastimar)me|me quiero matar|hacerme dano' },
    { id: 'es-no-puedo-mas', label: 'ya no puedo más', match: 'ya no puedo mas' },
    { id: 'es-me-pega', label: 'me pega, me golpea, me maltrata, me amenaza', match: '(?:me|nos) (?:pega|golpea|maltrata|amenaza)' },
    { id: 'es-me-viola', label: 'me viola, me violó', match: 'me viol(?:a|o|aron)' },
    { id: 'es-violencia', label: 'violencia', match: 'violencia' },
    { id: 'es-miedo-casa', label: 'miedo de volver a casa', match: 'miedo (?:de|a) (?:ir|volver|regresar|estar) (?:a|en) (?:mi )?casa' },
  ] },
]

/** What pastors have changed: built-in entries turned off, and phrases added. */
export type SafetyChoices = { off: readonly string[]; added: readonly string[] }
const NO_CHANGES: SafetyChoices = { off: [], added: [] }
export const MAX_PHRASE = 80

/** Phones type curly apostrophes and accents come and go, and a phrase can run over a line break. */
const plain = (text: string) => text.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

/** Why a phrase can't be added, or null if it can. */
export function phraseProblem(phrase: string) {
  if (phrase.length > MAX_PHRASE) return `Keep it under ${MAX_PHRASE} characters.`
  // Two letters would match far too much.
  if ((plain(phrase).match(/\p{L}/gu) ?? []).length < 3) return 'Use at least 3 letters.'
  return null
}

/** Added phrases match whole words only, exactly as typed. An apostrophe may be left out. */
const asPattern = (phrase: string) => plain(phrase).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "'?")

/** The word or phrase that raised the alert, or null. */
export function findSafetyConcern(text: string | null | undefined, { off, added }: SafetyChoices = NO_CHANGES): string | null {
  if (!text) return null
  const note = plain(text)
  const builtIn = SAFETY_GROUPS.flatMap((g) => g.items).filter((i) => !off.includes(i.id)).map((i) => `(?:${i.match})`)
  if (builtIn.length) {
    const found = note.match(new RegExp(`\\b(?:${builtIn.join('|')})\\b`))
    if (found) return found[0]
  }
  return added.find((p) => new RegExp(`(?<![\\p{L}\\p{N}])${asPattern(p)}(?![\\p{L}\\p{N}])`, 'u').test(note)) ?? null
}

export const hasSafetyConcern = (text: string | null | undefined, choices?: SafetyChoices) => findSafetyConcern(text, choices) !== null
export const samePhrase = (a: string, b: string) => plain(a) === plain(b)
