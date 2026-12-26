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
    'wish(?:ed)? (?:i|he|she|they) (?:was|were|had) (?:dead|never(?: been)? born)', '(?:want|wants|wanted) to (?:disappear|not exist)', 'unalive\\w*', '(?<!\\d ?)kms',
    // Not "can't go on the retreat"
    "(?:can't|cant|cannot|can not) (?:go on|keep going)(?= ?(?:$|[.,!?;]|any ?more|like this|living|much longer))",
    "(?:feel|feels|feeling|am|i'm|im|is) (?:so |completely |totally |just )?hopeless",
    '(?:think|thinks|thinking|thought) (?:about|of) ending (?:it|things)', '(?:shoot|shooting|hang|hanging|drown|drowning) (?:myself|himself|herself|themselves)',
    'nothing to live for', 'no point in living', 'better off without (?:me|him|her)',
    '(?:he|she|they|husband|wife|boyfriend|girlfriend|partner|dad|father|stepdad|mom|mother|stepmom) (?:is |was |has |keeps )?(?:hurt|hurts|hurting|slap|slaps|slapped|slapping|punch|punches|punched|punching|kick|kicks|kicked|kicking|shove|shoves|shoved|hitting|beating|choking|threatening) (?:me|us|my (?:kids|children|son|daughter))',
    '(?:scared|afraid|terrified) (?:to (?:go|be|come) home|of my (?:husband|wife|boyfriend|girlfriend|partner|dad|father|stepdad|mom|mother|stepmom))',
    // Spanish
    'quier[oe] morir(?:me|se)?', 'no quier[oe] (?:vivir|seguir viviendo)', '(?:quitar|quita)(?:me|se) la vida', '(?:matar|lastimar)me', 'hacerme da[ñn]o',
    '(?:me|nos) (?:pega|golpea|maltrata|amenaza)', 'miedo (?:de|a) (?:ir|volver|regresar|estar) (?:a|en) (?:mi )?casa',
    'unsafe at home', "(?:not|don't feel|dont feel) safe", '(?:hits|hit|beats|beat|chok(?:es|ed)|threaten(?:s|ed)) (?:me|us|my (?:kids|children|son|daughter))',
  ].join('|') + ')\\b', 'i')

export function hasSafetyConcern(text: string | null | undefined) {
  // Phones type curly apostrophes, and a phrase can run over a line break.
  return !!text && SAFETY_WORDS.test(text.replace(/[’‘]/g, "'").replace(/\s+/g, ' '))
}
