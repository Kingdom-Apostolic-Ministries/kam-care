// Turns spreadsheet rows (Excel, CSV, or cells pasted from Excel) into people to import.
// Pure functions: the browser uses them for the preview, the server re-checks with the same rules.

export const IMPORT_COLUMNS = ['Name', 'Role', 'Campus', 'Email Address', 'Phone Number', 'Verification', 'Source', 'Notes', 'Groups'] as const

export type ImportRow = {
  row: number                 // spreadsheet row number, for messages
  title: string | null
  firstName: string
  lastName: string
  roleLine: string | null     // "Associate Pastor", "Membership Applicant"
  campusId: string | null
  email: string | null
  phone: string | null        // +13175295878
  groups: string[]
  verification: string | null
  notes: string | null
  problems: string[]          // stops the row from importing
  warnings: string[]          // imports, but worth a look
}

type Field = 'name' | 'first' | 'last' | 'title' | 'role' | 'campus' | 'email' | 'phone' | 'verification' | 'notes' | 'groups'

const HEADERS: Record<string, Field> = {
  name: 'name', fullname: 'name', member: 'name', leader: 'name',
  firstname: 'first', first: 'first',
  lastname: 'last', last: 'last', surname: 'last',
  title: 'title',
  role: 'role', position: 'role',
  campus: 'campus', location: 'campus',
  email: 'email', emailaddress: 'email', 'e-mail': 'email',
  phone: 'phone', phonenumber: 'phone', mobile: 'phone', cell: 'phone', mobilephone: 'phone',
  verification: 'verification', status: 'verification',
  notes: 'notes', note: 'notes',
  groups: 'groups', group: 'groups', lists: 'groups',
}

const CAMPUSES: [RegExp, string][] = [
  [/indy|indianapolis/i, 'indianapolis'],
  [/detroit/i, 'detroit'],
  [/atlanta/i, 'atlanta'],
  [/global|online|virtual/i, 'global'],
]

// Titles we split off the front of a name. "Sir" is left alone: it's a first name in KAM's records.
const TITLES: Record<string, string> = {
  'dr': 'Dr.', 'dr.': 'Dr.', 'deacon': 'Dcn.', 'dcn': 'Dcn.', 'dcn.': 'Dcn.', 'pastor': 'Pastor', 'elder': 'Elder',
  'sis': 'Sis.', 'sis.': 'Sis.', 'sister': 'Sis.', 'bro': 'Bro.', 'bro.': 'Bro.', 'brother': 'Bro.', 'mother': 'Mother',
  'rev': 'Rev.', 'rev.': 'Rev.', 'minister': 'Min.', 'min.': 'Min.', 'evangelist': 'Evang.', 'bishop': 'Bishop', 'apostle': 'Apostle',
}
const SUFFIX = /^(jr\.?|sr\.?|ii|iii|iv)$/i

const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i

