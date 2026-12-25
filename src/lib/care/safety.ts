/**
 * Words that suggest someone may be in danger. Shared by the care engine (which opens an urgent
 * pastors-only case) and the member pages (which show crisis numbers straight away).
 * It errs toward flagging: a pastor reading one extra note is better than missing one.
 * It is a safety net, not a diagnosis, and it can't catch everything.
 */
const SAFETY_WORDS = new RegExp(
  '\\b(?:' + [
    'suicid\\w*', 'kill(?:ing)? (?:myself|himself|herself|themselves)', 'end it all',
    '(?:end|ending|take|taking) (?:my|his|her|their)(?: own)? life',
    '(?:hurt|hurting|harm|harming|cut|cutting) (?:myself|himself|herself|themselves)', 'self[- ]?harm\\w*',
    "want(?:s|ed)? to die", "(?:do not|don't|dont) want to (?:live|be here|be alive|wake up)", 'no reason to live', 'better off dead',
    'overdos\\w*', 'abus\\w*', 'molest\\w*', 'raped?', 'sexual(?:ly)? assault\\w*', 'domestic violence', 'violent',
    'unsafe at home', "(?:not|don't feel|dont feel) safe", '(?:hits|hit|beats|beat|chok(?:es|ed)|threaten(?:s|ed)) (?:me|us|my (?:kids|children|son|daughter))',
  ].join('|') + ')\\b', 'i')

export function hasSafetyConcern(text: string | null | undefined) {
  // Phones type curly apostrophes.
  return !!text && SAFETY_WORDS.test(text.replace(/[’‘]/g, "'"))
}
