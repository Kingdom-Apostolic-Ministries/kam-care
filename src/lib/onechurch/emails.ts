import type { OcPerson } from './types'

const clean = (e: string | null | undefined) => (e ?? '').trim().toLowerCase()

/**
 * The person's own email addresses other than the primary, lowercased.
 * Family (household) emails are left out: one sign-in must not attach to the wrong family member.
 * Returns undefined when the record has no email list (the people list endpoint), so callers
 * can tell "no alternates" apart from "not loaded" and leave stored alternates alone.
 */
export function ownAlternateEmails(p: Pick<OcPerson, 'email' | 'emails'>): string[] | undefined {
  if (!Array.isArray(p.emails)) return undefined
  const primary = clean(p.email)
  const out = new Set<string>()
  for (const e of p.emails) {
    const v = clean(e?.value)
    if (!v || e?.family || e?.primary || v === primary) continue
    out.add(v)
  }
  return [...out].sort()
}

/** True when the email is exactly one of the person's own addresses (primary or alternate). */
export function hasOwnEmail(p: Pick<OcPerson, 'email' | 'emails'>, email: string) {
  const want = clean(email)
  if (!want) return false
  if (clean(p.email) === want) return true
  return (p.emails ?? []).some((e) => !e?.family && clean(e?.value) === want)
}
