'use client'
import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { Button, Card, Field, Pill, buttonClass, cx, inputClass } from '@/components/ui'
import { campusIdFor, checkEdited, editValues, parseDelimited, rowsFromTable, templateCsv, toEditable, EDIT_FIELDS, type EditField } from '@/lib/people-import'
import { importPeople, type ImportResult } from './actions'

type Cell = string | number | null
const CAMPUS: Record<string, string> = { indianapolis: 'Indianapolis', detroit: 'Detroit', atlanta: 'Atlanta', global: 'Global' }

const ACCESS = [
  { value: 'member', label: 'Member', hint: 'Member portal: check-ins, prayer, requests.' },
  { value: 'care_leader', label: 'Care leader', hint: 'Leader page: only their own assigned tasks.' },
  { value: 'staff', label: 'Staff', hint: 'Admin portal, minus pastors-only matters. Pastors only.' },
  { value: 'pastor', label: 'Pastor', hint: 'Everything, including sensitive matters. Pastors only.' },
] as const

export function ImportClient({ isPastor }: { isPastor: boolean }) {
  const [table, setTable] = useState<Cell[][] | null>(null)
  const [fileName, setFileName] = useState<string>('')
  const [readError, setReadError] = useState<string | null>(null)
  const [paste, setPaste] = useState('')
  const [access, setAccess] = useState<(typeof ACCESS)[number]['value']>('member')
  const [groupName, setGroupName] = useState('')
  const [addToCareTeams, setAddToCareTeams] = useState(true)
  const [overwrite, setOverwrite] = useState(false)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [pending, start] = useTransition()
  const [editing, setEditing] = useState<number | null>(null)
  const [edited, setEdited] = useState<Set<number>>(new Set())
  const [removed, setRemoved] = useState(0)
  const [onlyFlagged, setOnlyFlagged] = useState(false)

  /** Loads a sheet as the standard editable table (or as-is, so a missing header shows its error). */
  function load(raw: Cell[][]) {
    setTable(toEditable(raw) ?? raw)
    setEditing(null)
    setEdited(new Set())
    setRemoved(0)
    setOnlyFlagged(false)
  }

  function saveRow(row: number, values: Record<EditField, string>) {
    setTable((t) => t && t.map((r, i) => (i === row - 1 ? EDIT_FIELDS.map((f) => values[f].trim()) : r)))
    setEdited((e) => new Set(e).add(row))
    setEditing(null)
  }

  function removeRow(row: number) {
    // A blank row is ignored by the import, and row numbers of the others stay the same.
    setTable((t) => t && t.map((r, i) => (i === row - 1 ? [] : r)))
    setRemoved((n) => n + 1)
    setEditing(null)
  }

  const parsed = useMemo(() => (table ? rowsFromTable(table) : null), [table])
  const ready = parsed?.rows.filter((r) => !r.problems.length) ?? []
  const flagged = parsed?.rows.filter((r) => r.warnings.length && !r.problems.length).length ?? 0

  async function onFile(file: File) {
    setResult(null)
    setReadError(null)
    setFileName(file.name)
    if (!groupName) setGroupName(file.name.replace(/\.(xlsx|csv|tsv|txt)$/i, '').replace(/[_-]+/g, ' ').slice(0, 80))
    try {
      if (/\.xlsx$/i.test(file.name)) {
        const { default: readXlsxFile } = await import('read-excel-file/browser')
        const sheets = await readXlsxFile(file)
        // Use the first sheet that has a Name column.
        const pick = sheets.map((s) => s.data as Cell[][]).find((d) => !rowsFromTable(d).error) ?? sheets[0]?.data
        load(((pick ?? []) as unknown[][]).map((r) => r.map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : (c as Cell) ?? null))))
      } else if (/\.xls$/i.test(file.name)) {
        setReadError('Old .xls files can’t be read. In Excel choose File → Save As → Excel Workbook (.xlsx), or paste the cells below.')
      } else {
        load(parseDelimited(await file.text()))
      }
    } catch (e) {
      setReadError(e instanceof Error ? `Couldn’t read that file: ${e.message}` : 'Couldn’t read that file.')
    }
  }

  function usePaste() {
    setResult(null)
    setReadError(null)
    setFileName('Pasted cells')
    load(parseDelimited(paste))
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([templateCsv()], { type: 'text/csv' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: 'kam-care-import-template.csv' })
    a.click()
    URL.revokeObjectURL(url)
  }

  function submit() {
    if (!table) return
    start(async () => setResult(await importPeople({ table, access, groupName: groupName || undefined, addToCareTeams, overwrite, fileName })))
  }

  function reset() {
    setTable(null)
    setEditing(null)
    setEdited(new Set())
    setRemoved(0)
    setResult(null)
    setPaste('')
    setFileName('')
    setGroupName('')
    // Each sheet chooses its own access, so a members sheet never inherits "Care leader".
    setAccess('member')
    setAddToCareTeams(true)
    setOverwrite(false)
  }

  if (result?.ok) {
    return (
      <Card className="p-5">
        <h2 className="text-lg font-semibold">Import finished</h2>
        <p className="mt-1 text-sm text-ink-muted">
          {result.created} added · {result.updated} already in KAM Care ({overwrite ? 'updated from the sheet' : 'blanks filled in'}) · {result.skipped} skipped. Nobody was emailed.
        </p>
        <ResultTable results={result.results ?? []} />
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={reset}>Import another sheet</Button>
          <Link href="/admin/communications" className={buttonClass('secondary')}>Send them a message</Link>
        </div>
      </Card>
    )
  }

  return (
    <div className="space-y-5">
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">1. Choose a spreadsheet</h2>
            <p className="mt-1 text-sm text-ink-muted">
              Excel (.xlsx) or CSV with a header row. Columns used: Name, Role, Campus, Email Address, Phone Number, Verification, Notes, and an optional Groups column (separate several with ;). Other columns are ignored.
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={downloadTemplate}>Download template</Button>
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <label className="flex min-h-28 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-line p-4 text-center text-sm hover:border-navy-700">
            <span className="font-semibold">Upload a file</span>
            <span className="text-ink-muted">{fileName && fileName !== 'Pasted cells' ? fileName : '.xlsx, .csv'}</span>
            <input type="file" accept=".xlsx,.csv,.tsv,.txt,.xls" className="sr-only" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
          </label>
          <div>
            <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={4} className={inputClass} placeholder="…or copy the cells in Excel (including the header row) and paste here" aria-label="Paste cells from Excel" />
            <Button variant="secondary" size="sm" className="mt-2" disabled={!paste.trim()} onClick={usePaste}>Use pasted cells</Button>
          </div>
        </div>
        {(readError || parsed?.error) && <p className="mt-3 rounded-lg bg-urgent-bg px-3 py-2 text-sm text-urgent" role="alert">{readError ?? parsed?.error}</p>}
      </Card>

      {parsed && !parsed.error && (
        <>
          <Card className="p-5">
            <h2 className="text-lg font-semibold">2. What this sheet is</h2>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <Field label="KAM Care access for everyone on this sheet" hint={ACCESS.find((a) => a.value === access)?.hint}>
                <select value={access} onChange={(e) => setAccess(e.target.value as typeof access)} className={inputClass}>
                  {ACCESS.map((a) => (
                    <option key={a.value} value={a.value} disabled={!isPastor && (a.value === 'staff' || a.value === 'pastor')}>{a.label}</option>
                  ))}
                </select>
              </Field>
              <Field label="Add everyone to this group" hint="For sending messages to the whole list later. Leave blank for no group.">
                <input value={groupName} onChange={(e) => setGroupName(e.target.value)} maxLength={80} className={inputClass} placeholder="Pilot leaders" />
              </Field>
              {access !== 'member' && (
                <label className="flex items-start gap-2 text-sm md:col-span-2">
                  <input type="checkbox" checked={addToCareTeams} onChange={(e) => setAddToCareTeams(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-navy-800" />
                  <span>Also list each person on <b>Care teams</b> so care tasks can be assigned to them (Role column becomes their role line).</span>
                </label>
              )}
              <label className="flex items-start gap-2 text-sm md:col-span-2">
                <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-navy-800" />
                <span>
                  <b>Overwrite existing details with the sheet’s</b> (phone, campus, title) for people already in KAM Care. Blank cells never erase anything.
                  For people linked to OneChurch, the nightly sync puts OneChurch’s details back, so correct those in OneChurch too.
                </span>
              </label>
            </div>
            <p className="mt-4 rounded-lg bg-navy-50 px-3 py-2 text-sm text-navy-900">
              Silent import: no invite, email or text is sent. People already in KAM Care (same email) {overwrite ? 'get the sheet’s phone, campus and title where the sheet has one' : 'keep their current details; only blanks are filled'}. When someone signs in later with this email or phone, they land in the right place with this access.
            </p>
          </Card>

          <Card className="overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5 pb-3">
              <div>
                <h2 className="text-lg font-semibold">3. Check and import</h2>
                <p className="text-sm text-ink-muted">
                  {ready.length} ready{flagged ? ` · ${flagged} worth a look` : ''}{parsed.rows.length - ready.length ? ` · ${parsed.rows.length - ready.length} will be skipped` : ''}
                  {edited.size ? ` · ${edited.size} edited` : ''}{removed ? ` · ${removed} removed` : ''}
                </p>
                <p className="text-sm text-ink-muted">Fix anything here before importing: <b>Edit</b> a row, or <b>Remove</b> someone who shouldn’t be imported. Your file isn’t changed.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-sm">
                  <input type="checkbox" checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} className="size-5 accent-navy-800" />
                  Only rows to check
                </label>
                <Button variant="secondary" onClick={reset}>Start over</Button>
                <Button onClick={submit} disabled={pending || !ready.length || editing !== null} title={editing !== null ? 'Save or cancel the row you’re editing first' : undefined}>{pending ? 'Importing…' : `Import ${ready.length} ${ready.length === 1 ? 'person' : 'people'}`}</Button>
              </div>
            </div>
            {result?.error && <p className="mx-5 mb-3 rounded-lg bg-urgent-bg px-3 py-2 text-sm text-urgent" role="alert">{result.error}</p>}
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-canvas text-left text-xs tracking-wide text-ink-muted uppercase">
                <tr>
                  <th className="px-5 py-2.5 font-semibold">Row</th>
                  <th className="px-3 py-2.5 font-semibold">Name</th>
                  <th className="px-3 py-2.5 font-semibold">Role</th>
                  <th className="px-3 py-2.5 font-semibold">Campus</th>
                  <th className="px-3 py-2.5 font-semibold">Email</th>
                  <th className="px-3 py-2.5 font-semibold">Phone</th>
                  <th className="px-3 py-2.5 font-semibold">Check</th>
                  <th className="px-3 py-2.5 pr-5"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {parsed.rows.filter((r) => !onlyFlagged || r.problems.length || r.warnings.length || r.row === editing).map((r) => r.row === editing ? (
                  <tr key={r.row} className="bg-navy-50">
                    <td className="px-5 py-3 align-top text-ink-muted">{r.row}</td>
                    <td colSpan={7} className="px-3 py-3 pr-5">
                      <RowEditor initial={editValues(table as string[][], r.row)} onSave={(v) => saveRow(r.row, v)} onCancel={() => setEditing(null)} onRemove={() => removeRow(r.row)} />
                    </td>
                  </tr>
                ) : (
                  <tr key={r.row} className={cx(r.problems.length && 'bg-urgent-bg/40')}>
                    <td className="px-5 py-2 text-ink-muted">{r.row}</td>
                    <td className="px-3 py-2 font-medium">{[r.title, r.firstName, r.lastName].filter(Boolean).join(' ') || '—'}</td>
                    <td className="px-3 py-2">{r.roleLine ?? '—'}</td>
                    <td className="px-3 py-2">{r.campusId ? CAMPUS[r.campusId] : '—'}</td>
                    <td className="px-3 py-2">{r.email ?? '—'}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{r.phone ?? '—'}</td>
                    <td className="px-3 py-2 pr-5">
                      {r.problems.map((p) => <Pill key={p} tone="bad" className="mr-1 mb-1">{p}</Pill>)}
                      {r.warnings.map((w) => <Pill key={w} tone="warn" className="mr-1 mb-1">{w}</Pill>)}
                      {!r.problems.length && !r.warnings.length && <Pill tone="ok">OK</Pill>}
                      {edited.has(r.row) && <Pill tone="navy" className="mr-1 mb-1">Edited</Pill>}
                    </td>
                    <td className="px-3 py-2 pr-5 text-right whitespace-nowrap">
                      <button type="button" onClick={() => setEditing(r.row)} disabled={editing !== null} className="font-semibold text-navy-700 hover:underline disabled:opacity-40">Edit</button>
                      <button type="button" onClick={() => removeRow(r.row)} disabled={editing !== null} className="ml-3 text-ink-muted hover:text-urgent hover:underline disabled:opacity-40">Remove</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}
    </div>
  )
}

const EDIT_LABELS: Record<EditField, string> = {
  title: 'Title', first: 'First name', last: 'Last name', role: 'Role', campus: 'Campus', email: 'Email',
  phone: 'Phone', groups: 'Groups (separate with ;)', verification: 'Verification', notes: 'Notes',
}

/** Edits one row in place. Checks it as you type with the same rules the import uses. */
function RowEditor({ initial, onSave, onCancel, onRemove }: {
  initial: Record<EditField, string>
  onSave: (v: Record<EditField, string>) => void
  onCancel: () => void
  onRemove: () => void
}) {
  const [v, setV] = useState(initial)
  const check = checkEdited(v)
  const set = (f: EditField) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [f]: e.target.value }))
  // An unrecognised campus from the file stays selectable until it's changed.
  const campusKnown = !v.campus || !!campusIdFor(v.campus)
  const campusValue = campusKnown ? (v.campus ? CAMPUS[campusIdFor(v.campus)!] : '') : v.campus

  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(v) }} onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {(['title', 'first', 'last', 'role'] as const).map((f) => (
          <Field key={f} label={EDIT_LABELS[f]}>
            <input value={v[f]} onChange={set(f)} className={inputClass} autoFocus={f === 'first'} maxLength={120} />
          </Field>
        ))}
        <Field label="Campus">
          <select value={campusValue} onChange={set('campus')} className={inputClass}>
            <option value="">No campus</option>
            {!campusKnown && <option value={v.campus}>{v.campus} (not a KAM campus)</option>}
            {Object.values(CAMPUS).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Email">
          <input type="email" value={v.email} onChange={set('email')} className={inputClass} maxLength={200} />
        </Field>
        <Field label="Phone">
          <input type="tel" value={v.phone} onChange={set('phone')} className={inputClass} maxLength={40} />
        </Field>
        <Field label={EDIT_LABELS.groups}>
          <input value={v.groups} onChange={set('groups')} className={inputClass} maxLength={300} />
        </Field>
        <Field label="Verification" hint="Clear it once you’ve checked, so it stops being flagged.">
          <input value={v.verification} onChange={set('verification')} className={inputClass} maxLength={200} />
        </Field>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm">Save row</Button>
        <Button type="button" variant="secondary" size="sm" onClick={onCancel}>Cancel</Button>
        <button type="button" onClick={onRemove} className="ml-auto text-sm text-ink-muted hover:text-urgent hover:underline">Remove from import</button>
      </div>
      <div className="mt-2" aria-live="polite">
        {check?.problems.map((p) => <Pill key={p} tone="bad" className="mr-1 mb-1">{p}</Pill>)}
        {check?.warnings.map((w) => <Pill key={w} tone="warn" className="mr-1 mb-1">{w}</Pill>)}
        {check && !check.problems.length && !check.warnings.length && <Pill tone="ok">Looks good</Pill>}
      </div>
    </form>
  )
}

function ResultTable({ results }: { results: NonNullable<ImportResult['results']> }) {
  const tone = { created: 'ok', updated: 'navy', skipped: 'bad' } as const
  return (
    <div className="mt-4 overflow-x-auto rounded-lg border border-line">
      <table className="w-full min-w-[600px] text-sm">
        <tbody className="divide-y divide-line">
          {results.map((r) => (
            <tr key={r.row}>
              <td className="px-3 py-2 text-ink-muted">{r.row}</td>
              <td className="px-3 py-2 font-medium">
                {r.personId ? <Link href={`/admin/members/${r.personId}`} className="hover:underline">{r.name}</Link> : r.name}
              </td>
              <td className="px-3 py-2"><Pill tone={tone[r.outcome]}>{r.outcome === 'updated' ? 'already here' : r.outcome}</Pill></td>
              <td className="px-3 py-2 text-ink-muted">{r.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
