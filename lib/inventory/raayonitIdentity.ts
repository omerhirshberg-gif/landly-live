// The ONE rule for "is this the same Raayonit business": the nightly diff, the branch drift check, the print page and the change approval all
// compare names through it, so a business renamed on import (Raayonit's plain "אווזי" is stored as "אווזי תל אביב") is the same business
// everywhere. Pure and client-safe.
import { aliasOf, canonicalBrandNameHe } from './raayonitSanitize'

/** A name compared loosely: case, quotes, direction marks, dots, dashes and spacing do not count. */
export const identityNorm = (s: string): string => s.normalize('NFC').toLowerCase().replace(/[.‎‏'"׳״]/g, '').replace(/[\s\-–]+/g, ' ').trim()

/** The names one business goes by: its alias group when it has one, plus its stored (canonical) Hebrew name and its English name. */
export function brandIdentities(nameHe: string, nameEn = ''): string[] {
  const he = canonicalBrandNameHe(nameHe)
  const alias = aliasOf({ nameHe: he, nameEn })
  return [...new Set([alias ? `alias:${alias}` : '', identityNorm(he), identityNorm(nameEn)].filter(Boolean))]
}

/** True when two names stand for the same business. */
export const sameBusiness = (a: { nameHe: string; nameEn?: string }, b: { nameHe: string; nameEn?: string }): boolean => {
  const ids = new Set(brandIdentities(a.nameHe, a.nameEn ?? ''))
  return brandIdentities(b.nameHe, b.nameEn ?? '').some((i) => ids.has(i))
}
