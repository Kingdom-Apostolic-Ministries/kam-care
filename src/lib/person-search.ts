/**
 * Turns what someone typed into a person search into PostgREST `or` filters, one per word. Apply
 * each with `query.or(filter)`: every word must match the name or email, so "kesha reese",
 * "reese kesha" and "kes ree" all find Kesha Reese. A search that's only digits and punctuation
 * is treated as a phone number. Returns null when nothing searchable is left.
 */
export function personSearchFilters(q: string): string[] | null {
  const trimmed = q.trim().slice(0, 80)
  const digits = trimmed.replace(/\D/g, '')
  if (/^[\d\s().+-]+$/.test(trimmed) && digits.length >= 3) return [`phone.ilike.%${digits}%`]
  // Keep letters, digits and the characters names and emails use. Drops LIKE wildcards (% _) and
  // PostgREST syntax characters (, ( ) " :) so typed text can't change the filter.
  const words = trimmed.replace(/[^\p{L}\p{N}@.'+-]+/gu, ' ').trim().split(/\s+/).filter(Boolean).slice(0, 6)
  if (!words.length) return null
  return words.map((w) => `display_name.ilike.%${w}%,first_name.ilike.%${w}%,last_name.ilike.%${w}%,email.ilike.%${w}%`)
}
