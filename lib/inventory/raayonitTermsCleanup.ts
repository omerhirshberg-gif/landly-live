// Removes the invented default terms and the repeated lines from Raayonit offers that were built before the sync stopped adding them.
// A "section blurb" is a line Raayonit prints once over a whole category of businesses ("the voucher is not valid for business meals and deliveries,
// unless stated otherwise"); old builds copied it into every business of the category as if it were that business's own terms. A business whose
// ONLY term is such a blurb has no notes box of its own on Raayonit, so it has no terms. Pure: the DEV cleanup script, the bundled snapshot
// clean-up and the tests share it.
import { dedupeTerms, stripBullet, termKey } from '../offers/dedupeTerms'

/** A line this many businesses carry as their only term is a section blurb, not a venue's own note. */
export const BLURB_MIN_BUSINESSES = 3

/** The two forms of the category blurb Raayonit prints over its restaurant and cafe sections. Never a term: a venue shows only what it says itself. */
export const CATEGORY_BLURBS = ['התו אינו תקף לארוחות עסקיות ולמשלוחים.', 'התו אינו תקף לארוחות עסקיות ולמשלוחים (אלא אם מצוין אחרת).'] as const
export const STATIC_BLURB_KEYS: ReadonlySet<string> = new Set(CATEGORY_BLURBS.map(termKey))

/** The `termKey`s of the known category blurbs plus every line that is the only term of at least `min` businesses. */
export function sectionBlurbKeys(termLists: readonly (readonly string[])[], min = BLURB_MIN_BUSINESSES): Set<string> {
  const count = new Map<string, number>()
  for (const list of termLists) {
    const lines = dedupeTerms(list)
    if (lines.length === 1) count.set(termKey(lines[0]!), (count.get(termKey(lines[0]!)) ?? 0) + 1)
  }
  return new Set([...STATIC_BLURB_KEYS, ...[...count].filter(([, n]) => n >= min).map(([k]) => k)])
}

/** One business's terms without repeats, and with no terms at all when every line is a category blurb (however many forms of it there are). */
export function cleanBrandTerms(lines: readonly string[], blurbs: ReadonlySet<string> = STATIC_BLURB_KEYS): string[] {
  const own = dedupeTerms(lines)
  return own.length > 0 && own.every((l) => blurbs.has(termKey(l))) ? [] : own
}

/** The stored text form: "- line" per line, '' for none. */
export const termsText = (lines: readonly string[]): string => lines.map((l) => `- ${l}`).join('\n')

/** A stored terms text split back into its lines. */
export const termsLines = (text: string | null | undefined): string[] => (text ?? '').split(/\r?\n/).map(stripBullet).filter(Boolean)
