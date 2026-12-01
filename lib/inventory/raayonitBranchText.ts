// A Raayonit branch (name, city, street) in every reader language, from its Hebrew text: the brand part of a name is the brand's commercial
// name from the glossary, a street is a street ("54 Etzel St", not a phonetic spelling), a city comes from the city dictionary. Pure. The sync
// writes the result into each offer's `branches[].i18n`, and the shared offer parser (lib/offers/branches.ts) applies the same rules when an offer is read,
// so a card written by an older sync reads cleanly at once.
import { officialBrandName, type BrandLang } from './raayonitBrandNames'
import { cleanLatin, hebrewQuotes, HOUSE_NUMBER, houseLatin, joinHouseLetter, splitStreetType, STREET_TYPE_WORDS, streetPair, VENUE_WORD } from './raayonitAddressFormat'
import { cityName, localizePlace } from './raayonitPlaceNames'
import { addressWithoutTitle } from './raayonitNetworkNames'

export type BranchLang = 'he' | BrandLang
export interface BranchTextIn { name: string; city: string; address: string }

const norm = (s: string) => s.replace(/\s+/g, ' ').trim()

/** The name of a street (no type word, no number) in a language. */
function streetName(name: string, lang: BrandLang): string {
  const pair = streetPair(name)
  return pair ? (lang === 'ru' ? pair[1] : pair[0]) : localizePlace(name, lang)
}

/** One street with its type word and house number in the language's own order: "25 Bograshov St", "ул. Бограшов, 25", "25 rue Bograshov", "Calle Bograshov 25". */
function streetWithNumber(streetHe: string, number: string, lang: BrandLang): string | null {
  const { kind, name } = splitStreetType(streetHe)
  if (!name) return null
  const street = streetName(name, lang)
  const type = STREET_TYPE_WORDS[kind][lang]
  const n = houseLatin(number)
  if (lang === 'ru') return `${type} ${street}, ${n}`
  if (lang === 'es') return `${type} ${street} ${n}`
  if (lang === 'fr') return `${n} ${type} ${street}`
  return `${n} ${street} ${type}`
}

/** One address part with a house number ("אצ״ל 54", "שדרות רוטשילד 22", "הלל 41 פינת בן סירא") in a language; null when the part is not a street and number. */
function streetLine(part: string, lang: BrandLang): string | null {
  const words = norm(joinHouseLetter(norm(part))).split(' ')
  // "<street> <number> פינת <street>": the number belongs to the first street, the second is only the corner.
  const corner = norm(joinHouseLetter(norm(part))).match(/^(.+?)\s+(\d+[א-ת]?)\s+פינת\s+(.+)$/)
  if (corner && !VENUE_WORD.test(corner[1]!.split(' ')[0] ?? '')) {
    const main = streetWithNumber(corner[1]!, corner[2]!, lang)
    const other = splitStreetType(corner[3]!)
    if (main && other.name) {
      const t = STREET_TYPE_WORDS[other.kind][lang]
      const o = streetName(other.name, lang)
      const cornerOf = { en: 'corner of', ru: 'угол', fr: 'angle de', es: 'esquina con' }[lang]
      return `${main}, ${cornerOf} ${lang === 'ru' ? `${t} ${o}` : lang === 'es' ? `${t} ${o}` : lang === 'fr' ? `${t} ${o}` : `${o} ${t}`}`
    }
  }
  const last = words[words.length - 1] ?? ''
  const first = words[0] ?? ''
  if (words.length < 2 || !HOUSE_NUMBER.test(last) || VENUE_WORD.test(first)) return null
  return streetWithNumber(words.slice(0, -1).join(' '), last, lang)
}

/** A street address in a language: house number and street in the local order, the rest (mall, city) from the place dictionary. */
export function localizeAddress(addressHe: string, lang: BranchLang): string {
  const text = norm(hebrewQuotes(addressHe))
  if (lang === 'he' || !text) return text
  return cleanLatin(text.split(/\s*,\s*/).filter(Boolean).map((part) => streetLine(part, lang) ?? cityOr(part, lang)).join(', '))
}

const cityOr = (part: string, lang: BrandLang): string => {
  const known = cityName(part, lang)
  return known !== part ? known : localizePlace(part, lang)
}

/**
 * A branch name. When Raayonit lists the branch under a shorter form of the brand's own name (the Tel Aviv Avazi is plain "אווזי", its brand is
 * "אווזי תל אביב"), the branch carries the brand's commercial name; otherwise the brand part is the glossary name and the rest (a mall, a city) is translated by word.
 */
export function localizeBranchName(nameHe: string, brandHe: string | undefined, lang: BranchLang): string {
  const name = norm(hebrewQuotes(nameHe))
  const brand = norm(hebrewQuotes(brandHe ?? ''))
  const sameBrand = !!brand && (name === brand || brand.startsWith(`${name} `))
  if (lang === 'he') return sameBrand ? brand : name
  const official = brand ? officialBrandName(brand, lang) : null
  if (sameBrand && official) return cleanLatin(official)
  return cleanLatin(localizePlace(name, lang, brand || undefined))
}

/** A branch in a language. A branch titled by its venue ("מלון סבוי") does not repeat the venue at the start of its address line. */
export function localizeBranch(branch: BranchTextIn, brandHe: string | undefined, lang: BranchLang): BranchTextIn {
  const city = norm(hebrewQuotes(branch.city))
  return {
    name: localizeBranchName(branch.name, brandHe, lang),
    city: lang === 'he' || !city ? city : cleanLatin(cityOr(city, lang)),
    address: localizeAddress(addressWithoutTitle(branch.address, branch.name), lang),
  }
}

export const BRANCH_I18N_LANGS = ['en', 'ru', 'fr', 'es'] as const
/** The four non-Hebrew texts of a branch, as stored in `branches[].i18n`. */
export function branchI18n(branch: BranchTextIn, brandHe: string | undefined): Record<(typeof BRANCH_I18N_LANGS)[number], BranchTextIn> {
  return Object.fromEntries(BRANCH_I18N_LANGS.map((l) => [l, localizeBranch(branch, brandHe, l)])) as Record<(typeof BRANCH_I18N_LANGS)[number], BranchTextIn>
}