export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null
  const digits = raw.replace(/\D/g, '')
  if (digits.length === 10) return `+1${digits}`
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`
  return null
}

export function campusIdFor(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null
  return CAMPUSES.find(([re]) => re.test(raw))?.[1] ?? null
}

/** "Deacon Norman Heath II" → { title: 'Dcn.', first: 'Norman', last: 'Heath II' }. Middle names are dropped. */
export function splitName(full: string): { title: string | null; first: string; last: string } {
  const words = full.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
  let title: string | null = null
  while (words.length > 2 && TITLES[words[0].toLowerCase()]) {
    title = title ? `${title} ${TITLES[words.shift()!.toLowerCase()]}` : TITLES[words.shift()!.toLowerCase()]
  }
  if (words.length === 0) return { title, first: '', last: '' }
  if (words.length === 1) return { title, first: words[0], last: '' }
  const first = words[0]
  const last = words.length > 2 && SUFFIX.test(words.at(-1)!) ? words.slice(-2).join(' ') : words.at(-1)!
  return { title, first, last }
}

const key = (h: string) => h.toLowerCase().replace(/[\s_]+/g, '')

/** Finds the header row (the first row with a Name or First name column) and maps each data row. */
export function rowsFromTable(table: (string | number | null | undefined)[][]): { rows: ImportRow[]; error?: string } {
  const cells = table.map((r) => r.map((c) => (c === null || c === undefined ? '' : String(c).trim())))
  const headerAt = cells.findIndex((r) => r.some((c) => ['name', 'fullname', 'firstname'].includes(key(c))))
  if (headerAt < 0) return { rows: [], error: 'Couldn’t find a header row with a “Name” column. Use the template’s column names.' }

  const cols = new Map<Field, number>()
  cells[headerAt].forEach((h, i) => {
    const f = HEADERS[key(h)]
    if (f && !cols.has(f)) cols.set(f, i)
  })
  const get = (r: string[], f: Field) => (cols.has(f) ? r[cols.get(f)!]?.trim() || null : null)

  const rows: ImportRow[] = []
  cells.slice(headerAt + 1).forEach((r, i) => {
    if (!r.some(Boolean)) return
    const rowNumber = headerAt + i + 2
    const problems: string[] = []
    const warnings: string[] = []

    let { title, first, last } = splitName(get(r, 'name') ?? '')
    if (get(r, 'first')) first = get(r, 'first')!
    if (get(r, 'last')) last = get(r, 'last')!
    if (get(r, 'title')) title = TITLES[get(r, 'title')!.toLowerCase()] ?? get(r, 'title')
    if (!first) problems.push('No name')
    else if (!last) problems.push('Needs a first and last name')

    const rawEmail = get(r, 'email')
    const email = rawEmail && EMAIL.test(rawEmail) ? rawEmail.toLowerCase() : null
    if (rawEmail && !email) warnings.push(`Email “${rawEmail}” doesn’t look right, so it was left off`)

    const rawPhone = get(r, 'phone')
    const phone = normalizePhone(rawPhone)
    if (rawPhone && !phone) warnings.push(`Phone “${rawPhone}” isn’t a 10-digit US number, so it was left off`)
    if (!email && !phone) warnings.push('No email or phone: they can’t be messaged or matched at sign-in')

    const rawCampus = get(r, 'campus')
    const campusId = campusIdFor(rawCampus)
    if (rawCampus && !campusId) warnings.push(`Campus “${rawCampus}” isn’t a KAM campus`)

    const verification = get(r, 'verification')
    // "Confirm identity", "Check contact fields" need a look; "Campus confirmed", "Contact found" don't.
    if (verification && /^(confirm|check|review|verify)\b|duplicate|mismatch/i.test(verification)) warnings.push(verification)

    rows.push({
      row: rowNumber, title, firstName: first, lastName: last, roleLine: get(r, 'role'), campusId, email, phone,
      groups: (get(r, 'groups') ?? '').split(/[;,]/).map((g) => g.trim()).filter(Boolean),
      verification, notes: get(r, 'notes'), problems, warnings,
    })
  })

  // The same email twice in one sheet would import as one person: flag it.
  const seen = new Map<string, number>()
  for (const r of rows) {
    if (!r.email) continue
    if (seen.has(r.email)) r.warnings.push(`Same email as row ${seen.get(r.email)}; both rows update one person`)
    else seen.set(r.email, r.row)
  }
  return { rows }
}

/** CSV or tab-separated text (what Excel puts on the clipboard) → table. Handles quoted cells. */
export function parseDelimited(text: string): string[][] {
  // Cells copied from Excel are tab separated; anything else is treated as CSV.
  const sep = text.includes('\t') ? '\t' : ','
  const out: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === sep) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell); out.push(row); row = []; cell = ''
    } else cell += ch
  }
  if (cell || row.length) { row.push(cell); out.push(row) }
  return out
}

export function templateCsv() {
  const sample = ['Sis. Jane Example', 'Pilot contact', 'Indianapolis', 'jane@example.com', '(317) 555-0100', 'Contact found', 'One Church', '', 'Prayer team']
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)
  return [IMPORT_COLUMNS.join(','), sample.map(esc).join(',')].join('\n') + '\n'
}
